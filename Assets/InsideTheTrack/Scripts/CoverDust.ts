/**
 * The album cover as a cloud of its own pieces.
 *
 * The cover is cut into a grid of tiles, each drawn as a soft round dot of light that
 * keeps its piece of the picture. Each tile travels between places: its cell on a cover,
 * the cloud in the wearer's hand, out into the room as a spark, and the wearer's glasses.
 * All tiles are one mesh in world space, rewritten every frame while it shows, so the
 * object that holds it must stay at the world origin.
 *
 * The material is CoverDust.mat: the unlit cover material with its opacity texture read
 * through the mesh's second UV set, which runs 0..1 across every tile. The dot's shape
 * goes there, the cover in the base texture.
 */

export enum DustPlace {
  Card,
  Cloud,
  /** A point just in front of the eyes, where the tiles shrink to nothing. */
  Glasses,
  /** Out into the room from where the hand let go, each tile its own way, going out like a spark. */
  Burst,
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
  camRight: vec3
  camUp: vec3
  glassesPos: vec3
}

const FLOATS_PER_VERTEX = 7 // position 3, the picture's uv 2, the dot's uv 2
const FLOATS_PER_TILE = 4 * FLOATS_PER_VERTEX
const CLOUD_RADIUS = 4.5 // cm
// Tiles on the card sit a hair in front of it so they never fight it for depth.
const CARD_LIFT = 0.15

// A dot's size, as a part of its cell. On a cover the dots overlap, so their soft edges
// still read as one picture; in the hand they are sparks of its colours.
const DOT_ON_CARD = 1.5
const DOT_IN_CLOUD_MIN = 0.55
const DOT_IN_CLOUD_MAX = 1.25
// In the hand and in the burst each dot's size flickers, each at its own pace and phase.
const TWINKLE = 0.3
const TWINKLE_RATE = 9 // rad/s
// The dots are light: a little brighter than the picture they come from.
const GAIN = 1.15

// A peel starts where the cover was pinched: each tile waits by its distance from there,
// with this much of its wait left to chance, so the edge of the peel is ragged.
const PEEL_JITTER = 0.25

// The burst: how far the sparks fly from where the hand let go, how much they lean away
// from the wearer, and how much a spark swells before it goes out.
const BURST_REACH_MIN = 10 // cm
const BURST_REACH_MAX = 34
const BURST_LEAN = 0.9
const BURST_SWELL = 1.7

export class CoverDust {
  readonly object: SceneObject

  private readonly count: number
  private readonly cell: number
  private readonly builder: MeshBuilder
  private readonly verts: number[]
  private readonly pass: Pass

  // Per tile, fixed at build time.
  private readonly home: Float32Array // x, y on the card
  private readonly cloud: Float32Array // radius, height, angle, spin
  private readonly seed: Float32Array // start delay 0..1, follow rate, phase, size 0..1

  // Per tile, live.
  private readonly pos: Float32Array
  private readonly from: Float32Array
  private readonly lag: Float32Array // each tile's own lagging copy of the hand position
  private readonly look: Float32Array // size, flatness (1 = lying on the card, 0 = facing the eye)
  private readonly lookFrom: Float32Array
  private readonly delay: Float32Array // 0..1, a part of the stagger: when this tile starts its leg
  private readonly burstTo: Float32Array // where a spark is flying, while it bursts

  private place = DustPlace.Card
  private legTime = 0
  private duration = 1
  private stagger = 0
  private clock = 0
  private lagSnapped = false

