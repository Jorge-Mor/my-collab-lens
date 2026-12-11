/**
 * Together: hand the cover over (H1-H9, D7, D8, P4).
 * Lives on EnableOnReady/Together/TogetherParcel.
 *
 * While carrying, Inside the Track asks aimed(): the hand's direction from the eyes within 25 deg
 * of another wearer's head 60-400 cm away (level angles, heads from TogetherSpace). Let go
 * then and give() places the parcel (D8 revised) 45 cm from the receiver's head at card height
 * (8 cm below their eyes), turned 30 deg from their level forward toward the giver's side, its
 * face turned to their eyes: beside their card, never on their card, label, controls or pill
 * (H2b). The giver's pieces fly there and their card is back in Ready (ITT toss()).
 *
 * "itt_parcel": one JSON state, owned like itt_world (claim on create = the host; others ask
 * with a "parcel" event, the owner checks who sent it). Phases:
 *   waiting   shown in every pane at the same spot; the receiver's says "From <giver> · pinch
 *             to open", the others' "For <receiver>"
 *   carried   the receiver pinched it: hidden everywhere; their pieces rise from it (ITT takeParcel)
 *   waiting   again if the receiver let go without pulling (pieces back to the parcel)
 *   opened    the receiver opened it (the world opens through TogetherWorld as for any open)
 *   returned  the receiver left (the owner checks every second): gone
 * One parcel at a time: a new give replaces it. A late joiner reads the state and shows it.
 */
import {SessionController} from "SyncKit.lspkg/Core/SessionController"
import {SyncEntity} from "SyncKit.lspkg/Core/SyncEntity"
import {StorageProperty} from "SyncKit.lspkg/Core/StorageProperty"
import {StoragePropertySet} from "SyncKit.lspkg/Core/StoragePropertySet"
import {NetworkIdOptions} from "SyncKit.lspkg/Core/NetworkIdTools"
import {NetworkIdType} from "SyncKit.lspkg/Core/NetworkIdType"
import {NetworkMessage} from "SyncKit.lspkg/Core/NetworkMessage"
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import type {InteractorEvent} from "InteractionKit.lspkg/Core/Interactor/InteractorEvent"
import {HandOver, Home, InsideTheTrackInteraction, ownTargets} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"
import {CoverFrame} from "../../InsideTheTrack/Scripts/CoverFrame"
import {CoverLabel} from "../../InsideTheTrack/Scripts/CoverLabel"
import {CoverDust, DustFrame, DustPlace} from "../../InsideTheTrack/Scripts/CoverDust"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {
  colocatedObject,
  dirToShared,
  flat,
  fmt,
  fromShared,
  myName,
  otherPeers,
  peerById,
  toShared,
  triple,
  Triple,
  userName,
  vec,
} from "./TogetherSpace"

const LOG_TAG = "[Together]"
export const PARCEL_ID = "itt_parcel"
const PARCEL_REQUEST = "parcel"

// D7: aim
const AIM_DEG = 25
const AIM_NEAR = 60
const AIM_FAR = 400
const AIM_MIN_REACH = 8 // the hand this far out (level) from the eyes before it aims at all
// D8 (revised): place. The receiver's card sits straight ahead at 45 cm, 1-15 cm below the
// eyes; their controls ~22 cm and pill ~26 cm below. 30 deg aside puts the centre ~22 cm to the
// side: half the card (7) + half the parcel (6) = 13 cm, so ~9 cm clear (H2b).
const AHEAD = 45
const BELOW = 8
const TURN_DEG = 30
const AMBIGUOUS_DEG = 10 // a giver this near straight ahead (or behind): the parcel goes to the right
const SAY_S = 3 // the receiver's cue, as P2's "is here"
const PARCEL_SIZE = 12 // cm across the picture
const ARRIVE_S = 0.4 // the picture grows in as the dots land
const FLY_S = 0.9 // P4: dots from the giver's hand to the spot; as ITT TOSS_S + TOSS_STAGGER_S <= 1.2 s
const FLY_STAGGER_S = 0.25
// D13 cut 2: false = no dots in the other panes, the art just grows in over 0.4 s there.
// The giver's pane keeps its toss dots (ITT) either way.
const FLY_OTHERS = true
const DUST_TILES = 16 // per side: 256 dots, lighter than the card's 32
const LATE_JOIN_S = 1 // a parcel already there when this pane hooked shows at once (H9)
const PULSE = 0.03 // P4: a gentle pulse while it waits
const OWNER_CHECK_S = 1
const GIVE_CHECK_S = 3 // a guest's give not in the store by then: show what the store says

