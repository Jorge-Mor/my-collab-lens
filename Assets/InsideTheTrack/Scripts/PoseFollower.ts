/**
 * Turns a tracker's poses into the pose to draw, so that what is drawn stays on the
 * thing tracked instead of trailing after it.
 *
 * A tracker gives a pose now and then (a few tens of times a second), each already
 * a little old when it arrives. The picture is drawn more often than that. So
 * between two poses, and to make up for their age, the pose is carried on along
 * the way the thing was moving. Three things keep that honest:
 *
 * A One Euro filter takes the tremble out of each pose as it arrives. It smooths
 * hard when the thing is still and hardly at all when it moves, so it steadies
 * without making the picture trail. (Casiez, Roussel, Vogel 2012.)
 *
 * The lead is short and capped, it is none at all below a walking-pace tremble,
 * and it shrinks at once when the thing slows or turns back: a stop is not
 * overshot.
 *
 * What a new pose corrects is spread over a few frames, not jumped.
 *
 * Plain numbers only, no Lens Studio types, so that it also runs outside the Lens
 * (tools/tracking/bench.ts measures it). Places are in cm, times in seconds, turns
 * are quaternions as [x, y, z, w].
 */

export interface FollowSettings {
  /** raw: each pose as it arrives. existing: the old follow. adaptive: filtered, carried on between poses. predictive: also led ahead. */
  mode: string
  /** Hz. The filter's cutoff when the thing is still: lower is steadier. */
  jitterCutoff: number
  /** Hz per cm/s. How fast the cutoff opens as the thing moves: higher trails less. */
  speedGain: number
  /** Hz, and Hz per degree/s: the same two for how it is turned. */
  turnJitterCutoff: number
  turnSpeedGain: number
  /** ms. How far ahead the place is led, for the poses' age. */
  leadMs: number
  /** ms. The same for how it is turned. */
  turnLeadMs: number
  /** cm and degrees: the most the lead may ever move or turn it. */
  maxLeadCm: number
  maxLeadDeg: number
}

const OLD_FOLLOW_RATE = 18 // 1/s: the follow this replaces, kept for comparing
const SPEED_CUTOFF = 3 // Hz: the filter's own measure of how fast it turns
const MOTION_CUTOFF = 8 // Hz: the velocity the pose is carried on with
const BRAKE_CUTOFF = 8 // Hz: how that velocity is changing
const SPEED_AGE_S = 0.02 // how far that velocity trails, from its own smoothing (1 / (2 pi 8 Hz))
const STILL = 4 // cm/s: below this nothing is carried on; it is tremble
const MOVING = 12 // cm/s: from here on, in full
const TURN_STILL = 4 // degrees/s
const TURN_MOVING = 14
const LONGEST_CARRY_S = 0.12 // a pose older than this is not carried on any further
const CORRECT_RATE = 30 // 1/s: how fast what a new pose corrects is taken up
const TWO_PI = 6.283185307179586
const TO_DEG = 57.29577951308232

export class PoseFollower {
  // The latest pose as it arrived, and when.
  private readonly rawP = [0, 0, 0]
  private readonly rawQ = [0, 0, 0, 1]
  private arrived = -1
  // The same, filtered.
  private readonly p = [0, 0, 0]
  private readonly q = [0, 0, 0, 1]
  // How it moves: cm/s, and radians/s about each axis. And how its velocity is changing, cm/s2.
  private readonly v = [0, 0, 0]
  private readonly w = [0, 0, 0]
  private readonly change = [0, 0, 0]
  private smoothTurn = 0 // degrees/s, for the filter
  private turnTrust = 1 // 0 to 1: less as its turning slows or turns back
  private lagS = 0 // how far the filter trails, at the speed it is at
  private turnLagS = 0
  // The old follow's own state.
  private readonly oldP = [0, 0, 0]
  private readonly oldQ = [0, 0, 0, 1]
  private oldAt = -1
  // What a new pose corrected of the pose shown before it, still being taken up; and whether anything was shown yet.
  private readonly errP = [0, 0, 0]
  private shownAt = -1

  // What can be read off it, for tuning.
  /** ms between the last two poses, and its average. */
  intervalMs = 0
  averageIntervalMs = 0
  /** cm/s and degrees/s it is moving at. */
  speed = 0
  turnSpeed = 0
  /** Hz: the place filter's cutoff at the last pose. */
  cutoff = 0
  /** cm and degrees the shown pose is ahead of the filtered one. */
  leadCm = 0
  leadDeg = 0
  /** ms the latest pose has been held. */
  heldMs = 0

