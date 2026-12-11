/**
 * Finds the receivers' iPhones and locks onto the one the wearer looks at.
 *
 * Each receiver's phone shows a marker image full screen (or wears a printed copy); a
 * Marker Tracking component finds it. Only while the orb is held, the phone nearest the
 * gaze ray locks once it stays within LOCK_DEG for LOCK_DWELL_S, and unlocks past
 * UNLOCK_DEG. A ring fills during the dwell, then closes and shows the receiver's name.
 *
 * In the Lens Studio Preview the camera can't see a phone, so a stand-in phone showing
 * the marker stands a step away to the right and counts as tracked.
 */
import {Config, Receiver, TAG} from "./Config"
import type {GazeRay} from "./GazeProvider"
import {forwardOf} from "./GazeProvider"
import {Label, Ring} from "./Visuals"

interface Target {
  receiver: Receiver
  object: SceneObject
  tracker: MarkerTrackingComponent | null
  /** Last seen position and when (clock seconds). */
  pos: vec3
  seenAt: number
  standIn: boolean
}

export interface Lock {
  receiver: Receiver
  pos: vec3
  /** Seconds since the lock appeared. */
  age: number
}

export class GazeTargeter {
  private readonly targets: Target[] = []
  private readonly ring = new Ring("MusicDropLockRing")
  private readonly label = new Label("MusicDropLockName", 48)
  private clock = 0
  private dwellOn: Target | null = null
  private dwellFor = 0
  private locked: Target | null = null
  private lockedAt = 0
  /** Lock only while true (the orb is held). */
  active = false
  /** While true the ring stays on this target regardless of gaze (sending / sent). */
  private pinned: Target | null = null
  /** The mouse aims precisely, so the Preview locks tighter: a click in the middle of the view must not lock the stand-in. */
  private readonly lockDeg = global.deviceInfoSystem.isEditor() ? 6 : Config.LOCK_DEG
  private readonly unlockDeg = global.deviceInfoSystem.isEditor() ? 9 : Config.UNLOCK_DEG

  constructor(
    private readonly camera: SceneObject,
    receivers: {receiver: Receiver; marker: Texture | null}[],
    standIn: SceneObject | null,
  ) {
    const editor = global.deviceInfoSystem.isEditor()
    for (const r of receivers) {
      if (editor && standIn) {
        const camT = camera.getTransform()
        standIn.enabled = true
        this.targets.push({receiver: r.receiver, object: standIn, tracker: null, pos: vec3.zero(), seenAt: 0, standIn: true})
        this.placeStandIns(camT.getWorldPosition(), forwardOf(camT))
        print(`${TAG} target: stand-in phone for ${r.receiver.displayName} (Preview)`)
        continue
      }
      if (!r.marker) {
        print(`${TAG} target: no marker image for ${r.receiver.displayName}; it can't be found`)
        continue
      }
      // Under the camera, as the team's PhoneCover does it (proven on SPECS).
      const obj = global.scene.createSceneObject(`Marker_${r.receiver.markerId}`)
      obj.setParent(camera)
      let tracker: MarkerTrackingComponent | null = null
      try {
        const marker = r.marker.createMarkerAsset()
        marker.height = Config.MARKER_HEIGHT_CM
        tracker = obj.createComponent("Component.MarkerTrackingComponent") as MarkerTrackingComponent
        tracker.marker = marker
        const name = r.receiver.displayName
        tracker.onMarkerFound = () => print(`${TAG} target: sees ${name}'s phone`)
        tracker.onMarkerLost = () => print(`${TAG} target: lost ${name}'s phone`)
      } catch (e) {
        print(`${TAG} target: can't track the marker for ${r.receiver.displayName}: ${e}`)
      }
      this.targets.push({receiver: r.receiver, object: obj, tracker, pos: vec3.zero(), seenAt: -99, standIn: false})
    }
  }

  /**
   * Preview only: the receiver's stand-in phone stands a step away, a little right of `heading`
   * (the open scene's), in view, so the orb can be dragged onto it. Called every frame, so it
   * stays put while the wearer stands still and comes along when they move.
   */
  placeStandIns(eye: vec3, heading: vec3): void {
    const flat = new vec3(heading.x, 0, heading.z)
    if (flat.length < 0.001) return
    const f = flat.normalize()
    const right = f.cross(vec3.up()).normalize()
    const pos = eye.add(f.uniformScale(150)).add(right.uniformScale(26)).add(vec3.up().uniformScale(-12))
    for (const t of this.targets) {
      if (!t.standIn) continue
      t.pos = pos
      const tr = t.object.getTransform()
      tr.setWorldPosition(pos)
      tr.setWorldRotation(quat.lookAt(eye.sub(pos).normalize(), vec3.up()))
    }
  }