  /** `material` is used as given: pass a copy of CoverDust.mat this object may change. `dot` is the dots' shape. */
  constructor(parent: SceneObject, material: Material, dot: Texture, tilesPerSide: number, cardSize: number) {
    const g = Math.max(2, Math.min(48, Math.round(tilesPerSide)))
    const n = g * g
    this.count = n
    this.cell = cardSize / g
    this.home = new Float32Array(n * 2)
    this.cloud = new Float32Array(n * 4)
    this.seed = new Float32Array(n * 4)
    this.pos = new Float32Array(n * 3)
    this.from = new Float32Array(n * 3)
    this.lag = new Float32Array(n * 3)
    this.look = new Float32Array(n * 2)
    this.lookFrom = new Float32Array(n * 2)
    this.delay = new Float32Array(n)
    this.burstTo = new Float32Array(n * 3)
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

        this.seed[i * 4] = Math.random()
        this.seed[i * 4 + 1] = 7 + 16 * Math.random()
        this.seed[i * 4 + 2] = Math.random() * Math.PI * 2
        this.seed[i * 4 + 3] = Math.random()
        this.delay[i] = this.seed[i * 4]

        // Each tile keeps its own piece of the picture, and the whole dot across it.
        const u0 = cx / g
        const u1 = (cx + 1) / g
        const v0 = cy / g
        const v1 = (cy + 1) / g
        const o = i * FLOATS_PER_TILE
        const V = FLOATS_PER_VERTEX
        this.setUv(o, u0, v0, 0, 0)
        this.setUv(o + V, u1, v0, 1, 0)
        this.setUv(o + 2 * V, u1, v1, 1, 1)
        this.setUv(o + 3 * V, u0, v1, 0, 1)
        const b = i * 4
        indices.push(b, b + 1, b + 2, b, b + 2, b + 3)
      }
    }

    // The dust is light: it adds to what is behind it and hides nothing.
    const pass = material.mainPass
    this.pass = pass
    pass.opacityTex = dot
    pass.blendMode = BlendMode.Add
    pass.depthWrite = false
    // The tiles move far from the object's origin, so its own bounds mean nothing.
    pass.frustumCullMode = FrustumCullMode.UserDefinedAABB
    pass.frustumCullMin = new vec3(-100000, -100000, -100000)
    pass.frustumCullMax = new vec3(100000, 100000, 100000)
    this.light(1)

    this.builder = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
      {name: "texture1", components: 2},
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

  /** How much light the dots give: 1 full, 0 none, and then they are not drawn. */
  fade(solid: number): void {
    const s = solid < 0 ? 0 : solid > 1 ? 1 : solid
    this.light(s)
    this.object.enabled = s > 0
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
      this.lookFrom[i * 2] = this.cell * f.cardScale * DOT_ON_CARD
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
   * Sends every tile from where it is now toward `place`. Each tile takes `duration`
   * seconds and starts up to `stagger` seconds late: the nearest to `peelFrom` first, if
   * given, so the move spreads out from there; else in no order.
   */
  begin(place: DustPlace, duration: number, stagger: number, peelFrom: vec3 | null = null): void {
    this.place = place
    this.legTime = 0
    this.duration = Math.max(duration, 0.001)
    this.stagger = stagger
    this.lagSnapped = false
    this.from.set(this.pos)
    this.lookFrom.set(this.look)
    const {pos, seed, delay} = this
    if (peelFrom === null) {
      for (let i = 0; i < this.count; i++) {
        delay[i] = seed[i * 4]
      }
      return
    }
    let far = 1e-3
    for (let i = 0; i < this.count; i++) {
      const dx = pos[i * 3] - peelFrom.x
      const dy = pos[i * 3 + 1] - peelFrom.y
      const dz = pos[i * 3 + 2] - peelFrom.z
      delay[i] = Math.sqrt(dx * dx + dy * dy + dz * dz)
      far = Math.max(far, delay[i])
    }
    for (let i = 0; i < this.count; i++) {
      delay[i] = (1 - PEEL_JITTER) * (delay[i] / far) + PEEL_JITTER * seed[i * 4]
    }
  }

  /**
   * Lets the tiles go from around `centre` as sparks: each flies its own way out, leaning
   * along `away` (a unit vector, from the wearer), swells, and goes out by the end.
   */
  burst(centre: vec3, away: vec3, duration: number, stagger: number): void {
    this.begin(DustPlace.Burst, duration, stagger)
    const {pos, burstTo} = this
    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3
      let dx = pos[i3] - centre.x
      let dy = pos[i3 + 1] - centre.y
      let dz = pos[i3 + 2] - centre.z
      let len = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (len < 0.01) {
        // At the very middle: any way out.
        const z = 2 * Math.random() - 1
        const a = Math.random() * Math.PI * 2
        const ring = Math.sqrt(1 - z * z)
        dx = ring * Math.cos(a)
        dy = ring * Math.sin(a)
        dz = z
        len = 1
      }
      dx = dx / len + away.x * BURST_LEAN
      dy = dy / len + away.y * BURST_LEAN
      dz = dz / len + away.z * BURST_LEAN
      len = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const reach = (BURST_REACH_MIN + (BURST_REACH_MAX - BURST_REACH_MIN) * Math.random()) / Math.max(len, 1e-3)
      burstTo[i3] = pos[i3] + dx * reach
      burstTo[i3 + 1] = pos[i3 + 1] + dy * reach
      burstTo[i3 + 2] = pos[i3 + 2] + dz * reach
    }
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
    const {home, cloud, seed, pos, from, lag, look, lookFrom, delay, burstTo} = this

    const cpx = f.cardPos.x, cpy = f.cardPos.y, cpz = f.cardPos.z
    const crx = f.cardRight.x, cry = f.cardRight.y, crz = f.cardRight.z
    const cux = f.cardUp.x, cuy = f.cardUp.y, cuz = f.cardUp.z
    // The card's face normal, toward the wearer.
    const nx = (cry * cuz - crz * cuy) * CARD_LIFT
    const ny = (crz * cux - crx * cuz) * CARD_LIFT
    const nz = (crx * cuy - cry * cux) * CARD_LIFT
    const hx0 = f.cloudPos.x, hy0 = f.cloudPos.y, hz0 = f.cloudPos.z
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
      let u = (legTime - delay[i] * stagger) / duration
      u = u < 0 ? 0 : u > 1 ? 1 : u
      const twinkle = 1 + TWINKLE * Math.sin(clock * TWINKLE_RATE * (0.6 + 0.8 * seed[i4 + 3]) + seed[i4 + 2])

      let e: number
      let tx: number
      let ty: number
      let tz: number
      let flat: number
      let s: number
      if (place === DustPlace.Card) {
        e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
        const hx = home[i2] * f.cardScale
        const hy = home[i2 + 1] * f.cardScale
        tx = cpx + crx * hx + cux * hy + nx
        ty = cpy + cry * hx + cuy * hy + ny
        tz = cpz + crz * hx + cuz * hy + nz
        flat = 1
        const size = cell * f.cardScale * DOT_ON_CARD
        s = lookFrom[i2] + (size - lookFrom[i2]) * e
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
        flat = 0
        const size = cell * (DOT_IN_CLOUD_MIN + (DOT_IN_CLOUD_MAX - DOT_IN_CLOUD_MIN) * seed[i4 + 3]) * twinkle
        s = lookFrom[i2] + (size - lookFrom[i2]) * e
      } else if (place === DustPlace.Burst) {
        // Thrown: fast away, slowing as it goes; it swells, then goes out.
        const inv = 1 - u
        e = 1 - inv * inv * inv
        tx = burstTo[i3]
        ty = burstTo[i3 + 1]
        tz = burstTo[i3 + 2]
        flat = 0
        s = lookFrom[i2] * (1 + (BURST_SWELL - 1) * Math.sin(Math.PI * u)) * (1 - u * u * u * u) * twinkle
      } else {
        // Slow to leave, fast to arrive: drawn in, then gone.
        e = u * u * u
        tx = f.glassesPos.x
        ty = f.glassesPos.y
        tz = f.glassesPos.z
        flat = 0
        s = lookFrom[i2] * (1 - e)
      }

      const px = from[i3] + (tx - from[i3]) * e
      const py = from[i3 + 1] + (ty - from[i3 + 1]) * e
      const pz = from[i3 + 2] + (tz - from[i3 + 2]) * e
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
      v[o + 7] = px + rx - ux
      v[o + 8] = py + ry - uy
      v[o + 9] = pz + rz - uz
      v[o + 14] = px + rx + ux
      v[o + 15] = py + ry + uy
      v[o + 16] = pz + rz + uz
      v[o + 21] = px - rx + ux
      v[o + 22] = py - ry + uy
      v[o + 23] = pz - rz + uz
    }

    // setVertexInterleaved writes one vertex per call; replacing them all is one call.
    this.builder.eraseVertices(0, this.count * 4)
    this.builder.appendVerticesInterleaved(v)
    this.builder.updateMesh()
  }

  /** Scaled in colour as well as alpha, so the dots dim whether or not the blend reads alpha. */
  private light(s: number): void {
    this.pass.baseColor = new vec4(GAIN * s, GAIN * s, GAIN * s, s)
  }

  /** A vertex's two sets of texture coordinates: its place in the picture, and in the dot. */
  private setUv(o: number, u: number, v: number, du: number, dv: number): void {
    this.verts[o + 3] = u
    this.verts[o + 4] = v
    this.verts[o + 5] = du
    this.verts[o + 6] = dv
  }
}