  /** Forgets everything: the next pose starts afresh. */
  reset(): void {
    this.arrived = -1
    this.oldAt = -1
    this.shownAt = -1
  }

  /** A pose from the tracker, arriving at time `t`. */
  measure(t: number, px: number, py: number, pz: number, qx: number, qy: number, qz: number, qw: number, settings: FollowSettings): void {
    if (this.arrived < 0) {
      set3(this.rawP, px, py, pz)
      set3(this.p, px, py, pz)
      set4(this.rawQ, qx, qy, qz, qw)
      set4(this.q, qx, qy, qz, qw)
      set3(this.v, 0, 0, 0)
      set3(this.w, 0, 0, 0)
      set3(this.errP, 0, 0, 0)
      this.smoothTurn = 0
      set3(this.change, 0, 0, 0)
      this.turnTrust = 1
      this.arrived = t
      this.intervalMs = 0
      this.averageIntervalMs = 0
      return
    }
    const dt = Math.min(0.25, Math.max(1 / 240, t - this.arrived))
    this.intervalMs = (t - this.arrived) * 1000
    this.averageIntervalMs = this.averageIntervalMs === 0 ? this.intervalMs : this.averageIntervalMs + 0.1 * (this.intervalMs - this.averageIntervalMs)

    // What is being shown for this moment, before the new pose changes it: the difference is what it corrects.
    const before = [0, 0, 0]
    const beforeQ = [0, 0, 0, 1]
    const had = this.shownAt >= 0 && this.carried(t, settings, before, beforeQ)
    const left = Math.exp(-CORRECT_RATE * (t - this.arrived))
    before[0] += this.errP[0] * left
    before[1] += this.errP[1] * left
    before[2] += this.errP[2] * left

    // The place. Its velocity is taken from the poses as they arrive, not from the filtered ones, which trail.
    const vx = (px - this.rawP[0]) / dt
    const vy = (py - this.rawP[1]) / dt
    const vz = (pz - this.rawP[2]) / dt
    const keep = [this.v[0], this.v[1], this.v[2]]
    const am = alpha(MOTION_CUTOFF, dt)
    set3(this.v, this.v[0] + am * (vx - this.v[0]), this.v[1] + am * (vy - this.v[1]), this.v[2] + am * (vz - this.v[2]))
    this.speed = Math.hypot(this.v[0], this.v[1], this.v[2])
    const ab = alpha(BRAKE_CUTOFF, dt)
    set3(
      this.change,
      this.change[0] + ab * ((this.v[0] - keep[0]) / dt - this.change[0]),
      this.change[1] + ab * ((this.v[1] - keep[1]) / dt - this.change[1]),
      this.change[2] + ab * ((this.v[2] - keep[2]) / dt - this.change[2]),
    )
    this.cutoff = settings.jitterCutoff + settings.speedGain * this.speed
    this.lagS = 1 / (TWO_PI * this.cutoff)
    const a = alpha(this.cutoff, dt)
    set3(this.p, this.p[0] + a * (px - this.p[0]), this.p[1] + a * (py - this.p[1]), this.p[2] + a * (pz - this.p[2]))
    set3(this.rawP, px, py, pz)

    // How it is turned, the same way: the turn since the last pose, as an axis times an angle.
    const turn = [0, 0, 0]
    turnBetween(this.rawQ, [qx, qy, qz, qw], turn)
    const wx = turn[0] / dt
    const wy = turn[1] / dt
    const wz = turn[2] / dt
    const turned = Math.hypot(this.w[0], this.w[1], this.w[2])
    const keepW = [this.w[0], this.w[1], this.w[2]]
    set3(this.w, this.w[0] + am * (wx - this.w[0]), this.w[1] + am * (wy - this.w[1]), this.w[2] + am * (wz - this.w[2]))
    const turning = Math.hypot(this.w[0], this.w[1], this.w[2])
    this.turnSpeed = turning * TO_DEG
    this.turnTrust = trustIn(keepW, turned, this.w, turning)
    this.smoothTurn += alpha(SPEED_CUTOFF, dt) * (Math.hypot(wx, wy, wz) * TO_DEG - this.smoothTurn)
    const turnCutoff = settings.turnJitterCutoff + settings.turnSpeedGain * this.smoothTurn
    this.turnLagS = 1 / (TWO_PI * turnCutoff)
    slerp(this.q, [qx, qy, qz, qw], alpha(turnCutoff, dt), this.q)
    set4(this.rawQ, qx, qy, qz, qw)

    this.arrived = t
    if (had) {
      const after = [0, 0, 0]
      this.carried(t, settings, after, beforeQ)
      set3(this.errP, before[0] - after[0], before[1] - after[1], before[2] - after[2])
    }
  }

