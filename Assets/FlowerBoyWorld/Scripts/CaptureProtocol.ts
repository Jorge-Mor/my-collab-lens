/**
 * The capture protocol: a fixed sequence of plain hand actions that captures the world in
 * front of the wearer and compresses it into pixels. Each action has one consequence.
 *
 *   PINCH     pinch toward the world, the hand out in front (at least FAR_CM from the eyes)
 *   HOLD      keep the pinch for HOLD_S: the world is captured (event "capture")
 *   PULL      keep pinching and draw the hand straight back toward you: `progress` runs
 *             0 to 1 as it comes in, until it is NEAR_CM from the eyes (event "atBody")
 *   COMPRESS  at the body, let the fingers part and pinch once more (event "compress")
 *   RELEASE   open the hand (event "release")
 *
 * Letting go during the pull (the fingers open for OPEN_GRACE_S) cancels it (event "abort").
 * At the body the protocol is forgiving, because the hand is close to the glasses' cameras
 * and may be lost: a hand that opens and stays open, is lost, or waits BODY_WAIT_S, counts
 * as compressed and released.
 *
 * Pinching is read with the Interaction Kit's own pinch detector, the same one every pinch
 * in the Lens uses, so it behaves alike on the glasses and in the Preview.
 */
import {IK} from "InteractionKit.lspkg/IK"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"

export enum CaptureStep {
  Idle = "Idle",
  Holding = "Holding",
  Pulling = "Pulling",
  AtBody = "AtBody",
  Compressed = "Compressed",
}

export type CaptureEvent =
  | {type: "capture"; point: vec3; dir: vec3}
  | {type: "abort"; why: string}
  | {type: "atBody"}
  | {type: "compress"}
  | {type: "release"}

/** The pinch must start at least this far from the eyes: out toward the world. cm. */
const FAR_CM = 28
/** The pull ends this close to the eyes. cm. */
const NEAR_CM = 20
/** The pinch must be in front, within this angle of where the wearer looks. */
const FRONT_DEG = 45
/** A pinch held this long captures. */
const HOLD_S = 0.35
/** A pinch counts only if the hand was open this recently: no capture by a hand already pinching. */
const PRIMED_S = 1.5
/** During the pull, fingers open this long cancel it; shorter is tracking flicker. */
const OPEN_GRACE_S = 0.15
/** A hand lost this long during the hold or pull cancels it. */
const LOST_S = 0.5
/** At the body, a hand left open this long has skipped the compress: it is done for it. */
const BODY_OPEN_S = 0.8
/** At the body, the compress happens by itself after this long. */
const BODY_WAIT_S = 4
/** After the compress, the hand is taken as released after this long at most. */
const RELEASE_WAIT_S = 2.5

export class CaptureProtocol {
  step = CaptureStep.Idle
  /** How far the pull has come, 0 (where it was captured) to 1 (at the body). */
  progress = 0

  private readonly hands: TrackedHand[] = [IK.HandInputData.getHand("right"), IK.HandInputData.getHand("left")]
  private readonly lastOpenAt: number[] = [-Infinity, -Infinity]
  private active: TrackedHand | null = null
  private clock = 0
  private time = 0
  private openFor = 0
  private lostFor = 0
  private parted = false
  private startReach = 0
  private pinchAt = vec3.zero()

  /** Where the pinch is: between the thumb and index tips. */
  get point(): vec3 {
    return this.pinchAt
  }

  /** Back to the start without an event: the Lens moved on. */
  reset(): void {
    this.step = CaptureStep.Idle
    this.active = null
    this.progress = 0
  }

  /** Reads the hands once a frame. `armed`: a capture may start now. */
  update(dt: number, eye: vec3, gaze: vec3, armed: boolean): CaptureEvent | null {
    this.clock += dt
    this.time += dt
    for (let i = 0; i < this.hands.length; i++) {
      const h = this.hands[i]
      if (h.isTracked() && !h.isPinching()) this.lastOpenAt[i] = this.clock
    }
    switch (this.step) {
      case CaptureStep.Idle:
        return armed ? this.tryStart(eye, gaze) : null
      case CaptureStep.Holding:
        return this.hold(dt, eye)
      case CaptureStep.Pulling:
        return this.pull(dt, eye)
      case CaptureStep.AtBody:
        return this.atBody(dt)
      case CaptureStep.Compressed:
        return this.compressed(dt)
    }
    return null
  }

