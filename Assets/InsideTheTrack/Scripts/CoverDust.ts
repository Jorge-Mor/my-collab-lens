/**
 * The album cover as a cloud of its own pieces.
 *
 * The cover is cut into a grid of tiles. Each tile keeps its piece of the picture
 * and travels between four places: its cell on the card, the cloud in the wearer's
 * hand, its own spot in the room, and the wearer's glasses. All tiles are one mesh
 * in world space, rewritten every frame while it shows, so the object that holds it
 * must stay at the world origin.
 */

export enum DustPlace {
  Card,
  Cloud,
  Room,
  /** A point just in front of the eyes, where the tiles shrink to nothing. */
  Glasses,
}

/** Where things are this frame, in world space. The axes are unit length. */
export interface DustFrame {
  cardPos: vec3
  cardRight: vec3
  cardUp: vec3
  /**
   * The card's size as a part of the size the dust was cut for: a cover out in the
   * world is smaller than the card in front of the wearer.
   */
  cardScale: number
  cloudPos: vec3
  roomPos: vec3
  /** How far from `roomPos` the room field reaches, in cm. */
  roomReach: number
  camRight: vec3
  camUp: vec3
  glassesPos: vec3
}

const FLOATS_PER_TILE = 20 // 4 corners x (position 3 + uv 2)
const CLOUD_RADIUS = 4.5 // cm
// The room field: a drum around the wearer, from arm's length out to the walls.
const ROOM_NEAR = 60
const ROOM_LOW = -80 // cm, relative to eye height
const ROOM_HIGH = 72
// Tiles on the card sit a hair in front of it so they never fight it for depth.
const CARD_LIFT = 0.15

export class CoverDust {
  readonly object: SceneObject

  private readonly count: number
  private readonly cell: number
  private readonly builder: MeshBuilder
  private readonly verts: number[]

  // Per tile, fixed at build time.
  private readonly home: Float32Array // x, y on the card
  private readonly cloud: Float32Array // radius, height, angle, spin
  private readonly room: Float32Array // reach 0..1, height, angle, drift
  private readonly seed: Float32Array // start delay 0..1, follow rate, phase, size 0..1

  // Per tile, live.
  private readonly pos: Float32Array
  private readonly from: Float32Array
  private readonly lag: Float32Array // each tile's own lagging copy of the hand position
  private readonly look: Float32Array // size, flatness (1 = lying on the card, 0 = facing the eye)
  private readonly lookFrom: Float32Array

  private place = DustPlace.Card
  private legTime = 0
  private duration = 1
  private stagger = 0
  private clock = 0
  private lagSnapped = false

