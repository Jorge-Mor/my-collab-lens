/**
 * The capture gesture: ONE thumb and index pinch. Nothing else: no hold, no pull, no
 * second gesture. The moment the fingers meet, the world is captured (the event).
 *
 * The pinch counts if the hand was open just before (so a hand that is already pinching,
 * or holding something, captures nothing) and is in front of the wearer, at least NEAR_CM
 * out: on the cover, or toward the world. Pinching is read with the Interaction Kit's own
 * pinch detector, the same one every pinch in the Lens uses, so it behaves alike on the
 * glasses and in the Preview.
 */
import {IK} from "InteractionKit.lspkg/IK"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"

export type CaptureEvent = {point: vec3; dir: vec3; hand: string}

/** The pinch must be at least this far from the eyes. cm. */
const NEAR_CM = 20
/** And in front, within this angle of where the wearer looks. */
const FRONT_DEG = 50
/** The hand must have been open this recently. */
const PRIMED_S = 1.5
/** The fingers must stay together this long, so a flicker of the tracking is not a pinch. */
const SETTLE_S = 0.06

export class CaptureProtocol {
  private readonly hands: TrackedHand[] = [IK.HandInputData.getHand("right"), IK.HandInputData.getHand("left")]
  private readonly lastOpenAt: number[] = [-Infinity, -Infinity]
  private readonly closedFor: number[] = [0, 0]
  private readonly used: boolean[] = [false, false]
  private clock = 0

  /** Reads the hands once a frame. `armed`: a pinch captures now. Returns the capture, once. */
  update(dt: number, eye: vec3, gaze: vec3, armed: boolean): CaptureEvent | null {
    this.clock += dt
    let event: CaptureEvent | null = null
    for (let i = 0; i < this.hands.length; i++) {
      const h = this.hands[i]
      const pinching = h.isTracked() && h.isPinching()
      if (!pinching) {
        if (h.isTracked()) this.lastOpenAt[i] = this.clock
        this.closedFor[i] = 0
        this.used[i] = false
        continue
      }
      this.closedFor[i] += dt
      if (this.used[i] || this.closedFor[i] < SETTLE_S || event !== null) continue
      // Each pinch is looked at once, as the fingers meet.
      this.used[i] = true
      if (!armed) continue
      const point = h.thumbTip.position.add(h.indexTip.position).uniformScale(0.5)
      const to = point.sub(eye)
      const angle = to.angleTo(gaze) * MathUtils.RadToDeg
      const primed = this.clock - this.closedFor[i] - this.lastOpenAt[i] <= PRIMED_S
      if (to.length < NEAR_CM || angle > FRONT_DEG || !primed) {
        print(
          `[CaptureProtocol] Pinch ignored: ${to.length.toFixed(0)} cm out, ${angle.toFixed(0)} deg` +
            (primed ? "" : ", hand was not open first"),
        )
        continue
      }
      print(`[CaptureProtocol] Pinch: ${h.handType} hand, ${to.length.toFixed(0)} cm out, ${angle.toFixed(0)} deg`)
      event = {point, dir: to.normalize(), hand: h.handType}
    }
    return event
  }
}
