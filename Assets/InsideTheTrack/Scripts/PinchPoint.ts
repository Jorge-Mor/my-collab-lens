/**
 * Where an Interaction Kit interactor holds what it has pinched: the cover's pieces,
 * or a bee.
 */
import {Interactor, InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {IK} from "InteractionKit.lspkg/IK"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"

/** The tracked hand behind a hand interactor; null for the mouse and other inputs. */
export function handFor(interactor: Interactor): TrackedHand | null {
  if (interactor.inputType === InteractorInputType.LeftHand) {
    return IK.HandInputData.getHand("left")
  }
  if (interactor.inputType === InteractorInputType.RightHand) {
    return IK.HandInputData.getHand("right")
  }
  return null
}

/** Where a hand pinches: between the tips of its thumb and index finger. */
export function tipsOf(hand: TrackedHand): vec3 {
  return hand.thumbTip.position.add(hand.indexTip.position).uniformScale(0.5)
}

/**
 * The point an interactor holds at: between thumb and index for a hand; for the mouse
 * and other inputs, `distance` out along its ray. Null while the hand is not tracked
 * or the ray is not known: hold still for that frame.
 */
export function pinchPoint(interactor: Interactor, distance: number): vec3 | null {
  const hand = handFor(interactor)
  if (hand) {
    return hand.isTracked() ? tipsOf(hand) : null
  }
  const start = interactor.startPoint
  const dir = interactor.direction
  if (start === null || dir === null) {
    return null
  }
  return start.add(dir.normalize().uniformScale(distance))
}