type Phase = "waiting" | "carried" | "opened" | "returned"
type ParcelState = {
  id: string
  phase: Phase
  giver: string
  giverId: string
  to: string
  toId: string
  pos: Triple // ColocatedWorld space
  face: Triple // unit, from the parcel to the receiver's eyes
  from: Triple // the giver's hand as they let go (for the dots, P4)
  album: string
}

@component
export class TogetherParcel extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("Jorge's Inside the Track. Not set: the one in the scene.")
  insideTheTrack: InsideTheTrackInteraction

  private state = StorageProperty.manualString("state", "")
  private entity: SyncEntity
  private hooked = false
  private changed = false
  private shownId = "" // the waiting parcel drawn here
  private carryingId = "" // the parcel this wearer is carrying
  private count = 0
  private checkIn = OWNER_CHECK_S
  private current: ParcelState | null = null

  // The parcel itself (made once, under ColocatedWorld when first shown).
  private root: SceneObject | null = null
  private art: SceneObject | null = null // face, frame and label: hidden while carried
  private faceMat: Material | null = null
  private frame: CoverFrame | null = null
  private label: CoverLabel | null = null
  private words: Text | null = null
  private interactable: Interactable | null = null
  private shownFor = 0
  private flyFor = -1 // >= 0 while the dots fly in
  private dust: CoverDust | null = null
  private dustMat: Material | null = null
  private hookedAt = 0
  private flownId = "" // the parcel whose dots have flown here (a put-back does not fly again)
  private missed = 0 // owner: checks in a row that found the receiver gone
  private givenId = "" // guest: the parcel this wearer gave, until the store has it
  private givenAt = 0

  onAwake(): void {
    if (!this.insideTheTrack) {
      this.insideTheTrack = findInScene<InsideTheTrackInteraction>(InsideTheTrackInteraction.getTypeName())
    }
    this.entity = new SyncEntity(
      this,
      new StoragePropertySet([this.state]),
      true,
      "Session",
      new NetworkIdOptions(NetworkIdType.Custom, PARCEL_ID),
    )
    this.state.onRemoteChange.add(() => (this.changed = true))
    this.entity.onEventReceived.add(PARCEL_REQUEST, (m: NetworkMessage<unknown>) => this.onRequest(m))
    SessionController.getInstance().onSessionLeft.add(() => this.unhook())
    SessionController.getInstance().onUserLeftSession.add((_s, user) => {
      // The receiver left: their parcel goes at once (the poll below is the backstop).
      const s = this.current
      if (user && s && user.connectionId === s.toId && this.entity.doIOwnStore()) this.returnParcel(s)
    })
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
    this.createEvent("OnDestroyEvent").bind(() => this.unhook())
  }

  // ---------------------------------------------------------------- session

  private onUpdate(): void {
    const ready = SessionController.getInstance().getIsReady() && this.entity.isSetupFinished
    if (!ready) {
      if (this.hooked) this.unhook()
      return
    }
    if (!this.hooked) this.hook()
    const dt = getDeltaTime()
    if (this.changed) {
      this.changed = false
      this.apply(this.read())
    }
    if (this.entity.doIOwnStore()) {
      this.checkIn -= dt
      if (this.checkIn <= 0) {
        this.checkIn = OWNER_CHECK_S
        this.returnIfReceiverLeft()
      }
    }
    // A give the host never wrote (it was leaving, or ownership moved): back to what the store says.
    if (this.givenId && getTime() - this.givenAt > GIVE_CHECK_S) {
      const stored = this.read()
      if (!stored || stored.id !== this.givenId) {
        print(`${LOG_TAG} parcel ${this.givenId} never reached the host`)
        if (stored) this.apply(stored)
        else this.dropShown()
      }
      this.givenId = ""
    }
    this.animate(dt)
  }

  private hook(): void {
    const track = this.insideTheTrack
    if (!track) return
    const self = this
    const handOver: HandOver = {
      aimed: (drop, head) => self.aimed(drop, head),
      give: (to, drop, head) => self.give(to, drop, head),
      parcelDone: (opened) => self.parcelDone(opened),
    }
    track.handOver = handOver
    this.hooked = true
    this.hookedAt = getTime()
    this.changed = true // a late joiner shows what waits (H9)
  }

  private dropShown(): void {
    this.current = null
    this.carryingId = ""
    this.shownId = ""
    this.hide()
  }

  private unhook(): void {
    if (this.insideTheTrack) this.insideTheTrack.handOver = null
    this.hooked = false
    this.carryingId = ""
    this.shownId = ""
    this.hide()
    this.current = null
  }

  // ---------------------------------------------------------------- giver

  /** D7: the wearer the hand points at, level, within 25 deg, 60-400 cm away; the nearest angle wins. */
  private aimed(drop: vec3, head: vec3): {id: string; name: string} | null {
    const reach = flat(drop.sub(head))
    if (reach.length < AIM_MIN_REACH) return null
    const out = reach.normalize()
    let best: {id: string; name: string} | null = null
    let bestDot = Math.cos((AIM_DEG * Math.PI) / 180)
    for (const peer of otherPeers()) {
      const to = flat(peer.head.sub(head))
      const d = to.length
      if (d < AIM_NEAR || d > AIM_FAR) continue
      const dot = out.dot(to.normalize())
      if (dot >= bestDot) {
        bestDot = dot
        best = {id: peer.id, name: peer.name}
      }
    }
    return best
  }

  /** D8: the parcel's spot for `to`; publishes it and returns it (world) for the pieces to fly to. */
  private give(to: {id: string; name: string}, drop: vec3, head: vec3): Home | null {
    const peer = peerById(to.id)
    if (!peer) return null
    const pos = parcelSpot(peer.head, peer.fwd, head)
    const face = peer.head.sub(pos).normalize() // its face (+Z) turned to the receiver's eyes
    const session = SessionController.getInstance()
    const next: ParcelState = {
      id: this.nextId(),
      phase: "waiting",
      giver: myName(), // never empty (N1)
      giverId: session.getLocalConnectionId() || "",
      to: to.name,
      toId: to.id,
      pos: triple(toShared(pos)),
      face: triple(dirToShared(face)),
      from: triple(toShared(drop)),
      album: this.insideTheTrack.albumName,
    }
    this.carryingId = "" // handing on a parcel this wearer carried replaces it
    print(`${LOG_TAG} parcel sent to ${to.name}`)
    this.publish(next)
    this.apply(next)
    if (!this.entity.doIOwnStore()) {
      this.givenId = next.id
      this.givenAt = getTime()
    }
    const rot = quat.lookAt(face, vec3.up())
    return {position: pos, right: rot.multiplyVec3(vec3.right()), up: rot.multiplyVec3(vec3.up()), size: PARCEL_SIZE}
  }

  // ---------------------------------------------------------------- receiver

  private onPinch(e: InteractorEvent): void {
    const s = this.current
    if (!s || s.phase !== "waiting") return
    const me = SessionController.getInstance().getLocalConnectionId()
    if (s.toId !== me) {
      print(`${LOG_TAG} parcel is for ${s.to}`) // H4
      return
    }
    if (!this.root) return
    const t = this.root.getTransform()
    const home: Home = {position: t.getWorldPosition(), right: t.right, up: t.up, size: PARCEL_SIZE}
    // As a pinch on the card: hand or mouse, the carry follows that interactor.
    if (!this.insideTheTrack.takeParcel(e.interactor, home)) return
    this.carryingId = s.id
    this.publish({...s, phase: "carried"})
    this.apply({...s, phase: "carried"})
  }

  /** ITT: the carry from the parcel ended: opened, or back to the parcel (it waits again). */
  private parcelDone(opened: boolean): void {
    const s = this.current
    const carried = this.carryingId
    this.carryingId = ""
    if (!s || s.id !== carried) {
      // Replaced while carried (re-given): nothing of it may stay, its collider least of all.
      if (!s || s.phase !== "waiting") this.hide()
      return
    }
    const next: ParcelState = {...s, phase: opened ? "opened" : "waiting"}
    this.publish(next)
    this.apply(next)
  }

  // ---------------------------------------------------------------- the store

  private publish(next: ParcelState): void {
    if (this.entity.doIOwnStore()) {
      this.state.setPendingValue(JSON.stringify(next))
    } else {
      this.entity.sendEvent(PARCEL_REQUEST, next, true)
    }
  }

  /** Owner: a guest gave, took, put back or opened; only the receiver may do the last three. */
  private onRequest(message: NetworkMessage<unknown>): void {
    if (!this.entity.doIOwnStore()) return
    const session = SessionController.getInstance()
    const sender = message.senderConnectionId
    const user = sender && sender !== session.getLocalConnectionId() ? session.getUserByConnectionId(sender) : null
    const next = message.data as ParcelState
    if (!user || !isParcel(next)) return
    const now = this.current
    let write: ParcelState
    if (!now || next.id !== now.id) {
      // A new parcel: the sender gives it, to someone else who is here.
      const to = next.phase === "waiting" ? session.getUserByConnectionId(next.toId) : null
      if (!to || next.toId === sender) return
      write = {...next, giver: userName(user), giverId: sender, to: userName(to)}
    } else {
      // Only its receiver moves a parcel on, and only waiting -> carried -> waiting | opened.
      const step = `${now.phase}>${next.phase}`
      if (now.toId !== sender || ["waiting>carried", "carried>waiting", "carried>opened"].indexOf(step) < 0) return
      write = {...now, phase: next.phase}
    }
    this.state.setPendingValue(JSON.stringify(write))
    this.apply(write)
  }

  /** Owner, every second: a parcel whose receiver has left goes back (H8). */
  private returnIfReceiverLeft(): void {
    const s = this.current
    if (!s || (s.phase !== "waiting" && s.phase !== "carried")) return
    const session = SessionController.getInstance()
    // A brief disconnect empties the user list: two misses in a row, with users known, count.
    if (session.getUsers().length === 0 || session.getUserByConnectionId(s.toId)) {
      this.missed = 0
      return
    }
    this.missed++
    if (this.missed >= 2) this.returnParcel(s)
  }

  private returnParcel(s: ParcelState): void {
    if (s.phase !== "waiting" && s.phase !== "carried") return
    this.missed = 0
    print(`${LOG_TAG} parcel returned: ${s.to} left`)
    const next: ParcelState = {...s, phase: "returned"}
    this.state.setPendingValue(JSON.stringify(next))
    this.apply(next)
  }

  private apply(s: ParcelState | null): void {
    if (!s) return
    if (s.id === this.givenId && this.read() && (this.read() as ParcelState).id === s.id) this.givenId = ""
    const before = this.current
    this.current = s
    if (s.phase === "waiting") {
      if (this.shownId !== s.id || !before || before.phase !== "waiting") this.show(s)
      return
    }
    if (this.shownId) print(`${LOG_TAG} parcel ${s.phase === "carried" ? `taken by ${s.to}` : s.phase}`)
    this.shownId = ""
    this.hide()
  }

  private read(): ParcelState | null {
    const json = this.state.currentOrPendingValue as string
    if (!json) return null
    try {
      const parsed = JSON.parse(json)
      return isParcel(parsed) ? parsed : null
    } catch (e) {
      return null
    }
  }

  private nextId(): string {
    this.count++
    return `${SessionController.getInstance().getLocalConnectionId() || "me"}#p${this.count}#${Math.floor(getTime() * 1000)}`
  }

  // ---------------------------------------------------------------- the parcel you see

  private show(s: ParcelState): void {
    const parent = colocatedObject()
    if (!parent) return
    this.build(parent)
    const root = this.root as SceneObject
    root.enabled = true
    const t = root.getTransform()
    // In ColocatedWorld's own space: it stays put as ColocatedWorld settles on the room.
    t.setLocalPosition(vec(s.pos))
    t.setLocalRotation(quat.lookAt(vec(s.face), vec3.up()))
    ;(this.faceMat as Material).mainPass.baseTex = this.insideTheTrack.coverPicture
    const mine = s.toId === SessionController.getInstance().getLocalConnectionId()
    ;(this.words as Text).text = mine ? `From ${s.giver} · pinch to open` : `For ${s.to}`
    const isNew = this.flownId !== s.id
    this.flownId = s.id
    this.shownId = s.id
    this.shownFor = 0
    // P4: a new parcel flies in as dots from the giver's hand. The giver's own pieces do that
    // in their pane (ITT toss); a late joiner, or one put back, just shows.
    const session = SessionController.getInstance()
    const fresh = isNew && getTime() - this.hookedAt > LATE_JOIN_S && s.phase === "waiting"
    const mineGiven = s.giverId === session.getLocalConnectionId()
    const flies = fresh && (mineGiven || FLY_OTHERS) // the giver's art waits for their toss dots
    this.flyFor = flies ? 0 : -1
    ;(this.art as SceneObject).enabled = !flies
    if (flies && !mineGiven) this.fly(vec(s.from), t)
    // Should (H3): without sound, the receiver's cue that something landed beside their card.
    if (isNew && mine) this.say(`${s.giver} handed you the cover`)
    const world = fromShared(vec(s.pos))
    print(`${LOG_TAG} parcel for ${s.to} at ${fmt(vec(s.pos))} (world ${fmt(world)})`)
  }

  /** Inside the Track's own label line, as TogetherJoin's "is here" (P2): `say` is private to it. */
  private say(words: string): void {
    print(`${LOG_TAG} ${words}`)
    const track = this.insideTheTrack as unknown as {say?: (words: string, seconds?: number) => void}
    if (track && typeof track.say === "function") track.say(words, SAY_S)
  }

  private hide(): void {
    if (this.art) this.art.enabled = false
    if (this.dust) this.dust.visible = false
    this.flyFor = -1
    // The root (and its collider) stays while this wearer still carries from it: a disabled
    // interactable would cancel the pinch. parcelDone() clears carryingId and hides it then.
    if (this.root && !this.carryingId) this.root.enabled = false
  }

  /** P4: the dots leave the giver's hand (shared space) for the parcel's spot. */
  private fly(handShared: vec3, spot: Transform): void {
    const dust = this.dust as CoverDust
    ;(this.dustMat as Material).mainPass.baseTex = this.insideTheTrack.coverPicture
    const hand = fromShared(handShared)
    dust.snapToCard(this.dustFrame(hand, spot, 0.15)) // bunched in the hand
    dust.visible = true
    dust.begin(DustPlace.Card, FLY_S, FLY_STAGGER_S)
  }

  private dustFrame(at: vec3, spot: Transform, scale: number): DustFrame {
    const cam = WorldCameraFinderProvider.getInstance().getTransform()
    return {
      cardPos: at,
      cardRight: spot.right,
      cardUp: spot.up,
      cardScale: scale,
      cloudPos: at,
      camRight: cam.right,
      camUp: cam.up,
      glassesPos: cam.getWorldPosition(),
    }
  }

  private animate(dt: number): void {
    if (!this.root || !this.shownId) return
    if (this.flyFor >= 0) {
      this.flyFor += dt
      const spot = this.root.getTransform()
      if (this.dust && this.dust.visible) this.dust.update(dt, this.dustFrame(spot.getWorldPosition(), spot, 1))
      if (this.flyFor < FLY_S + FLY_STAGGER_S) return
      this.flyFor = -1
      if (this.dust) this.dust.visible = false
      ;(this.art as SceneObject).enabled = true
      this.shownFor = 0
    }
    this.shownFor += dt
    const grow = Math.min(1, this.shownFor / ARRIVE_S)
    const k = 1 - Math.pow(1 - grow, 3)
    const pulse = 1 + PULSE * Math.sin(this.shownFor * 2.2)
    const scale = Math.max(0.05, k * pulse)
    // The art grows and pulses; the root (its collider, the Home given to ITT) stays at 1.
    ;(this.art as SceneObject).getTransform().setLocalScale(new vec3(scale, scale, scale))
    // The shared cover's picture, as this device has it now (a late joiner's is still loading).
    const picture = this.insideTheTrack.coverPicture
    const pass = (this.faceMat as Material).mainPass
    if (picture && (!pass.baseTex || !pass.baseTex.isSame(picture))) pass.baseTex = picture
    if (this.frame) {
      const mine = this.current && this.current.toId === SessionController.getInstance().getLocalConnectionId()
      this.frame.update(dt, {pinchable: !!mine, pressed: false, hoverer: null, light: 1})
    }
    if (this.label) this.label.update()
  }

  private build(parent: SceneObject): void {
    if (this.root && !isNull(this.root)) return
    const root = global.scene.createSceneObject("Parcel")
    root.setParent(parent)
    root.layer = parent.layer
    this.root = root
    ownTargets.push(root) // a pinch on the parcel is the parcel's, never a pull of this wearer's cover (N4: nothing near it is refused)
    const art = global.scene.createSceneObject("ParcelArt")
    art.setParent(root)
    this.art = art
    const card = global.scene.createSceneObject("ParcelCard")
    card.setParent(art)
    const face = global.scene.createSceneObject("ParcelFace")
    face.setParent(card)
    face.getTransform().setLocalScale(new vec3(PARCEL_SIZE, PARCEL_SIZE, 1))
    const visual = face.createComponent("Component.RenderMeshVisual")
    visual.mesh = unitQuad()
    this.faceMat = (requireAsset("../../InsideTheTrack/Materials/CoverUnlit.mat") as Material).clone()
    visual.mainMaterial = this.faceMat
    this.frame = new CoverFrame(card, PARCEL_SIZE)
    const wordsObj = global.scene.createSceneObject("ParcelWords")
    wordsObj.setParent(art)
    const words = wordsObj.createComponent("Component.Text")
    words.size = 30
    words.horizontalAlignment = HorizontalAlignment.Center
    words.verticalAlignment = VerticalAlignment.Center
    this.words = words
    this.label = new CoverLabel(art, words)
    this.label.setSong("", "")
    this.label.root.getTransform().setLocalPosition(new vec3(0, PARCEL_SIZE / 2 + 1.5, 0))
    // The pinch target: on the root, not the art, so hiding the art never cancels a pinch in progress.
    const collider = root.createComponent("Physics.ColliderComponent")
    const shape = Shape.createBoxShape()
    shape.size = new vec3(PARCEL_SIZE, PARCEL_SIZE, 2)
    collider.shape = shape
    collider.fitVisual = false
    const interactable = root.createComponent(Interactable.getTypeName()) as Interactable
    interactable.targetingMode = 3 // Direct + Indirect
    interactable.allowMultipleInteractors = false
    interactable.onTriggerStart.add((e: InteractorEvent) => this.onPinch(e))
    // The carry from the parcel ends on the parcel's own trigger, as the card's on the card's.
    interactable.onTriggerEnd.add((e: InteractorEvent) => this.insideTheTrack.parcelReleased(e.interactor, true))
    // Carried away, the hand no longer points at the parcel: that release comes as "outside" (as on the card).
    interactable.onTriggerEndOutside.add((e: InteractorEvent) => this.insideTheTrack.parcelReleased(e.interactor, true))
    interactable.onTriggerCanceled.add((e: InteractorEvent) => this.insideTheTrack.parcelReleased(e.interactor, false))
    this.interactable = interactable
    // P4: its own dots. CoverDust writes world positions into its mesh, so its parent must sit
    // at the world's origin: a scene root of its own (not ColocatedWorld, not EnableOnReady).
    this.dustMat = (requireAsset("../../InsideTheTrack/Materials/CoverDust.mat") as Material).clone()
    const dot = requireAsset("../../InsideTheTrack/Textures/DustDot.png") as Texture
    const dustRoot = global.scene.createSceneObject("ParcelDust")
    this.dust = new CoverDust(dustRoot, this.dustMat, dot, DUST_TILES, PARCEL_SIZE)
    this.dust.visible = false
  }
}