  /** The pose to draw at time `t`, into `outP` and `outQ`. False before the first pose. */
  show(t: number, settings: FollowSettings, outP: number[], outQ: number[]): boolean {
    if (this.arrived < 0) {
      return false
    }
    this.heldMs = (t - this.arrived) * 1000
    const mode = settings.mode
    if (mode === "raw") {
      set3(outP, this.rawP[0], this.rawP[1], this.rawP[2])
      set4(outQ, this.rawQ[0], this.rawQ[1], this.rawQ[2], this.rawQ[3])
      this.leadCm = 0
      this.leadDeg = 0
    } else if (mode === "existing") {
      // The follow this replaces: toward the latest pose, a fixed share of the way each second.
      if (this.oldAt < 0) {
        set3(this.oldP, this.rawP[0], this.rawP[1], this.rawP[2])
        set4(this.oldQ, this.rawQ[0], this.rawQ[1], this.rawQ[2], this.rawQ[3])
      } else {
        const k = 1 - Math.exp(-OLD_FOLLOW_RATE * Math.max(0, t - this.oldAt))
        set3(this.oldP, this.oldP[0] + k * (this.rawP[0] - this.oldP[0]), this.oldP[1] + k * (this.rawP[1] - this.oldP[1]), this.oldP[2] + k * (this.rawP[2] - this.oldP[2]))
        slerp(this.oldQ, this.rawQ, k, this.oldQ)
      }
      this.oldAt = t
      set3(outP, this.oldP[0], this.oldP[1], this.oldP[2])
      set4(outQ, this.oldQ[0], this.oldQ[1], this.oldQ[2], this.oldQ[3])
      this.leadCm = 0
      this.leadDeg = 0
    } else {
      this.carried(t, settings, outP, outQ)
      // What the last pose corrected is taken up over a few frames, so that it is not seen as a jump.
      const left = Math.exp(-CORRECT_RATE * Math.max(0, t - this.arrived))
      outP[0] += this.errP[0] * left
      outP[1] += this.errP[1] * left
      outP[2] += this.errP[2] * left
    }
    this.shownAt = t
    return true
  }

  /**
   * The filtered pose carried on to time `t` along the way the thing moves: over the
   * time the pose has been held, and in predictive mode also over the filter's own
   * trail and the lead. Returns true always; the lead taken is left in leadCm and leadDeg.
   */
  private carried(t: number, settings: FollowSettings, outP: number[], outQ: number[]): boolean {
    const predictive = settings.mode === "predictive"
    const held = Math.min(LONGEST_CARRY_S, Math.max(0, t - this.arrived))

    // How far it goes along its way in the time to make up: the time the pose has been
    // held and the filter's own trail, and when led, the lead on top. The speed known is
    // a little older than the place it is added to (it is smoothed, and taken between
    // two poses), so it is first brought up to date with how it was changing. Braking
    // is taken to have gone on through the lead as well: better to stop short of where
    // the thing stops than to run past it. Its speeding up is reckoned in within bounds.
    const go = ramp(STILL, MOVING, this.speed)
    const lead = predictive ? settings.leadMs / 1000 : 0
    const over = held + this.lagS + lead
    const along = this.speed > 1e-6 ? (this.change[0] * this.v[0] + this.change[1] * this.v[1] + this.change[2] * this.v[2]) / this.speed : 0
    const speedAge = SPEED_AGE_S + this.averageIntervalMs / 2000 - this.lagS + (along < 0 ? lead : 0)
    const speedNow = Math.max(0, this.speed + along * speedAge)
    let far = 0
    if (along < 0) {
      const untilStill = Math.min(over, speedNow / -along)
      far = speedNow * untilStill + 0.5 * along * untilStill * untilStill
    } else {
      far = speedNow * over + Math.min(0.5 * along * over * over, 0.5 * speedNow * over)
    }
    // The most it may be led does not count the time a pose is held: or at speed the
    // cover would stand still between two poses and jump at each.
    far = Math.min(far * go, settings.maxLeadCm + speedNow * held)
    const k = this.speed > 1e-6 ? far / this.speed : 0
    set3(outP, this.p[0] + this.v[0] * k, this.p[1] + this.v[1] * k, this.p[2] + this.v[2] * k)
    this.leadCm = far

    const turnGo = ramp(TURN_STILL, TURN_MOVING, this.turnSpeed) * this.turnTrust
    const turnOver = held + (predictive ? this.turnLagS + settings.turnLeadMs / 1000 : 0)
    let ax = this.w[0] * turnOver * turnGo
    let ay = this.w[1] * turnOver * turnGo
    let az = this.w[2] * turnOver * turnGo
    const angle = Math.hypot(ax, ay, az)
    const most = settings.maxLeadDeg / TO_DEG
    if (angle > most) {
      const k = most / angle
      ax *= k
      ay *= k
      az *= k
    }
    this.leadDeg = Math.min(angle, most) * TO_DEG
    turnBy(this.q, ax, ay, az, outQ)
    return true
  }
}

