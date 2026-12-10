/**
 * A hand closed on thin air: a pinch or a fist that is not aimed at anything the
 * wearer can press. It is how a bee is caught and carried.
 *
 * A hold starts when a tracked hand closes, not on a hand that is already closed. It
 * holds between thumb and index for a pinch, and at the middle of the palm for a fist.
 * It ends when the hand has been open for OPEN_S, or lost from view for LOST_S; until
 * then a lost hand holds where it was last seen.
 *
 * A pinch aimed at the cover or at a playback button is that control's pinch, not a
 * hold: Interaction Kit names what each hand is aimed at. It can name it a moment
 * after the hand has closed, so for CONTROL_S a hold still gives way to a control.
 */
import {InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {IK} from "InteractionKit.lspkg/IK"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"
import {Pose, readFingers} from "./HandReach"

/** An open hand ends the hold after this long, so a flicker of the tracking does not. */
const OPEN_S = 0.12
/** A hand lost from view for longer than this ends the hold. */
const LOST_S = 0.5
/** For this long after it starts, a hold ends if the hand turns out to be aimed at a control. */
const CONTROL_S = 0.8

/** One hand, and whether it was closed when last seen. */
class Hand {
  readonly hand: TrackedHand
  readonly input: InteractorInputType
  /** A fist, kept through the in-between measures while the fingers curl or open. */
  fist = false
  closed = false

  constructor(type: "left" | "right") {
    this.hand = IK.HandInputData.getHand(type)
    this.input = type === "left" ? InteractorInputType.LeftHand : InteractorInputType.RightHand
  }

  /** Reads a tracked hand. Returns whether it closed this frame. */
  read(): boolean {
    const pose = readFingers(this.hand).pose
    this.fist = pose === Pose.Closed || (pose === Pose.Unknown && this.fist)
    const was = this.closed
    this.closed = this.fist || this.hand.isPinching()
    return this.closed && !was
  }

  /** Whether the hand is aimed at something the wearer can press. */
  aimsAtControl(): boolean {
    return IK.InteractionManager.getInteractorsByType(this.input).some((interactor) => interactor.currentInteractable !== null)
  }

  /** Where the closed hand holds: between thumb and index for a pinch, at the palm for a fist. */
  point(): vec3 {
    const h = this.hand
    if (h.isPinching()) {
      return h.thumbTip.position.add(h.indexTip.position).uniformScale(0.5)
    }
    return h.indexKnuckle.position.add(h.pinkyKnuckle.position).add(h.middleToWrist.position).uniformScale(1 / 3)
  }
}

export class HandHold {
  private readonly hands = [new Hand("right"), new Hand("left")]
  private holder: Hand | null = null
  private at = vec3.zero()
  private openTime = 0
  private lostTime = 0
  private heldFor = 0

  /**
   * Reads both hands once a frame. Returns where the closed hand holds, or null when
   * no hand holds. While `allowed` is false no hold starts and the one in hand ends.
   */
  update(dt: number, allowed: boolean): vec3 | null {
    let closing: Hand | null = null
    for (const hand of this.hands) {
      if (hand.hand.isTracked() && hand.read() && closing === null) {
        closing = hand
      }
    }
    if (!allowed) {
      this.holder = null
      return null
    }
    if (this.holder === null) {
      if (closing === null || closing.aimsAtControl()) {
        return null
      }
      this.holder = closing
      this.openTime = 0
      this.lostTime = 0
      this.heldFor = 0
    }

    const holder = this.holder
    if (!holder.hand.isTracked()) {
      this.lostTime += dt
      if (this.lostTime > LOST_S) {
        this.holder = null
        return null
      }
      return this.at // hold still; never let go on missing data alone
    }
    this.lostTime = 0
    this.heldFor += dt
    if (this.heldFor < CONTROL_S && holder.aimsAtControl()) {
      this.holder = null
      return null
    }
    if (!holder.closed) {
      this.openTime += dt
      if (this.openTime > OPEN_S) {
        this.holder = null
        return null
      }
      return this.at
    }
    this.openTime = 0
    this.at = holder.point()
    return this.at
  }
}
