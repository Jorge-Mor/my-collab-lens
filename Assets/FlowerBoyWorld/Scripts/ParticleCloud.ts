/**
 * The cover (the "video") as information in the air: thousands of tiny, soft, electric blue
 * points of light, a contained volume with irregular spacing and some points brighter than
 * others. It is the same medium whichever way it is going:
 *
 *  - out of the phone: the points rise off the screen's picture and gather into the cloud;
 *  - into the world: the cloud carries out to where the world stands and is spent there;
 *  - out of the world: the points rise where the world was and gather into the cloud;
 *  - back into the phone: the cloud narrows into a stream into the middle of the screen, and
 *    each point is gone exactly at the screen's plane, never short of it, never round it.
 *
 * One mesh of camera-facing quads in world space, rewritten each frame while it shows, so
 * its object stays at the world origin. Its material is additive: light, not paint.
 */

/** A point in the cloud is this big at a `sizeScale` of 1, in cm (radius). */
const DOT_MIN = 0.09
const DOT_MAX = 0.2
/** How fast a point follows its place in the cloud, 1/s: spread, so the cloud moves as a body, not a block. */
const FOLLOW_MIN = 3.5
const FOLLOW_MAX = 9
/** Into the phone: from the first point leaving to the last, s. Nearest go first. */
const STREAM_SPREAD_S = 1.1
/** And each point's flight, s, at the cloud's far side; nearer ones are quicker. */
const STREAM_FLIGHT_S = 0.75

export enum CloudGoal {
  /** Held as a contained cloud round `centre`. */
  Cloud,
  /** Into the screen at `target`, facing `normal`. */
  Stream,
}

export class ParticleCloud {
  readonly object: SceneObject
  readonly count: number
  /** Points that have gone into the screen since the stream began. */
  entered = 0

  centre = vec3.zero()
  radius = 4.5
  sizeScale = 1
  goal = CloudGoal.Cloud

  private readonly builder: MeshBuilder
  private readonly verts: number[]
  private readonly material: Material
  private readonly pos: Float32Array
  private readonly home: Float32Array // in a unit ball, denser to the middle
  private readonly size: Float32Array
  private readonly rate: Float32Array
  private readonly cell: Uint8Array // which dot of the atlas: how bright
  private readonly alive: Uint8Array
  private readonly from: Float32Array // where each starts its flight in
  private readonly delay: Float32Array
  private readonly flight: Float32Array
  private time = 0
  private streamTime = 0
  private target = vec3.zero()
  private normal = vec3.forward()
  private bend = vec3.zero()

  constructor(parent: SceneObject, material: Material, count: number) {
    this.count = count
    this.material = material
    this.object = global.scene.createSceneObject("BlueParticles")
    this.object.setParent(parent)
    const n = count
    this.pos = new Float32Array(n * 3)
    this.home = new Float32Array(n * 3)
    this.size = new Float32Array(n)
    this.rate = new Float32Array(n)
    this.cell = new Uint8Array(n)
    this.alive = new Uint8Array(n)
    this.from = new Float32Array(n * 3)
    this.delay = new Float32Array(n)
    this.flight = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      // A direction, and a distance out that favours the middle: dense, with a soft edge.
      let x = 0
      let y = 0
      let z = 0
      let d = 2
      while (d > 1 || d < 1e-4) {
        x = Math.random() * 2 - 1
        y = Math.random() * 2 - 1
        z = Math.random() * 2 - 1
        d = x * x + y * y + z * z
      }
      const len = Math.sqrt(d)
      const r = Math.pow(Math.random(), 0.75)
      this.home[i * 3] = (x / len) * r
      this.home[i * 3 + 1] = (y / len) * r * 0.85
      this.home[i * 3 + 2] = (z / len) * r
      // Most points are faint and small; a few are bright.
      const b = Math.random()
      this.cell[i] = b < 0.12 ? 0 : b < 0.35 ? 1 : b < 0.7 ? 2 : 3
      this.size[i] = DOT_MIN + (DOT_MAX - DOT_MIN) * Math.pow(Math.random(), 2)
      this.rate[i] = FOLLOW_MIN + (FOLLOW_MAX - FOLLOW_MIN) * Math.random()
    }

