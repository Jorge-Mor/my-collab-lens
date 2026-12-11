/**
 * Where the wearer's own iPhone is. Phone in Hand Detection says when a hand holds a
 * phone but not where it is, so the phone is put at the holding hand's palm, moved up
 * toward the fingers. A soft glow marks it while it is known.
 *
 * In the Lens Studio Preview there are no tracked hands: a stand-in phone sits low on
 * the left, in reach of the mouse, and always counts as held.
 */
import {Config} from "./Config"
import type {HandInput, PointerId} from "./HandInput"
import {forwardOf} from "./GazeProvider"
import {Billboard} from "./Visuals"

export interface PhoneSpot {
  pos: vec3
  /** The hand holding it ("mouse" never holds one; the editor stand-in says "left"). */
  hand: PointerId
}

export class PhoneAnchor {
  private last: PhoneSpot | null = null
  private lastAt = -99
  private clock = 0
  private readonly glow: Billboard
  private readonly standIn: SceneObject | null = null
  private standInPos: vec3 | null = null
  /** 0 to 1: how strongly the glow invites (the controller raises it when a drop or pull is possible). */
  invite = 0

  constructor(
    private readonly input: HandInput,
    private readonly camera: Transform,
    glow: Billboard,
    standIn: SceneObject | null,
  ) {
    this.glow = glow
    if (global.deviceInfoSystem.isEditor() && standIn) {
      this.standIn = standIn
      this.placeStandIn()
      standIn.enabled = true
    }
  }

  /** The Preview phone rides with the view, low on the left (inside the SPECS display, about 12 deg left and 10 deg down). */
  private placeStandIn(): void {
    if (!this.standIn) return
    const cam = this.camera
    const eye = cam.getWorldPosition()
    const rot = cam.getWorldRotation()
    const right = rot.multiplyVec3(new vec3(1, 0, 0))
    const up = rot.multiplyVec3(new vec3(0, 1, 0))
    const pos = eye.add(forwardOf(cam).uniformScale(50)).add(right.uniformScale(-11)).add(up.uniformScale(-9))
    this.standInPos = pos
    const t = this.standIn.getTransform()
    t.setWorldPosition(pos)
    t.setWorldRotation(quat.lookAt(eye.sub(pos).normalize(), up))
  }

  /** The phone now, or null when no hand holds one. */
  get spot(): PhoneSpot | null {
    if (this.standInPos) return {pos: this.standInPos, hand: "left"}
    if (this.last && this.clock - this.lastAt <= Config.PHONE_GRACE_S) return this.last
    return null
  }

  update(dt: number): void {
    this.clock += dt
    this.placeStandIn()
    const holder = this.input.phoneHand()
    if (holder) {
      const h = holder.hand
      const palm = h.indexKnuckle.position.add(h.pinkyKnuckle.position).uniformScale(0.5)
      const up = h.middleKnuckle.position.sub(h.wrist.position).normalize()
      this.last = {pos: palm.add(up.uniformScale(Config.PHONE_OVER_PALM_CM)), hand: holder.p.id}
      this.lastAt = this.clock
    }
    const spot = this.spot
    if (!spot) {
      this.glow.hide()
      return
    }
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * 6)
    const size = 9 + 5 * this.invite * pulse
    const k = 0.35 + 0.65 * this.invite
    this.glow.show(spot.pos, size, new vec4(0.45 * k, 0.8 * k, 1.0 * k, 1), this.camera)
  }
}
