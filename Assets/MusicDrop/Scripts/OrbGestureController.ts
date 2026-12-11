/**
 * The whole experience on one held pinch. States and transitions (the build spec's):
 *
 *   SCENE_OPEN  --pinch down-->                                 COLLAPSING (collapse = pull toward chest / 15 cm)
 *   COLLAPSING  --pinch up before collapse reaches 1-->         SCENE_OPEN (spring back, no command)
 *   COLLAPSING  --collapse reaches 1-->                         ORB_HELD   (cmd pause)
 *   ORB_HELD    --release in open air-->                        SCENE_OPEN (cmd resume)
 *   ORB_HELD    --release within 12 cm of the phone-->          STOWED     (no command)
 *   ORB_HELD    --release while a target is locked-->           SENDING    (cmd airdrop)
 *   STOWED/SENT --pinch within 10 cm of the phone, pull 10 cm--> SCENE_OPEN (cmd next)
 *   SENDING     --cmdResult sent or needs_click-->              SENT       ("AirDropped to <name>")
 *   SENDING     --cmdResult error, or 15 s-->                   ORB_HELD   (orb flies back, shows why)
 *
 * The phone drop wins when both the phone and a target qualify. A release within 300 ms
 * of a lock appearing is ignored: the orb stays floating there, to be pinched again.
 * Losing sight of the holding hand is not a release: the orb waits, and after a second
 * floats where it was until pinched again.
 */
import type {BridgeClient, CmdResult, NowPlaying} from "./BridgeClient"
import {Config, Receiver, TAG} from "./Config"
import type {DebugOverlay} from "./DebugOverlay"
import type {GazeProvider} from "./GazeProvider"
import {forwardOf} from "./GazeProvider"
import type {GazeTargeter} from "./GazeTargeter"
import {HandInput, nearness, Pointer, PointerId} from "./HandInput"
import type {PhoneAnchor} from "./PhoneAnchor"
import type {PixelOrb} from "./PixelOrb"
import type {SongScene} from "./SongScene"

export enum OrbState {
  SCENE_OPEN = "SCENE_OPEN",
  COLLAPSING = "COLLAPSING",
  ORB_HELD = "ORB_HELD",
  SENDING = "SENDING",
  SENT = "SENT",
  STOWED = "STOWED",
}

const GOOD = new vec4(0.55, 1, 0.7, 1)
const BAD = new vec4(1, 0.55, 0.5, 1)

export interface ControllerParts {
  input: HandInput
  scene: SongScene
  orb: PixelOrb
  phone: PhoneAnchor
  targeter: GazeTargeter
  gaze: GazeProvider
  bridge: BridgeClient
  overlay: DebugOverlay
  camera: Transform
}

export class OrbGestureController {
  state = OrbState.SCENE_OPEN
  private readonly p: ControllerParts
  private holder: PointerId | null = null
  private pinchAt = 0
  private chestStart = 0
  /** The song the orb carries (taken when it collapsed). */
  private orbSong: NowPlaying | null = null
  private pull: {id: PointerId; from: vec3; start: number} | null = null
  private sendTo: Receiver | null = null
  private sendAt = 0
  private sendToken = 0
  private sentFlash = 0
  private clock = 0

  constructor(parts: ControllerParts) {
    this.p = parts
  }

  private go(next: OrbState, why: string): void {
    if (next !== this.state) print(`${TAG} ${this.state} -> ${next} (${why})`)
    this.state = next
  }

  private eye(): vec3 {
    return this.p.camera.getWorldPosition()
  }

  private chest(): vec3 {
    return this.eye().add(new vec3(0, -Config.CHEST_BELOW_EYES_CM, 0))
  }

  private pointer(id: PointerId | null): Pointer | null {
    return id ? this.p.input.get(id) : null
  }