/** The share of the way a first-order filter of `cutoff` Hz goes in `dt` seconds. */
function alpha(cutoff: number, dt: number): number {
  return 1 / (1 + 1 / (TWO_PI * cutoff * dt))
}

/** 0 below `from`, 1 above `to`, smoothly between. */
function ramp(from: number, to: number, x: number): number {
  const u = Math.max(0, Math.min(1, (x - from) / (to - from)))
  return u * u * (3 - 2 * u)
}

/**
 * How far a velocity can be trusted to go on: fully if the thing keeps its way or
 * speeds up, less by as much as it has slowed, not at all if it has turned back.
 */
function trustIn(was: number[], wasSpeed: number, now: number[], speed: number): number {
  if (wasSpeed < 1e-6 || speed < 1e-6) {
    return speed < 1e-6 ? 0 : 1
  }
  const same = (was[0] * now[0] + was[1] * now[1] + was[2] * now[2]) / (wasSpeed * speed)
  return Math.max(0, same) * Math.min(1, speed / wasSpeed)
}

function set3(out: number[], x: number, y: number, z: number): void {
  out[0] = x
  out[1] = y
  out[2] = z
}

function set4(out: number[], x: number, y: number, z: number, w: number): void {
  out[0] = x
  out[1] = y
  out[2] = z
  out[3] = w
}

/** The turn that takes `from` to `to`, as its axis times its angle in radians, the short way round. */
function turnBetween(from: number[], to: number[], out: number[]): void {
  // to * conjugate(from)
  let x = to[3] * -from[0] + to[0] * from[3] + to[1] * -from[2] - to[2] * -from[1]
  let y = to[3] * -from[1] - to[0] * -from[2] + to[1] * from[3] + to[2] * -from[0]
  let z = to[3] * -from[2] + to[0] * -from[1] - to[1] * -from[0] + to[2] * from[3]
  let w = to[3] * from[3] - to[0] * -from[0] - to[1] * -from[1] - to[2] * -from[2]
  if (w < 0) {
    x = -x
    y = -y
    z = -z
    w = -w
  }
  const s = Math.hypot(x, y, z)
  if (s < 1e-9) {
    set3(out, 0, 0, 0)
    return
  }
  const angle = 2 * Math.atan2(s, w)
  set3(out, (x / s) * angle, (y / s) * angle, (z / s) * angle)
}

/** `q` turned on by the turn whose axis times angle is (`ax`, `ay`, `az`), into `out`. */
function turnBy(q: number[], ax: number, ay: number, az: number, out: number[]): void {
  const angle = Math.hypot(ax, ay, az)
  if (angle < 1e-9) {
    set4(out, q[0], q[1], q[2], q[3])
    return
  }
  const s = Math.sin(angle / 2) / angle
  const x = ax * s
  const y = ay * s
  const z = az * s
  const w = Math.cos(angle / 2)
  // (x, y, z, w) * q
  set4(
    out,
    w * q[0] + x * q[3] + y * q[2] - z * q[1],
    w * q[1] - x * q[2] + y * q[3] + z * q[0],
    w * q[2] + x * q[1] - y * q[0] + z * q[3],
    w * q[3] - x * q[0] - y * q[1] - z * q[2],
  )
}

/** From `a` a share `k` of the way to `b`, the short way round, into `out` (which may be `a`). */
function slerp(a: number[], b: number[], k: number, out: number[]): void {
  let bx = b[0]
  let by = b[1]
  let bz = b[2]
  let bw = b[3]
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw
  if (cos < 0) {
    cos = -cos
    bx = -bx
    by = -by
    bz = -bz
    bw = -bw
  }
  let ka = 1 - k
  let kb = k
  if (cos < 0.9995) {
    const angle = Math.acos(cos)
    const sin = Math.sin(angle)
    ka = Math.sin((1 - k) * angle) / sin
    kb = Math.sin(k * angle) / sin
  }
  const x = ka * a[0] + kb * bx
  const y = ka * a[1] + kb * by
  const z = ka * a[2] + kb * bz
  const w = ka * a[3] + kb * bw
  const n = Math.hypot(x, y, z, w)
  set4(out, x / n, y / n, z / n, w / n)
}