/**
 * D8 (revised): 45 cm from the receiver's head along their level forward turned 30 deg toward the
 * giver (the sign of the level cross product; a giver straight ahead or behind: to the right), 8 cm
 * below their eyes. All in world space.
 */
export function parcelSpot(receiverHead: vec3, receiverFwd: vec3, giverHead: vec3): vec3 {
  let fwd = flat(receiverFwd)
  fwd = fwd.length > 1e-3 ? fwd.normalize() : new vec3(0, 0, -1)
  const right = fwd.cross(vec3.up()).normalize() // looking down -Z, this is +X
  const toGiver = flat(giverHead.sub(receiverHead))
  // fwd x toGiver points down (y < 0) when the giver is on the right, up when on the left. Within
  // AMBIGUOUS_DEG of straight ahead or behind that sign is head-tracking noise (it flipped from one
  // run to the next): the right, always.
  const across = toGiver.length > 1e-3 ? fwd.cross(toGiver.normalize()).y : 0
  const side = across > Math.sin((AMBIGUOUS_DEG * Math.PI) / 180) ? -1 : 1
  const a = (TURN_DEG * Math.PI) / 180
  const dir = fwd.uniformScale(Math.cos(a)).add(right.uniformScale(side * Math.sin(a)))
  return receiverHead.add(dir.uniformScale(AHEAD)).sub(new vec3(0, BELOW, 0))
}

