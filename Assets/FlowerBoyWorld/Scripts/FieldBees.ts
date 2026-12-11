/**
 * FieldBees: small bumblebees that lift off Fynn's sunflower field (FlowerBoySpatialReveal) as
 * the wearer walks through it.
 *
 * Once the reveal is complete, a sunflower head the wearer passes close to, while moving, may
 * send up a bee: it rises off the flower, wanders up and away from the wearer over the field,
 * and is gone after a few seconds. Only nearby flowers, one or two bees at a time; the rest of
 * the field stays calm.
 *
 * The bees are realistic bumblebees like the cover's (fuzzy black and gold, smoky blurred
 * wings), made with Higgsfield in three views: side, coming toward you, flying away
 * (Textures/BeeViews.png). Each frame a bee shows the view that matches the way it flies
 * relative to the wearer, mirrored for left or right, so it reads as 3D. Drawn with Fynn's own
 * layer material, fully revealed. Nothing in his script is changed; his flower heads are only read.
 */
import {FLOWER_SPRITES} from "../../FlowerBoySpatialReveal/Scripts/FlowerBoySpatialAtlas"

const LOG_TAG = "[FieldBees]"

const T_END = 6.6 // Fynn's reveal is complete (FlowerBoySpatialReveal.ts)
const DISTURB_CM = 30 // the wearer's head this near a flower (across the ground)
const MOVE_CM_S = 5 // and moving
const BEE_CHANCE = 0.3 // a disturbed flower sends up a bee this often
const BEE_GAP_S = 1.1 // at most one new bee this often
const FLOWER_REST_S = 4 // a flower that was disturbed is left alone this long
const BEES_MAX = 5

type Head = {pos: vec3; size: number; rest: number}
type Bee = {pos: vec3; vel: vec3; age: number; life: number; size: number; seed: number}

export class FieldBees {
  private heads: Head[] | null = null
  private root: SceneObject | null = null
  private bees: Bee[] = []
  private mb: MeshBuilder | null = null
  private obj: SceneObject | null = null
  private gap = 0
  private lastCam: vec3 | null = null
  private failed = false

  /** `reveal` is Fynn's FlowerBoySpatialReveal; `camera` the wearer's camera. */
  constructor(
    private reveal: ScriptComponent,
    private camera: SceneObject,
  ) {}

  update(dt: number): void {
    if (this.failed || !this.reveal || !this.camera) return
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
    this.fly(dt, inv.multiplyDirection(camT.right).normalize(), inv.multiplyDirection(camT.up).normalize(), cam)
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
    if (this.bees.length >= BEES_MAX || !this.make()) return
    const a = Math.random() * Math.PI * 2
    this.bees.push({
      pos: from.add(new vec3(0, 0.5, 0)),
      vel: new vec3(Math.cos(a) * 4, 9 + Math.random() * 5, Math.sin(a) * 4),
      age: 0,
      life: 4 + Math.random() * 2.5,
      size: 1.3 + Math.random() * 0.6,
      seed: Math.random() * 100,
    })
  }

  private make(): boolean {
    if (this.mb) return true
    const r = this.reveal as any
    if (!r.revealMat) return false
    try {
      const tex = requireAsset("../Textures/BeeViews.png") as Texture
      this.mb = quadMesh(BEES_MAX)
      this.obj = global.scene.createSceneObject("FieldBees")
      this.obj.setParent(this.root)
      const rmv = this.obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      rmv.mesh = this.mb.getMesh()
      // Fynn's layer material, fully revealed, with the bee drawn from three sides.
      const m = (r.revealMat as Material).clone()
      const pass: any = m.mainPass
      pass.baseTex = tex
      pass.noiseParams = new vec4(8, 8, 0.1, 0.1)
      pass.edgeParams = new vec4(0, 0.2, 0, 0)
      pass.tintColor = new vec4(1, 1, 1, 1)
      pass.modeParams = new vec4(0, 0, 1, 0)
      pass.revealParams = new vec4(1, 0.5, 0.5, 0)
      try {
        pass.samplers.baseTex.filtering = FilteringMode.Trilinear
      } catch (e) {}
      rmv.mainMaterial = m
      rmv.setRenderOrder(1001)
      return true
    } catch (e) {
      this.failed = true
      print(`${LOG_TAG} could not make the bees: ${e}`)
      return false
    }
  }