  /** A pinch that may start the collapse: a fresh pinch, in front, out from the eyes, not the phone hand. */
  private startsCollapse(ptr: Pointer): boolean {
    if (!ptr.pinchDown || !ptr.tracked || ptr.holdsPhone) return false
    if (ptr.id === "mouse") return true
    const to = ptr.point.sub(this.eye())
    const deg = to.angleTo(forwardOf(this.p.camera)) * MathUtils.RadToDeg
    const primed = ptr.openAgo <= Config.PINCH_PRIMED_S
    if (to.length < Config.PINCH_MIN_REACH_CM || deg > Config.PINCH_FRONT_DEG || !primed) {
      print(`${TAG} pinch ignored: ${to.length.toFixed(0)} cm out, ${deg.toFixed(0)} deg${primed ? "" : ", hand wasn't open first"}`)
      return false
    }
    return true
  }

  private command(type: "pause" | "resume" | "next"): void {
    this.p.bridge.send(type).then((r: CmdResult) => {
      if (r.status === "error") this.p.overlay.toast(`Spotify: ${r.detail || "failed"}`, BAD, 4)
    })
  }

  update(dt: number): void {
    this.clock += dt
    const {phone, targeter} = this.p
    this.sentFlash = Math.max(0, this.sentFlash - dt)
    switch (this.state) {
      case OrbState.SCENE_OPEN:
        phone.invite = 0
        targeter.active = false
        this.sceneOpen()
        break
      case OrbState.COLLAPSING:
        phone.invite = 0
        targeter.active = false
        this.collapsing()
        break
      case OrbState.ORB_HELD:
        phone.invite = phone.spot ? 0.7 : 0
        targeter.active = true
        this.orbHeld()
        break
      case OrbState.SENDING:
        phone.invite = 0
        targeter.active = false
        if (this.clock - this.sendAt > Config.SEND_TIMEOUT_S + 1) {
          this.onSendResult({id: "", status: "error", detail: "no answer from the Mac"}, this.sendToken)
        }
        break
      case OrbState.SENT:
      case OrbState.STOWED:
        phone.invite = phone.spot ? 1 : 0
        targeter.active = false
        if (this.state === OrbState.SENT && this.sentFlash <= 0) targeter.pin(null)
        this.waitingForPull()
        break
    }
  }

  // ---- SCENE_OPEN ------------------------------------------------------------
  private sceneOpen(): void {
    const {scene, orb, input} = this.p
    if (scene.animating) return // blooming or springing back: a moment
    if (this.follow()) return
    for (const ptr of input.pointers) {
      if (!this.startsCollapse(ptr)) continue
      this.holder = ptr.id
      this.chestStart = ptr.point.distance(this.chest())
      this.pinchAt = this.clock
      orb.place(ptr.point, 1)
      scene.stopAnimation()
      this.go(OrbState.COLLAPSING, `${ptr.id} pinched`)
      return
    }
  }

  /** The open scene stays with the wearer: walked away or turned away, it re-blooms in front. */
  private follow(): boolean {
    const {scene, camera, orb} = this.p
    const eye = camera.getWorldPosition()
    const f = forwardOf(camera)
    const flat = new vec3(f.x, 0, f.z)
    const moved = eye.distance(scene.anchorEye)
    const turned = flat.length > 0.01 ? flat.angleTo(scene.heading) * MathUtils.RadToDeg : 0
    if (moved < Config.FOLLOW_MOVE_CM && turned < Config.FOLLOW_TURN_DEG) return false
    print(`${TAG} scene follows the wearer (moved ${moved.toFixed(0)} cm, turned ${turned.toFixed(0)} deg)`)
    const front = eye.add(f.uniformScale(45)).add(new vec3(0, -8, 0))
    scene.recenter(eye, f)
    scene.collapse = 1
    orb.place(front, 0.35)
    scene.animateTo(0, Config.BLOOM_S, () => (orb.scale = 1))
    return true
  }