function isParcel(s: unknown): s is ParcelState {
  const p = s as ParcelState
  return !!p && typeof p.id === "string" && typeof p.phase === "string" && Array.isArray(p.pos) && Array.isArray(p.face)
}

/** A 1 x 1 square facing +Z, with the picture upright on it (as Inside the Track's). */
function unitQuad(): RenderMesh {
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16
  builder.appendVerticesInterleaved([-0.5, -0.5, 0, 0, 0, 0.5, -0.5, 0, 1, 0, 0.5, 0.5, 0, 1, 1, -0.5, 0.5, 0, 0, 1])
  builder.appendIndices([0, 1, 2, 0, 2, 3])
  builder.updateMesh()
  return builder.getMesh()
}

function findInScene<T>(typeName: string): T | null {
  const count = global.scene.getRootObjectsCount()
  for (let i = 0; i < count; i++) {
    const found = searchFor(global.scene.getRootObject(i), typeName)
    if (found) return found as unknown as T
  }
  return null
}

function searchFor(obj: SceneObject, typeName: string): Component | null {
  const c = obj.getComponent(typeName as keyof ComponentNameMap) as Component
  if (c) return c
  for (let i = 0; i < obj.getChildrenCount(); i++) {
    const found = searchFor(obj.getChild(i), typeName)
    if (found) return found
  }
  return null
}