  get lock(): Lock | null {
    const t = this.locked
    return t ? {receiver: t.receiver, pos: t.pos, age: this.clock - this.lockedAt} : null
  }

  /** Where a receiver's phone is now (last seen), for the orb to fly to. */
  positionOf(receiver: Receiver): vec3 | null {
    for (const t of this.targets) if (t.receiver === receiver) return t.pos
    return null
  }

  /** How many receivers' phones are in view now (for the debug overlay). */
  get visibleCount(): number {
    let n = 0
    for (const t of this.targets) if (this.present(t)) n++
    return n
  }

  /** Keep the ring on this receiver (sending / sent), or null to go back to gaze. */
  pin(receiver: Receiver | null): void {
    this.pinned = null
    if (receiver) for (const t of this.targets) if (t.receiver === receiver) this.pinned = t
  }

  clearLock(): void {
    this.locked = null
    this.dwellOn = null
    this.dwellFor = 0
  }

  private present(t: Target): boolean {
    return t.standIn || this.clock - t.seenAt <= Config.TARGET_GRACE_S
  }

  update(dt: number, gaze: GazeRay, cameraT: Transform, flash: number): void {
    this.clock += dt
    for (const t of this.targets) {
      if (t.standIn) continue
      if (t.tracker && t.tracker.isTracking()) {
        t.pos = t.object.getTransform().getWorldPosition()
        t.seenAt = this.clock
      }
    }

    if (this.pinned) {
      this.dwellOn = null
      const t = this.pinned
      const k = 0.6 + 0.4 * flash
      this.ring.show(t.pos, 9 + 3 * flash, 1, new vec4(0.4 * k, 1.0 * k, 0.6 * k, 1), cameraT)
      this.showName(t, cameraT)
      return
    }

    if (!this.active) {
      this.clearLock()
      this.ring.hide()
      this.label.hide()
      return
    }

    // The phone nearest the gaze ray, and its angle.
    let best: Target | null = null
    let bestDeg = 999
    for (const t of this.targets) {
      if (!this.present(t)) continue
      const to = t.pos.sub(gaze.origin)
      if (to.length < 1) continue
      const deg = to.angleTo(gaze.dir) * MathUtils.RadToDeg
      if (deg < bestDeg) {
        bestDeg = deg
        best = t
      }
    }

    if (this.locked) {
      const t = this.locked
      const deg = t.pos.sub(gaze.origin).angleTo(gaze.dir) * MathUtils.RadToDeg
      if (!this.present(t) || deg > this.unlockDeg) {
        print(`${TAG} target: unlocked ${t.receiver.displayName} (${this.present(t) ? deg.toFixed(0) + " deg" : "lost"})`)
        this.clearLock()
      }
    }
    if (!this.locked) {
      if (best && bestDeg < this.lockDeg) {
        if (this.dwellOn !== best) {
          this.dwellOn = best
          this.dwellFor = 0
        }
        this.dwellFor += dt
        if (this.dwellFor >= Config.LOCK_DWELL_S) {
          this.locked = best
          this.lockedAt = this.clock
          print(`${TAG} target: locked ${best.receiver.displayName} at ${bestDeg.toFixed(1)} deg`)
        }
      } else {
        this.dwellOn = null
        this.dwellFor = 0
      }
    }

    if (this.locked) {
      const pulse = 0.85 + 0.15 * Math.sin(this.clock * 8)
      this.ring.show(this.locked.pos, 9, 1, new vec4(0.45 * pulse, 0.9 * pulse, 1.0 * pulse, 1), cameraT)
      this.showName(this.locked, cameraT)
    } else if (this.dwellOn) {
      this.ring.show(this.dwellOn.pos, 9, this.dwellFor / Config.LOCK_DWELL_S, new vec4(0.35, 0.6, 0.8, 1), cameraT)
      this.label.hide()
    } else {
      this.ring.hide()
      this.label.hide()
    }
  }

  private showName(t: Target, cameraT: Transform): void {
    const up = cameraT.getWorldRotation().multiplyVec3(new vec3(0, 1, 0))
    this.label.show(t.receiver.displayName, t.pos.add(up.uniformScale(14)), cameraT)
  }
}