  /** `material` is used as given: pass a copy this object may change. */
  constructor(parent: SceneObject, material: Material, tilesPerSide: number, cardSize: number) {
    const g = Math.max(2, Math.min(40, Math.round(tilesPerSide)))
    const n = g * g
    this.count = n
    this.cell = cardSize / g
    this.home = new Float32Array(n * 2)
    this.cloud = new Float32Array(n * 4)
    this.room = new Float32Array(n * 4)
    this.seed = new Float32Array(n * 4)
    this.pos = new Float32Array(n * 3)
    this.from = new Float32Array(n * 3)
    this.lag = new Float32Array(n * 3)
    this.look = new Float32Array(n * 2)
    this.lookFrom = new Float32Array(n * 2)
    this.verts = new Array<number>(n * FLOATS_PER_TILE).fill(0)

    const indices: number[] = []
    for (let cy = 0; cy < g; cy++) {
      for (let cx = 0; cx < g; cx++) {
        const i = cy * g + cx
        this.home[i * 2] = ((cx + 0.5) / g - 0.5) * cardSize
        this.home[i * 2 + 1] = ((cy + 0.5) / g - 0.5) * cardSize

        // A point inside a ball, kept as a ring radius and a height so it can swirl.
        const r = CLOUD_RADIUS * Math.cbrt(Math.random())
        const tilt = Math.acos(2 * Math.random() - 1)
        const ring = r * Math.sin(tilt)
        this.cloud[i * 4] = ring
        this.cloud[i * 4 + 1] = r * Math.cos(tilt)
        this.cloud[i * 4 + 2] = Math.random() * Math.PI * 2
        this.cloud[i * 4 + 3] = (2 + 2.5 * Math.random()) * (1.3 - 0.6 * (ring / CLOUD_RADIUS))

        this.room[i * 4] = Math.random()
        this.room[i * 4 + 1] = ROOM_LOW + (ROOM_HIGH - ROOM_LOW) * Math.random()
        this.room[i * 4 + 2] = Math.random() * Math.PI * 2
        this.room[i * 4 + 3] = (0.02 + 0.05 * Math.random()) * (Math.random() < 0.5 ? -1 : 1)

        this.seed[i * 4] = Math.random()
        this.seed[i * 4 + 1] = 7 + 16 * Math.random()
        this.seed[i * 4 + 2] = Math.random() * Math.PI * 2
        this.seed[i * 4 + 3] = Math.random()

        // Each tile keeps its own piece of the picture.
        const u0 = cx / g
        const u1 = (cx + 1) / g
        const v0 = cy / g
        const v1 = (cy + 1) / g
        const o = i * FLOATS_PER_TILE
        this.verts[o + 3] = u0
        this.verts[o + 4] = v0
        this.verts[o + 8] = u1
        this.verts[o + 9] = v0
        this.verts[o + 13] = u1
        this.verts[o + 14] = v1
        this.verts[o + 18] = u0
        this.verts[o + 19] = v1
        const b = i * 4
        indices.push(b, b + 1, b + 2, b, b + 2, b + 3)
      }
    }

    // The dust is light: it adds to what is behind it and hides nothing.
    const pass = material.mainPass
    pass.blendMode = BlendMode.Add
    pass.depthWrite = false
    // The tiles move far from the object's origin, so its own bounds mean nothing.
    pass.frustumCullMode = FrustumCullMode.UserDefinedAABB
    pass.frustumCullMin = new vec3(-100000, -100000, -100000)
    pass.frustumCullMax = new vec3(100000, 100000, 100000)

    this.builder = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
    ])
    this.builder.topology = MeshTopology.Triangles
    this.builder.indexType = MeshIndexType.UInt16
    this.builder.appendVerticesInterleaved(this.verts)
    this.builder.appendIndices(indices)
    this.builder.updateMesh()

    this.object = global.scene.createSceneObject("CoverDust")
    this.object.setParent(parent)
    const visual = this.object.createComponent("Component.RenderMeshVisual")
    visual.mesh = this.builder.getMesh()
    visual.mainMaterial = material
    this.object.enabled = false
  }

  get visible(): boolean {
    return this.object.enabled
  }

  set visible(value: boolean) {
    this.object.enabled = value
  }

  /** Puts every tile on its cell of the card, at rest. */
  snapToCard(f: DustFrame): void {
    this.place = DustPlace.Card
    this.legTime = 0
    this.duration = 0.001
    this.stagger = 0
    for (let i = 0; i < this.count; i++) {
      const hx = this.home[i * 2] * f.cardScale
      const hy = this.home[i * 2 + 1] * f.cardScale
      this.from[i * 3] = f.cardPos.x + f.cardRight.x * hx + f.cardUp.x * hy
      this.from[i * 3 + 1] = f.cardPos.y + f.cardRight.y * hx + f.cardUp.y * hy
      this.from[i * 3 + 2] = f.cardPos.z + f.cardRight.z * hx + f.cardUp.z * hy
      this.lookFrom[i * 2] = this.cell * f.cardScale
      this.lookFrom[i * 2 + 1] = 1
    }
    this.update(1, f)
  }

  /** Puts every tile in the glasses, too small to see: the picture is about to come out. */
  snapToGlasses(f: DustFrame): void {
    this.place = DustPlace.Glasses
    this.legTime = 0
    this.duration = 0.001
    this.stagger = 0
    for (let i = 0; i < this.count; i++) {
      this.from[i * 3] = f.glassesPos.x
      this.from[i * 3 + 1] = f.glassesPos.y
      this.from[i * 3 + 2] = f.glassesPos.z
      this.lookFrom[i * 2] = 0
      this.lookFrom[i * 2 + 1] = 0
    }
    this.update(1, f)
  }

  /**
   * Sends every tile from where it is now toward `place`. Each tile takes
   * `duration` seconds and starts up to `stagger` seconds late.
   */
  begin(place: DustPlace, duration: number, stagger: number): void {
    this.place = place
    this.legTime = 0
    this.duration = Math.max(duration, 0.001)
    this.stagger = stagger
    this.lagSnapped = false
    this.from.set(this.pos)
    this.lookFrom.set(this.look)
  }

  update(dt: number, f: DustFrame): void {
    this.legTime += dt
    this.clock += dt
    const place = this.place
    const clock = this.clock
    const legTime = this.legTime
    const duration = this.duration
    const stagger = this.stagger
    const cell = this.cell
    const v = this.verts
    const {home, cloud, room, seed, pos, from, lag, look, lookFrom} = this

    const cpx = f.cardPos.x, cpy = f.cardPos.y, cpz = f.cardPos.z
    const crx = f.cardRight.x, cry = f.cardRight.y, crz = f.cardRight.z
    const cux = f.cardUp.x, cuy = f.cardUp.y, cuz = f.cardUp.z
    // The card's face normal, toward the wearer.
    const nx = (cry * cuz - crz * cuy) * CARD_LIFT
    const ny = (crz * cux - crx * cuz) * CARD_LIFT
    const nz = (crx * cuy - cry * cux) * CARD_LIFT
    const hx0 = f.cloudPos.x, hy0 = f.cloudPos.y, hz0 = f.cloudPos.z
    const rmx = f.roomPos.x, rmy = f.roomPos.y, rmz = f.roomPos.z
    const roomSpan = Math.max(0, f.roomReach - ROOM_NEAR)
    const kx = f.camRight.x, ky = f.camRight.y, kz = f.camRight.z
    const lx = f.camUp.x, ly = f.camUp.y, lz = f.camUp.z

    if (place === DustPlace.Cloud && !this.lagSnapped) {
      for (let i = 0; i < this.count; i++) {
        lag[i * 3] = hx0
        lag[i * 3 + 1] = hy0
        lag[i * 3 + 2] = hz0
      }
      this.lagSnapped = true
    }

    for (let i = 0; i < this.count; i++) {
      const i2 = i * 2
      const i3 = i * 3
      const i4 = i * 4
      let u = (legTime - seed[i4] * stagger) / duration
      u = u < 0 ? 0 : u > 1 ? 1 : u

      let e: number
      let tx: number
      let ty: number
      let tz: number
      let size: number
      let flat: number
      if (place === DustPlace.Card) {
        e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
        const hx = home[i2] * f.cardScale
        const hy = home[i2 + 1] * f.cardScale
        tx = cpx + crx * hx + cux * hy + nx
        ty = cpy + cry * hx + cuy * hy + ny
        tz = cpz + crz * hx + cuz * hy + nz
        size = cell * f.cardScale
        flat = 1
      } else if (place === DustPlace.Cloud) {
        const inv = 1 - u
        e = 1 - inv * inv * inv
        // Each tile chases the hand at its own pace, so a moving hand draws a tail.
        const k = 1 - Math.exp(-seed[i4 + 1] * dt)
        lag[i3] += (hx0 - lag[i3]) * k
        lag[i3 + 1] += (hy0 - lag[i3 + 1]) * k
        lag[i3 + 2] += (hz0 - lag[i3 + 2]) * k
        const a = cloud[i4 + 2] + clock * cloud[i4 + 3]
        const r = cloud[i4] * (1 + 0.12 * Math.sin(clock * 2.6 + seed[i4 + 2]))
        tx = lag[i3] + Math.cos(a) * r
        ty = lag[i3 + 1] + cloud[i4 + 1]
        tz = lag[i3 + 2] + Math.sin(a) * r
        size = cell * (0.45 + 0.35 * seed[i4 + 3])
        flat = 0
      } else if (place === DustPlace.Glasses) {
        // Slow to leave, fast to arrive: drawn in, then gone.
        e = u * u * u
        tx = f.glassesPos.x
        ty = f.glassesPos.y
        tz = f.glassesPos.z
        size = 0
        flat = 0
      } else {
        const inv = 1 - u
        e = 1 - inv * inv * inv * inv
        const a = room[i4 + 2] + clock * room[i4 + 3]
        const r = ROOM_NEAR + room[i4] * roomSpan
        tx = rmx + Math.cos(a) * r
        ty = rmy + room[i4 + 1] + Math.sin(clock * 0.5 + seed[i4 + 2]) * 5
        tz = rmz + Math.sin(a) * r
        // Far tiles are bigger, so all of them read as sparks of about the same size.
        size = r * (0.009 + 0.008 * seed[i4 + 3]) * (0.8 + 0.2 * Math.sin(clock * 1.7 + seed[i4 + 2] * 3))
        flat = 0
      }

      const px = from[i3] + (tx - from[i3]) * e
      const py = from[i3 + 1] + (ty - from[i3 + 1]) * e
      const pz = from[i3 + 2] + (tz - from[i3 + 2]) * e
      const s = lookFrom[i2] + (size - lookFrom[i2]) * e
      const fl = lookFrom[i2 + 1] + (flat - lookFrom[i2 + 1]) * e
      pos[i3] = px
      pos[i3 + 1] = py
      pos[i3 + 2] = pz
      look[i2] = s
      look[i2 + 1] = fl

      const h = s * 0.5
      const rx = (kx + (crx - kx) * fl) * h
      const ry = (ky + (cry - ky) * fl) * h
      const rz = (kz + (crz - kz) * fl) * h
      const ux = (lx + (cux - lx) * fl) * h
      const uy = (ly + (cuy - ly) * fl) * h
      const uz = (lz + (cuz - lz) * fl) * h
      const o = i * FLOATS_PER_TILE
      v[o] = px - rx - ux
      v[o + 1] = py - ry - uy
      v[o + 2] = pz - rz - uz
      v[o + 5] = px + rx - ux
      v[o + 6] = py + ry - uy
      v[o + 7] = pz + rz - uz
      v[o + 10] = px + rx + ux
      v[o + 11] = py + ry + uy
      v[o + 12] = pz + rz + uz
      v[o + 15] = px - rx + ux
      v[o + 16] = py - ry + uy
      v[o + 17] = pz - rz + uz
    }

    // setVertexInterleaved writes one vertex per call; replacing them all is one call.
    this.builder.eraseVertices(0, this.count * 4)
    this.builder.appendVerticesInterleaved(v)
    this.builder.updateMesh()
  }
}
