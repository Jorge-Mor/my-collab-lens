// Measures how closely each way of following keeps to a moving phone, off the glasses.
//
//   bun tools/tracking/bench.ts [tracker Hz] [pose age ms] [lead ms] [most lead cm]
//
// A phone is moved as a hand moves one: held still, swept slowly, swept fast,
// reached out a hand's length and stopped, turned to and fro. A tracker reports
// its pose a few tens of times a second, each report already some milliseconds old
// and a little noisy, the depth most. PoseFollower is fed those reports and asked
// for the pose 60 times a second, as the Lens does. Printed for each mode: how far
// the drawn cover is from the true phone while it moves, how much it trembles
// while it is still, and how far it runs past the end of the reach.
import {FollowSettings, PoseFollower} from "../../Assets/InsideTheTrack/Scripts/PoseFollower"

const TRACKER_HZ = Number(process.argv[2] ?? 30)
const POSE_AGE_S = Number(process.argv[3] ?? 60) / 1000
const LEAD_MS = Number(process.argv[4] ?? 30)
const DRAWN_HZ = 60
const NOISE_CM = 0.06
const NOISE_DEG = 0.35

let seed = 12345
function random(): number {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
/** Roughly bell-shaped, about one unit wide. */
function noise(): number {
  return random() + random() + random() + random() - 2
}

/** 0 outside `from`..`to`, 1 inside, easing in and out over 0.5 s: a movement starts and ends at rest. */
function during(t: number, from: number, to: number): number {
  const u = Math.max(0, Math.min(1, Math.min(t - from, to - t) / 0.5))
  return u * u * (3 - 2 * u)
}

/** A reach of `far` cm in `takes` seconds starting at `from`, as a hand does it: smoothly off, smoothly to a stop. */
function reach(t: number, from: number, takes: number, far: number): number {
  const u = Math.max(0, Math.min(1, (t - from) / takes))
  return far * (10 * u * u * u - 15 * u * u * u * u + 6 * u * u * u * u * u)
}

/** Where the phone truly is at time t: cm, and its turn about the upright axis in radians. */
function truth(t: number): {x: number; y: number; turn: number} {
  const slow = during(t, 3, 7) // about 26 cm/s at most
  const fast = during(t, 7.5, 11.5) // about 85 cm/s at most
  const turning = during(t, 14, 18) // about 120 degrees/s at most
  return {
    x: slow * 12 * Math.sin((t - 3) * 2.2) + fast * 15 * Math.sin((t - 7.5) * 5.5) + reach(t, 12, 0.35, 20), // the reach peaks at about 107 cm/s
    y: slow * 4 * Math.sin((t - 3) * 3.1) + fast * 5 * Math.sin((t - 7.5) * 4.2),
    turn: turning * 0.6 * Math.sin((t - 14) * 3.5),
  }
}

type Result = {slow: number; fast: number; fastWorst: number; still: number; reachOff: number; overshoot: number; turning: number}

function run(mode: string): Result {
  seed = 12345
  const settings: FollowSettings = {
    mode,
    jitterCutoff: 1.5,
    speedGain: 0.25,
    turnJitterCutoff: 1.5,
    turnSpeedGain: 0.04,
    leadMs: LEAD_MS,
    turnLeadMs: LEAD_MS,
    maxLeadCm: Number(process.argv[5] ?? 4),
    maxLeadDeg: 12,
  }
  const follower = new PoseFollower()
  const p = [0, 0, 0]
  const q = [0, 0, 0, 1]
  let nextReport = 0
  const sums = {slow: 0, fast: 0, reach: 0, turning: 0}
  const counts = {slow: 0, fast: 0, reach: 0, turning: 0}
  let fastWorst = 0
  let overshoot = 0
  const stillXs: number[] = []
  for (let frame = 0; frame < 19 * DRAWN_HZ; frame++) {
    const t = frame / DRAWN_HZ
    while (nextReport <= t) {
      // The report arriving now shows the phone as it was POSE_AGE_S ago.
      const then = truth(nextReport - POSE_AGE_S)
      const turn = then.turn + (noise() * NOISE_DEG) / 57.3
      follower.measure(nextReport, then.x + noise() * NOISE_CM, then.y + noise() * NOISE_CM, 40 + noise() * NOISE_CM * 3, 0, Math.sin(turn / 2), 0, Math.cos(turn / 2), settings)
      nextReport += 1 / TRACKER_HZ
    }
    if (!follower.show(t, settings, p, q)) continue
    const now = truth(t)
    const off = Math.hypot(p[0] - now.x, p[1] - now.y)
    if (t > 3 && t < 7) {
      sums.slow += off
      counts.slow++
    }
    if (t > 7.5 && t < 11.5) {
      sums.fast += off
      counts.fast++
      fastWorst = Math.max(fastWorst, off)
    }
    if (t > 12 && t < 12.35) {
      sums.reach += off
      counts.reach++
    }
    if (t >= 12.35 && t < 13) {
      overshoot = Math.max(overshoot, p[0] - now.x)
    }
    if (t > 1 && t < 3) {
      stillXs.push(p[0])
    }
    if (t > 14 && t < 18) {
      sums.turning += Math.abs(2 * Math.atan2(q[1], q[3]) - now.turn) * 57.3
      counts.turning++
    }
  }
  const mean = stillXs.reduce((a, b) => a + b, 0) / stillXs.length
  const still = Math.sqrt(stillXs.reduce((a, x) => a + (x - mean) * (x - mean), 0) / stillXs.length)
  return {
    slow: sums.slow / counts.slow,
    fast: sums.fast / counts.fast,
    fastWorst,
    still,
    reachOff: sums.reach / counts.reach,
    overshoot,
    turning: sums.turning / counts.turning,
  }
}

console.log(`tracker ${TRACKER_HZ} Hz, each pose ${POSE_AGE_S * 1000} ms old, lead ${LEAD_MS} ms, drawn at ${DRAWN_HZ} Hz`)
console.log("mode       | slow sweep cm | fast sweep cm (worst) | reach cm | past its end cm | still, tremble cm | turning deg")
for (const mode of ["raw", "existing", "adaptive", "predictive"]) {
  const r = run(mode)
  console.log(
    `${mode.padEnd(10)} | ${r.slow.toFixed(2).padStart(13)} | ${r.fast.toFixed(2).padStart(13)} (${r.fastWorst.toFixed(2)}) | ${r.reachOff.toFixed(2).padStart(8)} | ${r.overshoot.toFixed(2).padStart(15)} | ${r.still.toFixed(3).padStart(17)} | ${r.turning.toFixed(2).padStart(11)}`,
  )
}