    const b = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
    ])
    b.topology = MeshTopology.Triangles
    b.indexType = MeshIndexType.UInt16
    this.verts = new Array(n * 20).fill(0)
    const idx: number[] = []
    for (let i = 0; i < n; i++) {
      const a = i * 4
      idx.push(a, a + 1, a + 2, a, a + 2, a + 3)
    }
    b.appendVerticesInterleaved(this.verts)
    b.appendIndices(idx)
    b.updateMesh()
    this.builder = b
    const visual = this.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    visual.mesh = b.getMesh()
    visual.mainMaterial = material
    this.object.enabled = false
  }

  get visible(): boolean {
    return this.object.enabled
  }

  set visible(on: boolean) {
    this.object.enabled = on
  }

  /** How many points are still in the air. */
  get left(): number {
    return this.count - this.entered
  }

  /** All points start on a picture (a screen's), spread over it as its pixels were. */
  riseFromPicture(centre: vec3, right: vec3, up: vec3, width: number): void {
    const side = Math.ceil(Math.sqrt(this.count))
    for (let i = 0; i < this.count; i++) {
      const gx = ((i % side) + Math.random()) / side - 0.5
      const gy = (Math.floor(i / side) + Math.random()) / side - 0.5
      const p = centre.add(right.uniformScale(gx * width)).add(up.uniformScale(gy * width))
      this.place(i, p)
    }
    this.goal = CloudGoal.Cloud
    this.entered = 0
    this.visible = true
  }

  /** All points start where `at` says: spread through a volume (where a world was). */
  riseFrom(at: () => vec3): void {
    for (let i = 0; i < this.count; i++) this.place(i, at())
    this.goal = CloudGoal.Cloud
    this.entered = 0
    this.visible = true
  }

  /**
   * Into the screen whose middle is `target` and which faces `normal` (toward the wearer).
   * The cloud's nearest points go first; the rest follow, the cloud narrowing to a stream.
   */
  streamInto(target: vec3, normal: vec3): void {
    this.goal = CloudGoal.Stream
    this.target = target
    this.normal = normal
    this.streamTime = 0
    this.entered = 0
    // Every flight bends through one point just in front of the screen, so all come at it
    // head on, from the wearer's side, through its middle.
    const ahead = Math.max(6, this.centre.distance(target) * 0.45)
    this.bend = target.add(normal.uniformScale(ahead))
    const order: {i: number; d: number}[] = []
    let far = 1
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) {
        this.entered++
        continue
      }
      const d = this.at(i).distance(target)
      far = Math.max(far, d)
      order.push({i, d})
    }
    order.sort((a, z) => a.d - z.d)
    order.forEach(({i, d}, rank) => {
      this.delay[i] = (rank / Math.max(1, order.length)) * STREAM_SPREAD_S
      this.flight[i] = STREAM_FLIGHT_S * (0.45 + 0.55 * (d / far))
    })
  }

  update(dt: number, camRight: vec3, camUp: vec3): void {
    if (!this.visible) return
    this.time += dt
    this.streamTime += dt
    const n = this.count
    const v = this.verts
    const c = this.centre
    const swirl = this.time * 0.35
    const cs = Math.cos(swirl)
    const sn = Math.sin(swirl)
    for (let i = 0; i < n; i++) {
      const k = i * 3
      if (!this.alive[i]) {
        this.hide(i)
        continue
      }
      let px = this.pos[k]
      let py = this.pos[k + 1]
      let pz = this.pos[k + 2]
      const gone = this.goal === CloudGoal.Stream ? this.streamTime - this.delay[i] : -1
      if (gone < 0) {
        // In the cloud: its place turns slowly about the vertical, the cloud holding together.
        // Waiting to go in, the cloud draws in toward the stream.
        const narrow = this.goal === CloudGoal.Stream ? 1 - 0.55 * Math.min(1, this.streamTime / STREAM_SPREAD_S) : 1
        const hx = this.home[k] * cs - this.home[k + 2] * sn
        const hz = this.home[k] * sn + this.home[k + 2] * cs
        const r = this.radius * narrow
        const tx = c.x + hx * r
        const ty = c.y + this.home[k + 1] * r
        const tz = c.z + hz * r
        const f = 1 - Math.exp(-this.rate[i] * dt)
        px += (tx - px) * f
        py += (ty - py) * f
        pz += (tz - pz) * f
        this.from[k] = px
        this.from[k + 1] = py
        this.from[k + 2] = pz
      } else {
        // Flying in, speeding up all the way, through the bend, to the screen's middle.
        const s0 = Math.min(1, gone / this.flight[i])
        const s = s0 * s0
        const u = 1 - s
        const b = this.bend
        const t = this.target
        px = u * u * this.from[k] + 2 * u * s * b.x + s * s * t.x
        py = u * u * this.from[k + 1] + 2 * u * s * b.y + s * s * t.y
        pz = u * u * this.from[k + 2] + 2 * u * s * b.z + s * s * t.z
        // Gone exactly at the glass: at the end of its flight, or once it is through the plane.
        const through =
          (px - t.x) * this.normal.x + (py - t.y) * this.normal.y + (pz - t.z) * this.normal.z <= 0 && s0 > 0.5
        if (s0 >= 1 || through) {
          this.alive[i] = 0
          this.entered++
          this.hide(i)
          continue
        }
      }
      this.pos[k] = px
      this.pos[k + 1] = py
      this.pos[k + 2] = pz
      // A camera-facing square, its quarter of the dot atlas.
      const h = this.size[i] * this.sizeScale
      const rx = camRight.x * h
      const ry = camRight.y * h
      const rz = camRight.z * h
      const ux = camUp.x * h
      const uy = camUp.y * h
      const uz = camUp.z * h
      const u0 = (this.cell[i] & 1) * 0.5
      const v0 = this.cell[i] & 2 ? 0 : 0.5
      const o = i * 20
      v[o] = px - rx - ux
      v[o + 1] = py - ry - uy
      v[o + 2] = pz - rz - uz
      v[o + 3] = u0
      v[o + 4] = v0
      v[o + 5] = px + rx - ux
      v[o + 6] = py + ry - uy
      v[o + 7] = pz + rz - uz
      v[o + 8] = u0 + 0.5
      v[o + 9] = v0
      v[o + 10] = px + rx + ux
      v[o + 11] = py + ry + uy
      v[o + 12] = pz + rz + uz
      v[o + 13] = u0 + 0.5
      v[o + 14] = v0 + 0.5
      v[o + 15] = px - rx + ux
      v[o + 16] = py - ry + uy
      v[o + 17] = pz - rz + uz
      v[o + 18] = u0
      v[o + 19] = v0 + 0.5
    }
    const b = this.builder
    b.eraseVertices(0, b.getVerticesCount())
    b.appendVerticesInterleaved(v)
    b.updateMesh()
  }

  /** How bright the whole cloud is, 0 to 1. */
  set glow(k: number) {
    this.material.mainPass.baseColor = new vec4(0.3 * k, 0.78 * k, 1.0 * k, 1)
  }

  private place(i: number, p: vec3): void {
    this.pos[i * 3] = p.x
    this.pos[i * 3 + 1] = p.y
    this.pos[i * 3 + 2] = p.z
    this.alive[i] = 1
  }

  private at(i: number): vec3 {
    return new vec3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])
  }

  private hide(i: number): void {
    const o = i * 20
    for (let j = 0; j < 20; j++) this.verts[o + j] = 0
  }
}

