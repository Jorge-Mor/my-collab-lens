/**
 * The orb: where the collapsed pixels gather, and how it moves. The pixels themselves
 * are SongScene's; this moves its orbCenter and orbScale.
 *   follow(point)       rides the pinching hand
 *   float()             stays where it is, bobbing (let go without a destination)
 *   sinkInto(phone)     shrinks into the wearer's phone (stow)
 *   flyTo(target)       arcs to the receiver's phone (AirDrop); can keep following it
 *   flyBack(point)      returns from a failed send
 * The bloom back into the scene is SongScene's collapse going to 0.
 */
import {Config} from "./Config"
import type {SongScene} from "./SongScene"

type Flight = {
  from: vec3
  to: () => vec3
  t: number
  dur: number
  scaleFrom: number
  scaleTo: number
  arcCm: number
  done?: () => void
}

export class PixelOrb {
  private followPoint: vec3 | null = null
  private flight: Flight | null = null
  private floatAt: vec3 | null = null
  /** After a flight ends: keep sitting on its (possibly moving) target until told otherwise. */
  private stickTo: (() => vec3) | null = null
  private clock = 0

  constructor(private readonly scene: SongScene) {}

  get center(): vec3 {
    return this.scene.orbCenter
  }

  get flying(): boolean {
    return this.flight !== null
  }

  /** Puts the orb at `p` at once, at `scale`. */
  place(p: vec3, scale: number): void {
    this.stickTo = null
    this.flight = null
    this.followPoint = null
    this.floatAt = null
    this.scene.orbCenter = p
    this.scene.orbScale = scale
  }

  follow(p: vec3): void {
    this.stickTo = null
    this.flight = null
    this.floatAt = null
    this.followPoint = p
  }

  float(): void {
    this.stickTo = null
    this.flight = null
    this.followPoint = null
    this.floatAt = this.scene.orbCenter
  }

  set scale(s: number) {
    this.scene.orbScale = s
  }

  get scale(): number {
    return this.scene.orbScale
  }

  sinkInto(phone: () => vec3, done?: () => void): void {
    this.fly(phone, 0.5, 0, 0, done)
  }

  flyTo(target: () => vec3, done?: () => void): void {
    this.fly(target, Config.FLY_S, 0.45, 12, done)
  }

  flyBack(to: vec3, done?: () => void): void {
    this.fly(() => to, Config.FLY_S, 1, 8, () => {
      this.float()
      if (done) done()
    })
  }

  private fly(to: () => vec3, dur: number, scaleTo: number, arcCm: number, done?: () => void): void {
    this.stickTo = null
    this.followPoint = null
    this.floatAt = null
    this.flight = {from: this.scene.orbCenter, to, t: 0, dur, scaleFrom: this.scene.orbScale, scaleTo, arcCm, done}
  }

  update(dt: number): void {
    this.clock += dt
    const f = this.flight
    if (f) {
      f.t += dt
      const k = Math.min(1, f.t / f.dur)
      const e = k * k * (3 - 2 * k)
      const target = f.to()
      const lift = Math.sin(Math.PI * e) * f.arcCm
      this.scene.orbCenter = vec3.lerp(f.from, target, e).add(new vec3(0, lift, 0))
      this.scene.orbScale = f.scaleFrom + (f.scaleTo - f.scaleFrom) * e
      if (k >= 1) {
        this.flight = null
        // Keep sitting on a moving target (the receiver's phone) until told otherwise:
        // `done` may start another motion, which then wins.
        this.stickTo = f.to
        const done = f.done
        if (done) done()
      }
      return
    }
    if (this.stickTo) {
      this.scene.orbCenter = this.stickTo()
      return
    }
    if (this.followPoint) {
      const k = 1 - Math.exp(-Config.ORB_FOLLOW_RATE * dt)
      this.scene.orbCenter = vec3.lerp(this.scene.orbCenter, this.followPoint, k)
      return
    }
    if (this.floatAt) {
      this.scene.orbCenter = this.floatAt.add(new vec3(0, Math.sin(this.clock * 2) * 0.8, 0))
    }
  }
}
