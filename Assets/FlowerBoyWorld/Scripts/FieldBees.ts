/**
 * FieldBees: small bumblebees that lift off Fynn's sunflower field (FlowerBoySpatialReveal) as
 * the wearer walks through it.
 *
 * Once the reveal is complete, a sunflower head the wearer passes close to, while moving, may
 * send up a bee: it rises off the flower, wanders up and away from the wearer over the field,
 * and is gone after a few seconds. Only nearby flowers, one or two bees at a time; the rest of
 * the field stays calm.
 *
 * The bees are the realistic 3D bumblebee of Tyler's world (RealBees.ts: Models/RealBee.glb,
 * its see-through wings beating), nose into its flight. The cover's own painted bees, flat
 * cut-outs in Fynn's field, are 3D bees too (PaintedBees), hovering where they are painted. And
 * the bees that fly out of the cover when it pops up (Jorge's CoverBees) wear the same bee.
 * Nothing in Fynn's script is changed; his flower heads are only read.
 */
import {FLOWER_SPRITES} from "../../FlowerBoySpatialReveal/Scripts/FlowerBoySpatialAtlas"
import {BeeKit, PaintedBees, dressCoverBees} from "./RealBees"

const LOG_TAG = "[FieldBees]"

const T_END = 6.6 // Fynn's reveal is complete (FlowerBoySpatialReveal.ts)
const DISTURB_CM = 30 // the wearer's head this near a flower (across the ground)
const MOVE_CM_S = 5 // and moving
const BEE_CHANCE = 0.3 // a disturbed flower sends up a bee this often
const BEE_GAP_S = 1.1 // at most one new bee this often
const FLOWER_REST_S = 4 // a flower that was disturbed is left alone this long
const BEES_MAX = 5

type Head = {pos: vec3; size: number; rest: number}
type Bee = {pos: vec3; vel: vec3; age: number; life: number; size: number; seed: number; obj: SceneObject}

export class FieldBees {
  private heads: Head[] | null = null
  private root: SceneObject | null = null
  private bees: Bee[] = []
  private gap = 0
  private lastCam: vec3 | null = null
  private failed = false

  private kit: BeeKit
  private painted: PaintedBees
  private coverTries = 600 // frames to look for Jorge's cover bees: he makes them at his start

  /** `reveal` is Fynn's FlowerBoySpatialReveal; `camera` the wearer's camera. */
  constructor(
    private reveal: ScriptComponent,
    private camera: SceneObject,
  ) {
    this.kit = new BeeKit()
    this.painted = new PaintedBees(reveal, this.kit)
  }

  update(dt: number): void {
    if (!this.reveal) return
    this.painted.update()
    if (this.coverTries > 0) this.coverTries = dressCoverBees(this.kit) > 0 ? 0 : this.coverTries - 1
    this.kit.flap()
    if (this.failed || !this.camera) return
    const r = this.reveal as any
    if (!this.heads && !this.findHeads(r)) return
    if (!this.root || !this.root.enabled) {
      this.clear()
      return
    }
    const inv = this.root.getTransform().getInvertedWorldTransform()
    const camT = this.camera.getTransform()
    const cam = inv.multiplyPoint(camT.getWorldPosition())
    const speed = this.lastCam && dt > 0 ? cam.sub(this.lastCam).length / dt : 0
    this.lastCam = cam
    const t = typeof r.t === "number" ? (r.t as number) : -1
    if (t > T_END) this.disturb(dt, cam, speed)
    this.fly(dt, cam)
  }

  /** Where Fynn's sunflower heads are, in his artwork's own space (his grass tufts are left out). */
  private findHeads(r: any): boolean {
    if (!r.root || !r.flowers || r.flowers[0].length + r.flowers[1].length === 0) return false
    this.root = r.root as SceneObject
    this.heads = []
    for (const list of r.flowers as any[][]) {
      for (const f of list) {
        const sp = spriteOf(f.uv)
        if (!sp || sp[8] !== 0 || !(f.h > 0)) continue
        const centre = (f.base as vec3).add((f.up as vec3).uniformScale((f.h * sp[6]) / sp[5]))
        this.heads.push({pos: centre, size: f.w, rest: 0})
      }
    }
    print(`${LOG_TAG} ${this.heads.length} flowers a bee can lift off`)
    return true
  }

  private disturb(dt: number, cam: vec3, speed: number): void {
    this.gap -= dt
    const moving = speed > MOVE_CM_S
    for (const h of this.heads!) {
      h.rest -= dt
      if (!moving || h.rest > 0 || this.gap > 0) continue
      const dx = h.pos.x - cam.x
      const dz = h.pos.z - cam.z
      if (dx * dx + dz * dz > DISTURB_CM * DISTURB_CM) continue
      h.rest = FLOWER_REST_S
      if (Math.random() < BEE_CHANCE) {
        this.gap = BEE_GAP_S
        this.lift(h.pos)
      }
    }
  }

  private lift(from: vec3): void {
    if (this.bees.length >= BEES_MAX || !this.root) return
    const obj = this.kit.make(this.root)
    if (!obj) {
      this.failed = true
      return
    }
    const a = Math.random() * Math.PI * 2
    const pos = from.add(new vec3(0, 0.5, 0))
    obj.getTransform().setLocalPosition(pos)
    this.bees.push({
      pos,
      vel: new vec3(Math.cos(a) * 4, 9 + Math.random() * 5, Math.sin(a) * 4),
      age: 0,
      life: 4 + Math.random() * 2.5,
      size: 1.3 + Math.random() * 0.6,
      seed: Math.random() * 100,
      obj,
    })
  }

  private fly(dt: number, cam: vec3): void {
    if (this.bees.length === 0) return
    const now = getTime()
    for (const b of this.bees) {
      b.age += dt
      if (b.age >= b.life) b.obj.destroy()
    }
    this.bees = this.bees.filter((b) => b.age < b.life)
    for (const b of this.bees) {
      // up off the flower, then a wandering line over the field, away from the wearer
      const away = new vec3(b.pos.x - cam.x, 0, b.pos.z - cam.z)
      const leave = away.length > 0.01 ? away.normalize().uniformScale(6) : vec3.zero()
      const wander = new vec3(Math.sin(now * 2.1 + b.seed) * 14, Math.cos(now * 1.7 + b.seed) * 6 - b.vel.y * 0.6, Math.cos(now * 2.4 + b.seed * 2) * 14)
      b.vel = b.vel.add(wander.add(leave).uniformScale(dt))
      b.pos = b.pos.add(b.vel.uniformScale(dt))
      const fade = Math.min(1, b.age / 0.25) * Math.min(1, (b.life - b.age) / 0.8)
      const t = b.obj.getTransform()
      t.setLocalPosition(b.pos.add(new vec3(0, Math.sin(now * 40 + b.seed) * 0.08, 0)))
      const level = new vec3(b.vel.x, b.vel.y * 0.3, b.vel.z)
      if (level.length > 0.001) t.setLocalRotation(quat.lookAt(level.normalize(), vec3.up()))
      t.setLocalScale(vec3.one().uniformScale(b.size * Math.max(0.001, fade)))
    }
  }

  private clear(): void {
    if (this.bees.length === 0) return
    for (const b of this.bees) if (!isNull(b.obj)) b.obj.destroy()
    this.bees = []
  }
}

function spriteOf(uv: number[]): number[] | null {
  if (!uv) return null
  for (const sp of FLOWER_SPRITES) if (Math.abs(sp[0] - uv[0]) < 1e-4 && Math.abs(sp[1] - uv[1]) < 1e-4) return sp
  return null
}