  private tryStart(eye: vec3, gaze: vec3): CaptureEvent | null {
    for (let i = 0; i < this.hands.length; i++) {
      const h = this.hands[i]
      if (!h.isTracked() || !h.isPinching()) continue
      const at = this.read(h)
      const to = at.sub(eye)
      const reach = to.length
      const angle = to.angleTo(gaze) * MathUtils.RadToDeg
      const primed = this.clock - this.lastOpenAt[i] <= PRIMED_S
      if (reach < FAR_CM || angle > FRONT_DEG || !primed) continue
      this.active = h
      this.go(CaptureStep.Holding)
      print(`[CaptureProtocol] Pinch: ${h.handType} hand ${reach.toFixed(0)} cm out, ${angle.toFixed(0)} deg`)
      return null
    }
    return null
  }

  private hold(dt: number, eye: vec3): CaptureEvent | null {
    const h = this.active
    if (!h || !h.isTracked() || !h.isPinching()) {
      this.reset() // let go before the hold: nothing was captured
      return null
    }
    const at = this.read(h)
    if (this.time < HOLD_S) return null
    this.startReach = at.distance(eye)
    this.progress = 0
    this.openFor = 0
    this.lostFor = 0
    this.go(CaptureStep.Pulling)
    print(`[CaptureProtocol] Hold: captured at ${this.startReach.toFixed(0)} cm`)
    return {type: "capture", point: at, dir: at.sub(eye).normalize()}
  }

  private pull(dt: number, eye: vec3): CaptureEvent | null {
    const h = this.active!
    if (!h.isTracked()) {
      this.lostFor += dt
      return this.lostFor > LOST_S ? this.abort("hand lost") : null
    }
    this.lostFor = 0
    this.openFor = h.isPinching() ? 0 : this.openFor + dt
    if (this.openFor > OPEN_GRACE_S) return this.abort("let go during the pull")
    const reach = this.read(h).distance(eye)
    const span = Math.max(5, this.startReach - NEAR_CM)
    // It only ever comes in: a hand that drifts back out holds where it got to.
    this.progress = Math.max(this.progress, Math.min(1, (this.startReach - reach) / span))
    if (this.progress < 1) return null
    this.parted = false
    this.openFor = 0
    this.lostFor = 0
    this.go(CaptureStep.AtBody)
    print(`[CaptureProtocol] Pull: at the body`)
    return {type: "atBody"}
  }

  private atBody(dt: number): CaptureEvent | null {
    const h = this.active!
    if (!h.isTracked()) {
      this.lostFor += dt
      if (this.lostFor > LOST_S) return this.compress("hand lost at the body", true)
      return null
    }
    this.lostFor = 0
    if (!h.isPinching()) {
      this.parted = true
      this.openFor += dt
      if (this.openFor > BODY_OPEN_S) return this.compress("hand opened", true)
    } else if (this.parted) {
      this.read(h)
      return this.compress("pinched again", false)
    }
    return this.time > BODY_WAIT_S ? this.compress("waited", false) : null
  }

  private compressed(dt: number): CaptureEvent | null {
    const h = this.active
    const open = !h || !h.isTracked() || !h.isPinching()
    this.openFor = open ? this.openFor + dt : 0
    if (this.openFor > 0.1 || this.time > RELEASE_WAIT_S) {
      this.reset()
      print(`[CaptureProtocol] Release`)
      return {type: "release"}
    }
    return null
  }

  /** `released`: the hand is already open, so the release follows straight away. */
  private compress(why: string, released: boolean): CaptureEvent {
    this.openFor = released ? 1 : 0
    this.go(CaptureStep.Compressed)
    print(`[CaptureProtocol] Compress: ${why}`)
    return {type: "compress"}
  }

  private abort(why: string): CaptureEvent {
    this.reset()
    print(`[CaptureProtocol] Cancelled: ${why}`)
    return {type: "abort", why}
  }

  private go(step: CaptureStep): void {
    this.step = step
    this.time = 0
  }

  private read(h: TrackedHand): vec3 {
    this.pinchAt = h.thumbTip.position.add(h.indexTip.position).uniformScale(0.5)
    return this.pinchAt
  }
}
