/**
 * Two hand gestures with no Interactable behind them, read from the hand's joints.
 *
 * Take in   make a fist at arm's length and draw it to the eyes.
 * Let out   make a fist in front of the eyes, push it out to arm's length, open the hand.
 *
 * Both are made with a fist: the middle, ring and little fingers curled into the
 * palm. The cover card's pull is a pinch (thumb and index) on an Interactable, which
 * leaves those three fingers loose, so the two cannot be mistaken for each other.
 *
 * Distances are from the eye (the camera) to the palm centre. Exactly:
 *
 * Take in   starts when a hand settles into a fist (held POSE_HOLD_S) at FAR_CM or
 *           more, within FRONT_DEG of the line of sight, having been open within
 *           PRIMED_S. Done when the fist, still closed and tracked, is NEAR_CM or
 *           less. Dropped when the hand opens first (Opened), is lost for LOST_S
 *           (Lost), or is not done within DRAW_S (Slow).
 * Let out   starts the same way at NEAR_CM or less. It is out once the fist reaches
 *           FAR_CM, and back in if it comes nearer than FAR_CM - OUT_SLACK_CM. Done
 *           when the hand opens while out; dropped when it opens while in (Opened),
 *           is lost for LOST_S (Lost), or has not been out within DRAW_S (Slow).
 *           Once out it may be held as long as the wearer likes.
 *
 * The fist is read from the joints, not from the GestureModule's grab events: those
 * fire only on the glasses, while the joints move the same way for a real hand and
 * for LEAF's simulated one, so the Preview and the tests see the gesture the glasses see.
 *
 * A gesture starts only on a hand that closes, not on one that is already closed. A
 * lost hand never completes anything: completion is only checked on frames where the
 * hand is tracked.
 */
import {IK} from "InteractionKit.lspkg/IK"
import type {HandType} from "InteractionKit.lspkg/Providers/HandInputData/HandType"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"

export enum Reach {
  TakeIn = "TakeIn",
  LetOut = "LetOut",
}

export enum ReachEnd {
  /** Take in: the fist reached the eyes. Let out: the hand opened at arm's length. */
  Done = "Done",
  /** The hand opened too soon. */
  Opened = "Opened",
  /** The hand was lost for longer than LOST_S. */
  Lost = "Lost",
  /** The fist did not get there within DRAW_S. */
  Slow = "Slow",
}

/**
 * A finger counts as curled when its tip is closer to the wrist than this, as a part
 * of the wrist-to-middle-knuckle length. Straight fingers measure about 1.9; a fist
 * about 0.9; the loose fingers of a pinch about 1.7.
 */
const CLOSED_BELOW = 1.3
/** The hand counts as open when its three fingers measure this much on average. */
const OPEN_ABOVE = 1.55
/** A pose must hold this long to count, so a flicker of the tracking is not a fist. */
const POSE_HOLD_S = 0.1
/** A fist starts a gesture only if the hand was open this recently. */
const PRIMED_S = 1.0

/** Arm's length: a take-in starts this far out, a let-out lets go this far out. cm, eye to palm. */
const FAR_CM = 35
/** In front of the eyes: a let-out starts this close, a take-in ends this close. cm, eye to palm. */
const NEAR_CM = 25
/** A let-out fist that was out counts as back in once this much nearer than FAR_CM, so the hint does not flicker. */
const OUT_SLACK_CM = 3
/** The palm must be within this angle of where the wearer looks: in front, not at the side. */
const FRONT_DEG = 40
/** Time from the fist to reaching the eyes (take in) or arm's length (let out). */
const DRAW_S = 2.5
/** A hand lost for longer than this cancels the gesture. */
const LOST_S = 0.4

enum Pose {
  Unknown,
  Open,
  Closed,
}

/** The middle, ring and little fingers of a tracked hand, each measured as CLOSED_BELOW says. */
function threeFingers(h: TrackedHand): [number, number, number] {
  const wrist = h.wrist.position
  const size = Math.max(1, h.middleKnuckle.position.distance(wrist))
  return [
    h.middleTip.position.distance(wrist) / size,
    h.ringTip.position.distance(wrist) / size,
    h.pinkyTip.position.distance(wrist) / size,
  ]
}

/** Whether a tracked hand is a fist right now. A pinch, its three fingers loose, is not. */
export function isFist(hand: TrackedHand): boolean {
  return Math.max(...threeFingers(hand)) < CLOSED_BELOW
}

/** One hand, as this frame shows it. */
class HandState {
  readonly hand: TrackedHand
  tracked = false
  pose = Pose.Unknown
  palm = vec3.zero()
  /** Eye to palm, cm. */
  reach = 0
  /** Angle between the line of sight and the eye-to-palm line, degrees. */
  angle = 180
  /** The three fingers' measures, for the log. */
  curl = ""
  lastOpenAt = -Infinity
  private heldPose = Pose.Unknown
  private heldFor = 0

  constructor(type: HandType) {
    this.hand = IK.HandInputData.getHand(type)
  }

