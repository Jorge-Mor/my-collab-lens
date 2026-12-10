/**
 * The guiding gesture: an open hand (not a pinch, not a fist, never grabbing) moved toward
 * the phone, as if directing what is in the air back into it. It is read from the hand's
 * joints: the palm, kept open, has come GUIDE_CM nearer the phone within GUIDE_S, and is
 * within REACH_CM of it. It fires once, then not again until `reset`.
 */
import {IK} from "InteractionKit.lspkg/IK"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"

const GUIDE_CM = 9
const GUIDE_S = 0.8
const REACH_CM = 75
/** Fingers count as open when their tips are this far from the wrist, in wrist-to-knuckle lengths. */
const OPEN_ABOVE = 1.45

type Sample = {t: number; d: number}

export class GuideGesture {
  private readonly hands: TrackedHand[] = [IK.HandInputData.getHand("right"), IK.HandInputData.getHand("left")]
  private readonly history: Sample[][] = [[], []]
  private clock = 0
  private fired = false

  reset(): void {
    this.fired = false
    this.history[0] = []
    this.history[1] = []
  }

  /** True once, the frame an open hand has guided toward `phone`. */
  update(dt: number, phone: vec3, armed: boolean): boolean {
    this.clock += dt
    if (!armed || this.fired) {
      this.history[0] = []
      this.history[1] = []
      return false
    }
    for (let i = 0; i < this.hands.length; i++) {
      const h = this.hands[i]
      const hist = this.history[i]
      if (!h.isTracked() || h.isPinching() || !open(h)) {
        hist.length = 0
        continue
      }
      const palm = h.indexKnuckle.position.add(h.pinkyKnuckle.position).add(h.wrist.position).uniformScale(1 / 3)
      const d = palm.distance(phone)
      hist.push({t: this.clock, d})
      while (hist.length > 0 && this.clock - hist[0].t > GUIDE_S) hist.shift()
      if (d > REACH_CM || hist.length < 3) continue
      const farthest = hist.reduce((m, s) => Math.max(m, s.d), 0)
      if (farthest - d >= GUIDE_CM) {
        this.fired = true
        print(`[GuideGesture] ${h.handType} hand guided ${(farthest - d).toFixed(0)} cm toward the phone, now ${d.toFixed(0)} cm from it`)
        return true
      }
    }
    return false
  }
}

function open(h: TrackedHand): boolean {
  const wrist = h.wrist.position
  const size = Math.max(1, h.middleKnuckle.position.distance(wrist))
  const m = h.middleTip.position.distance(wrist) / size
  const r = h.ringTip.position.distance(wrist) / size
  const p = h.pinkyTip.position.distance(wrist) / size
  return (m + r + p) / 3 > OPEN_ABOVE
}