  private fly(dt: number, right: vec3, up: vec3, cam: vec3): void {
    if (!this.mb) return
    if (this.bees.length === 0 && !this.obj!.enabled) return
    const v: number[] = []
    const now = getTime()
    this.bees = this.bees.filter((b) => (b.age += dt) < b.life)
    for (const b of this.bees) {
      // up off the flower, then a wandering line over the field, away from the wearer
      const away = new vec3(b.pos.x - cam.x, 0, b.pos.z - cam.z)
      const leave = away.length > 0.01 ? away.normalize().uniformScale(6) : vec3.zero()
      const wander = new vec3(Math.sin(now * 2.1 + b.seed) * 14, Math.cos(now * 1.7 + b.seed) * 6 - b.vel.y * 0.6, Math.cos(now * 2.4 + b.seed * 2) * 14)
      b.vel = b.vel.add(wander.add(leave).uniformScale(dt))
      b.pos = b.pos.add(b.vel.uniformScale(dt))
      const fade = Math.min(1, b.age / 0.25) * Math.min(1, (b.life - b.age) / 0.8)
      // which side of it the wearer sees: coming toward them, going away, or across
      const dir = b.vel.normalize()
      const facing = dir.dot(cam.sub(b.pos).normalize())
      const view = facing > 0.55 ? 1 : facing < -0.55 ? 2 : 0
      const flip = dir.dot(right) < 0 // each view is drawn heading right
      const buzz = up.uniformScale(Math.sin(now * 40 + b.seed) * 0.08)
      const flutter = 1 + Math.sin(now * 55 + b.seed) * 0.03
      pushQuad(v, b.pos.add(buzz), right, up, b.size * fade * flutter, view, flip)
    }
    fillQuads(this.mb, v, BEES_MAX)
    this.obj!.enabled = this.bees.length > 0
  }

  private clear(): void {
    if (this.bees.length === 0) return
    this.bees = []
    if (this.obj) this.obj.enabled = false
  }
}

function spriteOf(uv: number[]): number[] | null {
  if (!uv) return null
  for (const sp of FLOWER_SPRITES) if (Math.abs(sp[0] - uv[0]) < 1e-4 && Math.abs(sp[1] - uv[1]) < 1e-4) return sp
  return null
}

/** `count` quads: position, texture0, texture1 (the corner, as Fynn's meshes carry). */
function quadMesh(count: number): MeshBuilder {
  const mb = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
    {name: "texture1", components: 2},
  ])
  mb.topology = MeshTopology.Triangles
  mb.indexType = MeshIndexType.UInt16
  const idx: number[] = []
  for (let i = 0; i < count; i++) {
    const a = i * 4
    idx.push(a, a + 1, a + 2, a, a + 2, a + 3)
  }
  fillQuads(mb, [], count)
  mb.appendIndices(idx)
  mb.updateMesh()
  return mb
}

/** One camera-facing quad showing third `cell` of the bee sheet (mirrored if `flip`). */
function pushQuad(v: number[], c: vec3, right: vec3, up: vec3, size: number, cell: number, flip: boolean): void {
  const r = right.uniformScale(size * 0.5)
  const u = up.uniformScale(size * 0.5)
  const corners = [c.sub(r).sub(u), c.add(r).sub(u), c.add(r).add(u), c.sub(r).add(u)]
  const tc = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  for (let i = 0; i < 4; i++) {
    const p = corners[i]
    const fu = flip ? 1 - tc[i][0] : tc[i][0]
    v.push(p.x, p.y, p.z, (cell + fu) / 3, tc[i][1], tc[i][0], tc[i][1])
  }
}

/** Replace the quads' vertices; unused quads collapse to nothing. */
function fillQuads(mb: MeshBuilder, v: number[], count: number): void {
  for (let i = v.length / 28; i < count; i++) for (let k = 0; k < 4; k++) v.push(0, 0, 0, 0, 0, 0, 0)
  if (mb.getVerticesCount() > 0) mb.eraseVertices(0, mb.getVerticesCount())
  mb.appendVerticesInterleaved(v)
  if (mb.getIndicesCount() > 0) mb.updateMesh()
}