/**
 * The picture on a screen at a given resolution: a grid of flat-coloured tiles, `level`
 * across (0 shows nothing). Going down, the picture breaks up as it leaves; going up, it
 * is rebuilt as it comes back in.
 */
export class PictureGrid {
  readonly object: SceneObject
  private readonly builder: MeshBuilder
  private readonly material: Material
  private shown = -1

  constructor(parent: SceneObject, material: Material) {
    this.material = material
    this.object = global.scene.createSceneObject("PictureGrid")
    this.object.setParent(parent)
    const b = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
    ])
    b.topology = MeshTopology.Triangles
    b.indexType = MeshIndexType.UInt16
    this.builder = b
    const visual = this.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    visual.mesh = b.getMesh()
    visual.mainMaterial = material
    this.object.enabled = false
  }

  set picture(t: Texture) {
    if (t && this.material.mainPass.baseTex !== t) this.material.mainPass.baseTex = t
  }

  /** `level` tiles across, on a square `width` wide centred on the object (facing its +Z). */
  show(level: number, width: number): void {
    this.object.enabled = level > 0
    if (level <= 0 || level === this.shown) return
    this.shown = level
    const b = this.builder
    if (b.getIndicesCount() > 0) b.eraseIndices(0, b.getIndicesCount())
    if (b.getVerticesCount() > 0) b.eraseVertices(0, b.getVerticesCount())
    const verts: number[] = []
    const idx: number[] = []
    const cell = width / level
    for (let j = 0; j < level; j++) {
      for (let i = 0; i < level; i++) {
        const x0 = -width / 2 + i * cell
        const y0 = -width / 2 + j * cell
        const u = (i + 0.5) / level
        const v = (j + 0.5) / level
        const a = verts.length / 5
        verts.push(x0, y0, 0, u, v, x0 + cell, y0, 0, u, v, x0 + cell, y0 + cell, 0, u, v, x0, y0 + cell, 0, u, v)
        idx.push(a, a + 1, a + 2, a, a + 2, a + 3)
      }
    }
    b.appendVerticesInterleaved(verts)
    b.appendIndices(idx)
    b.updateMesh()
  }

  hide(): void {
    this.object.enabled = false
  }
}