  // ---- COLLAPSING ------------------------------------------------------------
  private collapsing(): void {
    const {scene, orb, bridge, overlay} = this.p
    const ptr = this.pointer(this.holder)
    if (!ptr || ptr.pinchUp || (!ptr.tracked && ptr.lostFor > Config.HAND_LOST_S)) {
      scene.animateTo(0, Config.SPRING_BACK_S)
      this.holder = null
      this.go(OrbState.SCENE_OPEN, "let go before the collapse: spring back")
      if (ptr && ptr.id === "mouse") overlay.toast("Keep holding the click (or drag down) to collapse")
      return
    }
    if (!ptr.tracked) return
    const gain = ptr.id === "mouse" ? Config.MOUSE_PULL_GAIN : 1
    const pull = (this.chestStart - ptr.point.distance(this.chest())) * gain
    let c = (pull - Config.COLLAPSE_DEADZONE_CM) / (Config.COLLAPSE_PULL_CM - Config.COLLAPSE_DEADZONE_CM)
    // Preview only: a plain click-and-hold collapses too (after a short beat, over MOUSE_HOLD_COLLAPSE_S).
    if (ptr.id === "mouse") c = Math.max(c, (this.clock - this.pinchAt - 0.2) / (Config.MOUSE_HOLD_COLLAPSE_S - 0.2))
    scene.collapse = Math.max(0, Math.min(1, c))
    orb.follow(ptr.point)
    if (c >= 1) {
      scene.collapse = 1
      this.orbSong = bridge.now ? {...bridge.now} : null
      this.go(OrbState.ORB_HELD, "collapsed: pause")
      this.command("pause")
      const paused = this.orbSong && this.orbSong.title ? `Paused · ${this.orbSong.title}` : "Paused"
      overlay.toast(ptr.id === "mouse" ? `${paused}\nDrag the orb onto the phone at right to AirDrop` : paused, undefined, 4)
    }
  }

  // ---- ORB_HELD --------------------------------------------------------------
  private orbHeld(): void {
    const {orb, input, overlay} = this.p
    if (this.holder) {
      const ptr = this.pointer(this.holder)
      if (!ptr) return
      if (ptr.pinchUp) {
        this.release(ptr)
        return
      }
      if (ptr.tracked && ptr.pinching) {
        orb.follow(ptr.point)
      } else if (!ptr.tracked && ptr.lostFor > Config.HAND_LOST_S) {
        this.holder = null
        orb.float()
        overlay.toast("Pinch the orb to take it back")
      }
      return
    }
    // Floating: a pinch near it takes it back.
    for (const ptr of input.pointers) {
      if (ptr.pinchDown && ptr.tracked && !ptr.holdsPhone && nearness(ptr, orb.center) <= Config.REGRAB_CM) {
        this.holder = ptr.id
        orb.follow(ptr.point)
        print(`${TAG} orb taken back by ${ptr.id}`)
        return
      }
    }
  }

  private release(ptr: Pointer): void {
    const {phone, targeter, orb, overlay} = this.p
    const spot = phone.spot
    const lock = targeter.lock
    // 1. The phone drop wins.
    if (spot && spot.hand !== ptr.id && nearness(ptr, spot.pos) <= Config.PHONE_DROP_CM) {
      this.holder = null
      targeter.clearLock()
      const at = spot.pos
      orb.sinkInto(() => (phone.spot ? phone.spot.pos : at))
      this.go(OrbState.STOWED, "let go on the phone")
      overlay.toast("Stowed in your phone")
      return
    }
    // 2. A locked receiver.
    if (lock) {
      if (lock.age < Config.RELEASE_IGNORE_AFTER_LOCK_S) {
        this.holder = null
        orb.float()
        print(`${TAG} release ignored: lock only ${(lock.age * 1000).toFixed(0)} ms old; the orb floats`)
        return
      }
      this.send(lock.receiver, lock.pos)
      return
    }
    // 3. Open air: bloom back and resume.
    this.holder = null
    this.bloom(orb.center)
    this.command("resume")
    overlay.toast(this.orbSong && this.orbSong.title ? `Playing · ${this.orbSong.title}` : "Playing")
  }

  private bloom(from: vec3): void {
    const {scene, orb, targeter, camera} = this.p
    targeter.clearLock()
    targeter.active = false
    scene.recenter(camera.getWorldPosition(), forwardOf(camera))
    scene.collapse = 1
    orb.place(from, Math.max(orb.scale, 0.35))
    scene.animateTo(0, Config.BLOOM_S, () => (orb.scale = 1))
    this.go(OrbState.SCENE_OPEN, "bloom")
  }

