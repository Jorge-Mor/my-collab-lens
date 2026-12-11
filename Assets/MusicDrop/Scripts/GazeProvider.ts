/**
 * "Where the wearer looks". SPECS has no developer eye-tracking API, so on device this is
 * the head-gaze ray (camera position + forward), optionally blended with the hand ray.
 * In the Lens Studio Preview the mouse ray stands in for the head, so you aim by pointing.
 */
import {Config} from "./Config"
import type {HandInput} from "./HandInput"

export interface GazeRay {
  origin: vec3
  dir: vec3
}

export interface GazeProvider {
  ray(): GazeRay
}

/** A camera faces its local -Z. */
export function forwardOf(t: Transform): vec3 {
  return t.getWorldRotation().multiplyVec3(new vec3(0, 0, -1))
}

export class HeadGazeProvider implements GazeProvider {
  constructor(
    private readonly camera: Transform,
    private readonly input: HandInput,
    private readonly handBlend: number = Config.HAND_RAY_BLEND,
  ) {}

  ray(): GazeRay {
    const origin = this.camera.getWorldPosition()
    let dir = forwardOf(this.camera)
    const mouse = this.input.get("mouse")
    if (mouse && mouse.tracked && mouse.rayDir) {
      return {origin, dir: mouse.rayDir}
    }
    if (this.handBlend > 0) {
      // The hand ray: from the shoulder-ish point between the eyes and the pinch, through the pinch.
      for (const id of ["right", "left"] as const) {
        const p = this.input.get(id)
        if (p && p.tracked && p.pinching) {
          const handDir = p.point.sub(origin).normalize()
          dir = vec3.lerp(dir, handDir, Math.min(1, this.handBlend)).normalize()
          break
        }
      }
    }
    return {origin, dir}
  }
}