  /** Reads the hand. Returns the pose it has just settled into, if it changed this frame. */
  read(dt: number, clock: number, eye: vec3, gaze: vec3): Pose | null {
    this.tracked = this.hand.isTracked()
    if (!this.tracked) {
      this.heldFor = 0
      return null
    }
    const h = this.hand
    const [m, r, p] = threeFingers(h)
    this.curl = `${m.toFixed(2)}/${r.toFixed(2)}/${p.toFixed(2)}`
    const raw =
      Math.max(m, r, p) < CLOSED_BELOW ? Pose.Closed : (m + r + p) / 3 > OPEN_ABOVE ? Pose.Open : Pose.Unknown

    // The palm centre as IK computes it, from joints already read this frame.
    this.palm = h.indexKnuckle.position.add(h.pinkyKnuckle.position).add(h.middleToWrist.position).uniformScale(1 / 3)
    const toPalm = this.palm.sub(eye)
    this.reach = toPalm.length
    this.angle = toPalm.angleTo(gaze) * MathUtils.RadToDeg

    if (raw === Pose.Open) {
      this.lastOpenAt = clock
    }
    if (raw === Pose.Unknown || raw === this.pose) {
      this.heldFor = 0
      return null
    }
    this.heldFor = raw === this.heldPose ? this.heldFor + dt : dt
    this.heldPose = raw
    if (this.heldFor < POSE_HOLD_S) {
      return null
    }
    this.pose = raw
    this.heldFor = 0
    return raw
  }
}

/** What happened this frame. */
export type ReachEvent =
  | {type: "start"; kind: Reach; palm: vec3}
  /** Let out: the fist went past arm's length (`out`), or came back in. */
  | {type: "out"; out: boolean}
  | {type: "end"; kind: Reach; end: ReachEnd; palm: vec3}

export class HandReach {
  private readonly hands = [new HandState("right"), new HandState("left")]
  private active: HandState | null = null
  private kind = Reach.TakeIn
  private time = 0
  private lostTime = 0
  private isOut = false
  private wasOut = false
  private clock = 0

  /** The palm of the hand making the gesture, where it was last tracked. */
  get palm(): vec3 {
    return this.active ? this.active.palm : vec3.zero()
  }

  /**
   * Reads both hands once a frame. `claim` is asked when a fist could start a
   * gesture: true if the Lens can take it on now, false to ignore this fist. A
   * gesture the Lens takes on, then cannot go on with, is dropped with `reset`.
   */
  update(
    dt: number,
    eye: vec3,
    gaze: vec3,
    claim: (kind: Reach) => boolean,
  ): ReachEvent | null {
    this.clock += dt
    let event: ReachEvent | null = null
    for (const state of this.hands) {
      const settled = state.read(dt, this.clock, eye, gaze)
      if (this.active === null && settled === Pose.Closed) {
        event = this.tryStart(state, claim) ?? event
      }
    }
    if (this.active === null || (event !== null && event.type === "start")) {
      return event
    }
    return this.follow(this.active, dt)
  }

  /** Drops the gesture in hand without an event: the Lens moved on. */
  reset(): void {
    this.active = null
  }

  private tryStart(state: HandState, claim: (kind: Reach) => boolean): ReachEvent | null {
    const primed = this.clock - state.lastOpenAt <= PRIMED_S
    const facing = state.angle <= FRONT_DEG
    let kind: Reach | null = null
    if (state.reach >= FAR_CM) {
      kind = Reach.TakeIn
    } else if (state.reach <= NEAR_CM) {
      kind = Reach.LetOut
    }
    const what = `${state.hand.handType} fist at ${state.reach.toFixed(0)} cm, ${state.angle.toFixed(0)} deg, curl ${state.curl}`
    if (kind === null || !primed || !facing) {
      print(`[HandReach] Ignored ${what}${primed ? "" : ", not opened first"}${facing ? "" : ", not in front"}`)
      return null
    }
    if (!claim(kind)) {
      return null
    }
    this.active = state
    this.kind = kind
    this.time = 0
    this.lostTime = 0
    this.isOut = false
    this.wasOut = false
    print(`[HandReach] ${kind} began: ${what}`)
    return {type: "start", kind, palm: state.palm}
  }

  private follow(state: HandState, dt: number): ReachEvent | null {
    this.time += dt
    this.lostTime = state.tracked ? 0 : this.lostTime + dt
    if (this.lostTime > LOST_S) {
      return this.end(state, ReachEnd.Lost)
    }
    if (!state.tracked) {
      return null // hold still; never complete on missing data
    }
    if (this.kind === Reach.TakeIn) {
      if (state.pose === Pose.Open) {
        return this.end(state, ReachEnd.Opened)
      }
      if (state.reach <= NEAR_CM) {
        return this.end(state, ReachEnd.Done)
      }
      return this.time > DRAW_S ? this.end(state, ReachEnd.Slow) : null
    }
    // Let out: where the hand opens decides, as on the card. Out means it reached
    // FAR_CM and has not come back nearer than FAR_CM - OUT_SLACK_CM since.
    if (state.pose === Pose.Open) {
      return this.end(state, this.isOut ? ReachEnd.Done : ReachEnd.Opened)
    }
    const out = state.reach >= (this.isOut ? FAR_CM - OUT_SLACK_CM : FAR_CM)
    if (out !== this.isOut) {
      this.isOut = out
      this.wasOut = this.wasOut || out
      return {type: "out", out}
    }
    // Once out, the picture may be held as long as the wearer likes, as on the card.
    return !this.wasOut && this.time > DRAW_S ? this.end(state, ReachEnd.Slow) : null
  }

  private end(state: HandState, end: ReachEnd): ReachEvent {
    this.active = null
    print(
      `[HandReach] ${this.kind} ended: ${end}, palm ${state.reach.toFixed(0)} cm out after ${this.time.toFixed(2)} s, curl ${state.curl}`,
    )
    return {type: "end", kind: this.kind, end, palm: state.palm}
  }
}