  // ---- SENDING ---------------------------------------------------------------
  private send(receiver: Receiver, pos: vec3): void {
    const {targeter, orb, bridge, overlay} = this.p
    this.holder = null
    this.sendTo = receiver
    this.sendAt = this.clock
    const token = ++this.sendToken
    targeter.pin(receiver)
    orb.flyTo(() => targeter.positionOf(receiver) || pos)
    this.go(OrbState.SENDING, `let go toward ${receiver.displayName}`)
    overlay.toast(`Sending to ${receiver.displayName}...`)
    const url = (this.orbSong && this.orbSong.trackUrl) || (bridge.now && bridge.now.trackUrl) || ""
    bridge
      .send("airdrop", {airdropName: receiver.airdropName || receiver.displayName, trackUrl: url})
      .then((r) => this.onSendResult(r, token))
  }

  private onSendResult(r: CmdResult, token: number): void {
    if (token !== this.sendToken || this.state !== OrbState.SENDING) return
    const {targeter, orb, overlay, camera} = this.p
    const receiver = this.sendTo
    const name = receiver ? receiver.displayName : "?"
    if (r.status === "sent" || r.status === "needs_click") {
      this.sendToken++
      const at = receiver ? targeter.positionOf(receiver) : null
      const fallback = orb.center
      orb.sinkInto(() => (receiver && targeter.positionOf(receiver)) || at || fallback)
      this.sentFlash = 1.6
      this.go(OrbState.SENT, r.status)
      overlay.toast(`AirDropped to ${name}`, GOOD, 3.5)
      return
    }
    this.sendToken++
    targeter.pin(null)
    const eye = camera.getWorldPosition()
    const back = eye.add(forwardOf(camera).uniformScale(40)).add(new vec3(0, -10, 0))
    orb.flyBack(back)
    this.go(OrbState.ORB_HELD, `send failed: ${r.detail || r.status}`)
    overlay.toast(`Couldn't send: ${r.detail || "error"}`, BAD, 4.5)
  }

  // ---- STOWED / SENT: pull a new song out of the phone -------------------------
  private waitingForPull(): void {
    const {phone, orb, input, overlay} = this.p
    const spot = phone.spot
    if (!this.pull) {
      for (const ptr of input.pointers) {
        if (!ptr.pinchDown || !ptr.tracked || ptr.holdsPhone) continue
        if (spot && spot.hand !== ptr.id && nearness(ptr, spot.pos) <= Config.PHONE_PULL_START_CM) {
          this.pull = {id: ptr.id, from: spot.pos, start: nearness(ptr, spot.pos)}
          orb.place(spot.pos, 0.1)
          print(`${TAG} pulling a song out of the phone (${ptr.id})`)
          return
        }
        if (!spot && Config.AIR_PULL_WITHOUT_PHONE && ptr.id !== "mouse") {
          this.pull = {id: ptr.id, from: ptr.point, start: 0}
          orb.place(ptr.point, 0.1)
          print(`${TAG} pulling a song out of the air (${ptr.id}; no phone seen)`)
          return
        }
      }
      return
    }
    const ptr = this.pointer(this.pull.id)
    const from = spot ? spot.pos : this.pull.from
    if (!ptr || ptr.pinchUp || (!ptr.tracked && ptr.lostFor > Config.HAND_LOST_S)) {
      this.pull = null
      orb.sinkInto(() => (phone.spot ? phone.spot.pos : from))
      return
    }
    if (!ptr.tracked) return
    const k = Math.max(0, Math.min(1, (nearness(ptr, from) - this.pull.start) / Config.PHONE_PULL_CM))
    orb.follow(ptr.point)
    orb.scale = 0.1 + 0.9 * k
    if (k >= 1) {
      this.pull = null
      this.holder = null
      this.sendTo = null
      this.p.targeter.pin(null)
      this.bloom(orb.center)
      this.command("next")
      overlay.toast("Next song")
    }
  }

  /** For the debug overlay. */
  get holderName(): string {
    return this.holder || (this.pull ? this.pull.id + " (pull)" : "-")
  }
}
