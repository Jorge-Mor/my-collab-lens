/**
 * One view of "who is pinching where" for the gesture controller: the two tracked hands
 * on SPECS (Interaction Kit's own pinch detector), and in the Lens Studio Preview the
 * mouse (a click is a pinch; the pinch point rides the mouse ray at a fixed depth).
 *
 * Pinch and release are debounced, so a one-frame flicker of tracking is neither.
 * While a hand is out of tracking its pinch state is held, not dropped: losing sight
 * of a hand must not count as letting go of the orb.
 */
import {InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {IK} from "InteractionKit.lspkg/IK"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"
import {Config} from "./Config"

export type PointerId = "left" | "right" | "mouse"

export interface Pointer {
  id: PointerId
  /** Seen this frame. */
  tracked: boolean
  /** Debounced pinch state. */
  pinching: boolean
  /** True on the frame a pinch starts / ends. */
  pinchDown: boolean
  pinchUp: boolean
  /** Where it pinches (between thumb and index, or on the mouse ray). Last known while untracked. */
  point: vec3
  /** For the mouse: its ray, to measure "near" as distance from the ray. Null for hands. */
  rayStart: vec3 | null
  rayDir: vec3 | null
  /** Seconds since this hand was last seen open (fingers apart); grows while it is out of sight. */
  openAgo: number
  /** Seconds since last tracked. */
  lostFor: number
  /** The glasses say this hand holds a phone. */
  holdsPhone: boolean
}

/** How far out the mouse's "hand" is, along its ray, in cm. */
const MOUSE_DEPTH_CM = 50

export class HandState {
  readonly p: Pointer
  private rawFor = 0
  private holdsPhone = false

  constructor(
    readonly hand: TrackedHand,
    id: PointerId,
  ) {
    this.p = {
      id, tracked: false, pinching: false, pinchDown: false, pinchUp: false, point: vec3.zero(),
      rayStart: null, rayDir: null, openAgo: 99, lostFor: 99, holdsPhone: false,
    }
    hand.onPhoneInHandBegin.add(() => (this.holdsPhone = true))
    hand.onPhoneInHandEnd.add(() => (this.holdsPhone = false))
  }

  update(dt: number): void {
    const p = this.p
    const h = this.hand
    p.pinchDown = false
    p.pinchUp = false
    p.holdsPhone = this.holdsPhone
    p.tracked = h.isTracked()
    if (!p.tracked) {
      p.lostFor += dt
      p.openAgo += dt
      this.rawFor = 0
      return
    }
    p.lostFor = 0
    p.point = h.thumbTip.position.add(h.indexTip.position).uniformScale(0.5)
    const raw = h.isPinching()
    if (raw === p.pinching) {
      this.rawFor = 0
    } else {
      this.rawFor += dt
      const need = raw ? Config.PINCH_SETTLE_S : Config.RELEASE_SETTLE_S
      if (this.rawFor >= need) {
        p.pinching = raw
        p.pinchDown = raw
        p.pinchUp = !raw
        this.rawFor = 0
      }
    }
    // Seen open (fingers apart) this frame: a pinch that follows soon is a fresh one.
    p.openAgo = raw ? p.openAgo + dt : 0
  }
}

export class HandInput {
  readonly pointers: Pointer[] = []
  private readonly hands: HandState[]
  private readonly mouse: Pointer | null
  private readonly isEditor = global.deviceInfoSystem.isEditor()

  constructor() {
    this.hands = [new HandState(IK.HandInputData.getHand("left"), "left"), new HandState(IK.HandInputData.getHand("right"), "right")]
    for (const h of this.hands) this.pointers.push(h.p)
    this.mouse = this.isEditor
      ? {id: "mouse", tracked: false, pinching: false, pinchDown: false, pinchUp: false, point: vec3.zero(),
         rayStart: null, rayDir: null, openAgo: 0, lostFor: 0, holdsPhone: false}
      : null
    if (this.mouse) this.pointers.push(this.mouse)
  }

  update(dt: number): void {
    for (const h of this.hands) h.update(dt)
    const m = this.mouse
    if (!m) return
    m.pinchDown = false
    m.pinchUp = false
    let interactor = null
    try {
      const list = IK.InteractionManager.getInteractorsByType(InteractorInputType.Mouse)
      interactor = list.length > 0 ? list[0] : null
    } catch (e) {
      interactor = null
    }
    const start = interactor ? interactor.startPoint : null
    const dir = interactor ? interactor.direction : null
    m.tracked = start !== null && dir !== null
    if (!m.tracked) return
    m.rayStart = start
    m.rayDir = dir.normalize()
    m.point = start.add(m.rayDir.uniformScale(MOUSE_DEPTH_CM))
    const down = interactor.isTriggering
    if (down !== m.pinching) {
      m.pinching = down
      m.pinchDown = down
      m.pinchUp = !down
    }
    m.openAgo = m.pinching ? m.openAgo + dt : 0
  }

  get(id: PointerId): Pointer | null {
    for (const p of this.pointers) if (p.id === id) return p
    return null
  }

  /** The hand the glasses say holds a phone, if any (never the mouse). */
  phoneHand(): HandState | null {
    for (const h of this.hands) if (h.p.holdsPhone && h.p.tracked) return h
    return null
  }

  handState(id: PointerId): HandState | null {
    for (const h of this.hands) if (h.p.id === id) return h
    return null
  }
}

/**
 * How near a pointer is to a point: for a hand, the plain distance; for the mouse, the
 * distance from its ray (there is no depth to a mouse, so pointing at it is enough).
 */
export function nearness(p: Pointer, to: vec3): number {
  if (p.rayStart && p.rayDir) {
    const v = to.sub(p.rayStart)
    const along = Math.max(0, v.dot(p.rayDir))
    return to.distance(p.rayStart.add(p.rayDir.uniformScale(along)))
  }
  return p.point.distance(to)
}

