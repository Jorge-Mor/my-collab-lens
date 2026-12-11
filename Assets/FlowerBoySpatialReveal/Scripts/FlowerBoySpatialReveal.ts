/**
 * FlowerBoySpatialReveal — spatial reconstruction + reveal of the Flower Boy cover.
 * (Transferred from the yui_final project, where it is called FlowerBoyWorld; renamed
 * here so it does not clash with Assets/FlowerBoyWorld/Scripts/FlowerBoyWorld.ts.)
 *
 * Control API (call from any other script):
 *   play()                      place in front of the wearer (if not placed yet) and run the reveal
 *   playAt(worldPoint, wearer?) put the reveal's release point (the particle cluster) at worldPoint,
 *                               facing away from wearer (default: the camera), then run the reveal
 *   replay()                    restart the reveal at the current placement
 *   hide()                      hide everything and stop
 *   reset()                     back to the un-revealed state; the next play() re-places it
 *   isPlaying() / isComplete()
 *   onRevealComplete            optional callback, fired once when the reveal finishes
 *
 * Every layer texture is cut from the ORIGINAL cover (tools/flowerboy-spatial/flowerboy_preprocess.py).
 * Choreography follows the reference recording (t = 0 when the cluster appears;
 * reference time = t + 7.6 s):
 *
 *   0.00-0.60  compact cluster of cover-coloured specks converges and churns
 *   0.60-0.80  cluster flattens / widens horizontally
 *   0.80-1.60  bursts into sparse fine dust spreading wide and up, twinkles out
 *   1.80       first single sunflower; then the field unravels outward from the
 *              release point (middle rows first), flowers arrive as pale grainy
 *              ghosts and then saturate (FlowerBoyReveal shader)
 *   2.50-2.85  the figure materialises, head first
 *   5.30       fine sparkle dust above / behind the field, right side first
 *   5.60-6.20  hills, then sky, clouds and bees develop with a grainy dissolve
 *
 * Root frame: origin = front-centre of the field at "table" height,
 * +X right, +Y up, -Z away from the wearer. Units: cm.
 */

import { FLOWER_SPRITES } from "./FlowerBoySpatialAtlas"

type Reveal = {
  start: number // s
  dur: number // s
  origin: vec2 // uv the reveal spreads from
  spread: number // 0 = pure noise, 1 = pure distance from origin
  cells: vec2 // noise cells across u / v (≈ flower heads)
  edge: number // dissolve edge width
  ghost: number // ghost -> colour width
  grain: number // pixel scatter while forming
  pale?: number // 0 = forms in original colours, 1 = pale ghost first
  power?: number // progress curve: <1 starts fast (flowers pop early)
}

type Layer = {
  name: string
  tex: Texture
  w: number
  h: number
  pos: vec3
  u0?: number
  u1?: number
  curve?: boolean // follow the concave backdrop curvature
  zTilt?: number // depth displacement: the top edge sits this many cm further back
  horizontal?: boolean // lies flat on the ground (w = x extent, h = z extent)
  sortZ?: number // draw-order key if different from pos.z
  concave?: number // per-layer wrap curvature (defaults to CONCAVE)
  vTop?: number // texture v at the top edge (>1 extends the top row upward)
  outline: vec4 // edgeParams: amount, softness, seed, topFree
  reveal: Reveal
  pass?: any
}

// ---- cover-pixel geometry (447 px traced cover) -----------------------------
const COVER_CX = 223.5
const KB = 0.16 // backdrop cm per cover px
const BACK_BASE_Y = 4 // reference-plane height of the hills band bottom (lands on the ground after pushBack)
const Z_SKY = -92
const Z_CLOUDS = -80
const Z_HILLS = -64
const FIG_HEIGHT = 33
const FIG_TOP_V = 85
const FIG_FEET_V = 470 // feet just below the cover edge: the figure stands IN the flowers
const K_FIG = FIG_HEIGHT / (FIG_FEET_V - FIG_TOP_V)
const Z_FIG_REF = -28 // depth at which the figure's cover proportions are defined
const Z_FIG = -34 // actual depth: in the middle-back of the field, as in the reference
// The reference shows the hills rising directly behind the field and the sky right above them:
// the whole artwork moves almost as one unit when the camera moves. Background depths follow that.
const Z_SKY_REAL = -112
const Z_HILLS_REAL = -80
const EYE = new vec3(0, 55, 150)
const CONCAVE = 0.0008 // backdrop wraps around the field: z += CONCAVE * x^2
// sunflower field: an ellipse on the ground
const FIELD_CZ = -32
const FIELD_RX = 100
const FIELD_RZ = 32
const N_FLOWERS = 330
const N_TUFTS = 230

// ---- timeline (s) ------------------------------------------------------------
const T_RELEASE = 0.6
const T_FLOWERS = 1.72
const T_FIGURE = 2.5
const T_SPARKLE = 5.3
const T_BACKDROP = 5.5
const T_END = 6.6

// cluster / release point (root-local)
const CLUSTER = new vec3(-12, 14, -30)

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x))
}
function easeOut(x: number) {
  x = clamp01(x)
  return 1 - Math.pow(1 - x, 3)
}
function easeInOut(x: number) {
  x = clamp01(x)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}
function curveZ(x: number) {
  return CONCAVE * x * x
}
function easeOutBack(x: number) {
  x = clamp01(x)
  const c1 = 1.4
  return 1 + (c1 + 1) * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}
function fieldProgress(t: number) {
  return Math.pow(clamp01((t - T_FLOWERS) / 1.7), 0.8)
}

type Flower = {
  base: vec3 // bottom centre on the ground
  right: vec3
  up: vec3
  w: number
  h: number
  uv: number[]
  thr: number
  win: number // how long (in field progress) this flower takes to grow in
}

// deterministic random
let seedState = 12345
function rnd() {
  seedState = (seedState * 1664525 + 1013904223) % 4294967296
  return seedState / 4294967296
}

type Particle = {
  uv: vec2 // cover colour
  offs: vec3 // offset inside the cluster
  burst: vec3 // burst displacement
  size: number
  fadeAt: number
  phase: number
}

@component
export class FlowerBoySpatialReveal extends BaseScriptComponent {
  @input
  @hint("The Specs camera (Camera Object)")
  camera: SceneObject

  @input
  @hint("Distance from the wearer to the front edge of the field (cm)")
  distance: number = 150

  @input
  @hint("How far below eye level the field sits (cm)")
  heightBelowEye: number = 55

  @input
  @hint("Start the reveal automatically after launch. Turn off when another script calls play() / playAt()")
  autoPlay: boolean = true

  @input
  @hint("Seconds after launch before the reveal starts (autoPlay only)")
  startDelay: number = 1.0

  @input
  @hint("Replay the reveal automatically (for testing)")
  autoReplay: boolean = true

  @input
  @hint("Seconds the finished artwork stays before replaying")
  holdSeconds: number = 5.0

  @input
  @hint("Testing: freeze the reveal at this time in seconds (-1 = play normally)")
  debugTime: number = -1

  private revealMat: Material = requireAsset("../Materials/FlowerBoyReveal.mat") as Material
  private particleMat: Material = requireAsset("../Materials/FlowerBoyParticle.mat") as Material
  private coverTex: Texture = requireAsset("../Textures/cover.jpg") as Texture

  private root: SceneObject
  private layers: Layer[] = []
  private placed = false
  private clock = 0
  private t = -1 // reveal time, <0 = waiting

  private clusterMB: MeshBuilder
  private clusterPs: Particle[] = []
  private clusterObj: SceneObject
  private sparkleMB: MeshBuilder
  private sparklePs: Particle[] = []
  private sparkleObj: SceneObject

  onAwake() {
    this.root = global.scene.createSceneObject("FlowerBoyArtwork")
    this.root.setParent(this.sceneObject)
    this.buildLayers()
    this.buildParticles()
    this.root.enabled = false
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  // ---- public control API -------------------------------------------------
  /** Fired once when a reveal reaches its final state. */
  onRevealComplete: (() => void) | null = null
  private completeFired = false
  private stopped = false // hide() / reset() block the autoPlay start

  /** Place in front of the wearer (if not placed yet) and run the reveal from the particle cluster. */
  play() {
    this.replay()
  }

  /**
   * Put the reveal's release point (where the particle cluster forms) at `worldPoint`,
   * with the artwork facing away from `wearerPos` (default: the camera), then run the reveal.
   */
  playAt(worldPoint: vec3, wearerPos?: vec3) {
    this.place(() => this.placeAtPoint(worldPoint, wearerPos))
    this.root.enabled = true
    this.replay()
  }

  /** Restart the reveal at the current placement. */
  replay() {
    if (!this.placed) this.place(() => this.placeInFrontOfWearer())
    this.root.enabled = true
    this.stopped = false
    this.completeFired = false
    this.t = 0
    print("[FlowerBoy] reveal start")
  }

  /** Hide the artwork and stop the reveal. */
  hide() {
    this.stopped = true
    this.t = -1
    this.root.enabled = false
  }

  /** Back to the un-revealed state (nothing visible); the next play() places it again. */
  reset() {
    this.stopped = true
    this.t = -1
    this.placed = false
    this.applyTime(0, true)
    this.root.enabled = false
  }

  isPlaying(): boolean {
    return this.t >= 0 && this.t < T_END
  }

  isComplete(): boolean {
    return this.t >= T_END
  }

  private place(how: () => void) {
    how()
    this.placed = true
    this.root.enabled = true
    this.applyTime(0, true)
  }

  private onUpdate() {
    const dt = getDeltaTime()
    this.clock += dt
    if (!this.placed) {
      if (!this.autoPlay || this.stopped || this.clock < 0.4) return
      this.place(() => this.placeInFrontOfWearer())
    }
    if (this.t < 0) {
      if (this.autoPlay && !this.stopped && this.clock >= this.startDelay) this.replay()
      else return
    } else {
      this.t += dt
    }
    if (this.autoReplay && this.t > T_END + this.holdSeconds) this.replay()
    this.applyTime(this.debugTime >= 0 ? this.debugTime : this.t, false)
    if (!this.completeFired && this.t >= T_END) {
      this.completeFired = true
      if (this.onRevealComplete) this.onRevealComplete()
    }
  }

  /** Root placement such that the local CLUSTER point lands on worldPoint, level, facing away from the wearer. */
  private placeAtPoint(worldPoint: vec3, wearerPos?: vec3) {
    const eye = wearerPos ?? this.camera.getTransform().getWorldPosition()
    let flat = new vec3(worldPoint.x - eye.x, 0, worldPoint.z - eye.z)
    if (flat.length < 1e-3) flat = new vec3(0, 0, -1)
    flat = flat.normalize()
    const yaw = Math.atan2(-flat.x, -flat.z)
    const rot = quat.angleAxis(yaw, vec3.up())
    const tr = this.root.getTransform()
    tr.setWorldRotation(rot)
    tr.setWorldPosition(worldPoint.sub(rot.multiplyVec3(CLUSTER)))
    print(`[FlowerBoy] placed at release point ${worldPoint.toString()}`)
  }

  private placeInFrontOfWearer() {
    const cam = this.camera.getTransform()
    const camPos = cam.getWorldPosition()
    const look = cam.getWorldRotation().multiplyVec3(new vec3(0, 0, -1))
    let flat = new vec3(look.x, 0, look.z)
    if (flat.length < 1e-3) flat = new vec3(0, 0, -1)
    flat = flat.normalize()
    const pos = camPos.add(flat.uniformScale(this.distance)).add(new vec3(0, -this.heightBelowEye, 0))
    const yaw = Math.atan2(-flat.x, -flat.z)
    const tr = this.root.getTransform()
    tr.setWorldPosition(pos)
    tr.setWorldRotation(quat.angleAxis(yaw, vec3.up()))
    print(`[FlowerBoy] placed at ${pos.toString()} yaw=${((yaw * 180) / Math.PI).toFixed(1)}`)
  }

  // ===========================================================================
  // Timeline
  // ===========================================================================
  private applyTime(t: number, hideAll: boolean) {
    for (const l of this.layers) {
      const r = l.reveal
      const x = clamp01((t - r.start) / r.dur)
      const p = hideAll || t < r.start ? 0 : r.power !== undefined ? Math.pow(x, r.power) : easeInOut(x)
      l.pass.revealParams = new vec4(p, r.origin.x, r.origin.y, r.spread)
    }
    this.updateField(hideAll ? -1 : t)
    this.updateCluster(hideAll ? -1 : t)
    this.updateSparkle(hideAll ? -1 : t)
  }

  // ===========================================================================
  // Layers
  // ===========================================================================
  private buildLayers() {
    const L = this.layers
    // reveal presets
    const back = (start: number, ox: number, oy: number, cellsU: number, cellsV: number): Reveal => ({
      start,
      dur: 0.6,
      origin: new vec2(ox, oy),
      spread: 0.55,
      cells: new vec2(cellsU, cellsV),
      edge: 0.12,
      ghost: 0.18,
      grain: 0.85,
      pale: 0, // the background forms directly in its original colours
      power: 0.7,
    })

    // --- sky: concave, leaning back, soft organic outer boundary -------------
    const sky = this.backdropRect("sky", this.tex("sky"), -447, 0, 894, 352, Z_SKY, new vec4(0.9, 0.6, 1.0, 0), back(T_BACKDROP + 0.12, 0.6, 0.25, 60, 8))
    sky.zTilt = 12
    sky.outline = new vec4(0.45, 0.62, 1.0, 2.6) // organic rounded outline with a long, gradual falloff
    L.push(this.pushBack(sky, Z_SKY_REAL))

    // --- clouds: each at its own depth between sky and hills -----------------
    // [texture, box, dx, mirrored, depth]
    const clouds: [string, number[], number, boolean, number][] = [
      ["cloud_a", [16, 50, 168, 148], 0, false, -98],
      ["cloud_b", [133, 28, 230, 78], 0, false, -106],
      ["cloud_c", [276, 120, 430, 230], 0, false, -100],
      ["cloud_a", [16, 50, 168, 148], -430, true, -104],
      ["cloud_c", [276, 120, 430, 230], 420, true, -96],
      ["cloud_b", [133, 28, 230, 78], 560, false, -108],
      ["cloud_b", [133, 28, 230, 78], -480, true, -102],
    ]
    clouds.forEach(([n, b, dx, flip, z], i) => {
      // right side of the sky forms first
      const cx = (b[0] + b[2]) / 2 + dx
      const delay = 0.22 + 0.25 * clamp01((600 - cx) / 1400)
      const l = this.projectedRect(n, this.tex(n), b[0] + dx, b[1], b[2] + dx, b[3], z, back(T_BACKDROP + delay, 0.5, 0.5, 9, 6))
      l.outline = new vec4(0, 0.2, 10 + i, 0)
      if (flip) this.flip(l)
      L.push(l)
    })

    // --- hills: depth-displaced (ridge further back), wraps around the field --
    const hills = this.backdropRect("hills", this.tex("hills"), -447, 236, 894, 352, Z_HILLS, new vec4(0, 0.35, 3.0, 1), back(T_BACKDROP, 0.6, 0.4, 70, 5))
    hills.zTilt = 16
    L.push(this.pushBack(hills, Z_HILLS_REAL))

    // --- grass: a real horizontal ground that materialises with the flowers --
    const originU = 0.5 + CLUSTER.x / 240
    const originV = (CLUSTER.z - (-40 - 45)) / 90
    L.push({
      name: "ground",
      tex: this.tex("ground"),
      w: 240,
      h: 90,
      pos: new vec3(0, 0.3, -40),
      horizontal: true,
      sortZ: -79,
      outline: new vec4(0.5, 0.55, 77, 2.2),
      reveal: {
        start: T_FLOWERS + 0.12,
        dur: 1.7,
        origin: new vec2(originU, originV),
        spread: 0.6,
        cells: new vec2(46, 16),
        edge: 0.2,
        ghost: 0.12,
        grain: 0.35,
        pale: 0.25,
        power: 0.8,
      },
    })

    // --- free bees: independent positions in 3D -----------------------------
    const bees: [string, number[], number, number, boolean][] = [
      ["bee_big", [10, 158, 124, 267], -14, 0, false],
      ["bee_top", [33, 2, 80, 44], -62, 0, false],
      ["bee_top_right", [281, 16, 352, 78], -48, 0, false],
      ["bee_small_right", [313, 227, 354, 257], -70, 0, false],
      ["bee_right_edge", [398, 133, 447, 182], -40, 0, false],
      ["bee_top", [33, 2, 80, 44], -74, -430, true],
      ["bee_top_right", [281, 16, 352, 78], -66, 430, true],
      ["bee_small_right", [313, 227, 354, 257], -72, -300, true],
    ]
    bees.forEach(([n, b, z, dx, flip], i) => {
      const cx = (b[0] + b[2]) / 2 + dx
      const delay = 0.3 + 0.25 * clamp01((600 - cx) / 1400)
      const l = this.projectedRect(n, this.tex(n), b[0] + dx, b[1], b[2] + dx, b[3], z, back(T_BACKDROP + delay, 0.5, 0.5, 5, 5))
      l.reveal.dur = 0.35
      l.outline = new vec4(0, 0.2, 30 + i, 0)
      if (flip) this.flip(l)
      L.push(l)
    })

    // --- figure + the bees painted against him ------------------------------
    const figReveal = (start: number): Reveal => ({
      start,
      dur: 0.35,
      origin: new vec2(0.5, 1.0),
      spread: 0.5,
      cells: new vec2(6, 18),
      edge: 0.15,
      ghost: 0.12,
      grain: 0.7,
      pale: 0.7,
    })
    L.push(this.pushBack(this.figureRect("figure", this.tex("figure"), 165, 82, 282, 447, Z_FIG_REF, figReveal(T_FIGURE)), Z_FIG))
    L.push(this.pushBack(this.figureRect("bee_elbow", this.tex("bee_elbow"), 148, 158, 197, 217, Z_FIG_REF, figReveal(T_FIGURE + 0.12)), Z_FIG + 1.5))
    L.push(this.pushBack(this.figureRect("bee_hip", this.tex("bee_hip"), 261, 226, 310, 296, Z_FIG_REF, figReveal(T_FIGURE + 0.18)), Z_FIG + 1.5))

    // draw order: far -> near, with the two flower meshes slotted in
    const key = (l: Layer) => (l.sortZ !== undefined ? l.sortZ : l.pos.z)
    L.sort((a, b) => key(a) - key(b))
    let order = 0
    let backDone = false
    let frontDone = false
    for (const l of L) {
      if (!backDone && key(l) > -78.5) {
        this.buildFieldMesh(true, order++)
        backDone = true
      }
      this.spawn(l, order++)
      if (!frontDone && l.name === "figure") {
        this.buildFieldMesh(false, order++)
        frontDone = true
      }
    }
    print(`[FlowerBoy] built ${L.length} layers + ${this.flowers[0].length + this.flowers[1].length} flowers`)
  }

  // ===========================================================================
  // Sunflower field: individual heads from the cover, placed in 3D
  // ===========================================================================
  private flowers: Flower[][] = [[], []]
  private fieldMB: MeshBuilder[] = []
  private fieldPass: any[] = []
  private fieldGrown = false

  private placeFlowers() {
    seedState = 4242
    const all: Flower[] = []
    const heads = FLOWER_SPRITES.filter((sp) => sp[8] === 0)
    const tufts = FLOWER_SPRITES.filter((sp) => sp[8] === 1)
    const occupied: vec2[] = []

    // reveal threshold: grows outward from the release point; low-frequency "clump" noise makes
    // clusters arrive together, a little per-plant jitter keeps it from being a clean ring
    const threshold = (x: number, z: number) => {
      const d = Math.sqrt(Math.pow((x - CLUSTER.x) / FIELD_RX, 2) + Math.pow((z - CLUSTER.z) / (FIELD_RZ * 0.8), 2))
      const clump = 0.5 + 0.5 * Math.sin(x * 0.085 + 1.7) * Math.cos(z * 0.11 - 0.6)
      return clamp01(0.78 * Math.min(1, d / 1.05) + 0.16 * clump + 0.08 * rnd()) * 0.95 + 0.01
    }
    // orientation: faces the launch eye, with natural variation in turn, nod and lean
    const orient = (base: vec3, centreH: number, yawJ: number, nodJ: number, rollJ: number) => {
      let toEye = EYE.sub(base.add(new vec3(0, centreH, 0))).normalize()
      toEye = quat.angleAxis((rnd() - 0.5) * yawJ, vec3.up()).multiplyVec3(toEye)
      let right = vec3.up().cross(toEye).normalize()
      toEye = quat.angleAxis((rnd() - 0.5) * nodJ, right).multiplyVec3(toEye)
      right = vec3.up().cross(toEye).normalize()
      let up = toEye.cross(right).normalize()
      const roll = quat.angleAxis((rnd() - 0.5) * rollJ, toEye)
      right = roll.multiplyVec3(right)
      up = roll.multiplyVec3(up)
      return { right, up }
    }
    const inField = (x: number, z: number) => {
      const ang = Math.atan2((z - FIELD_CZ) / FIELD_RZ, x / FIELD_RX)
      const rim = 1 + 0.16 * Math.sin(3 * ang + 1.3) + 0.1 * Math.sin(5 * ang + 0.4) + 0.06 * Math.sin(9 * ang + 2.1)
      return (Math.pow(x / FIELD_RX, 2) + Math.pow((z - FIELD_CZ) / FIELD_RZ, 2)) / (rim * rim)
    }

    const addHead = (x: number, z: number, minGap: number, force = false) => {
      if (Math.abs(x) < 5.5 && Math.abs(z - Z_FIG) < 2.2) return // the figure's own footprint
      for (const o of occupied) {
        const dx = o.x - x
        const dz = o.y - z
        if (dx * dx + dz * dz < minGap * minGap) return
      }
      occupied.push(new vec2(x, z))
      const sp = heads[Math.floor(rnd() * heads.length)]
      // further back -> slightly smaller heads (as in the cover), plus natural size variation
      const back = clamp01((FIELD_CZ - z) / FIELD_RZ + 0.5)
      const R = (2.3 + rnd() * 1.1) * (1 - 0.22 * back)
      const lift = force ? 1.5 + rnd() * 3 : rnd() * rnd() * 7 // mostly low, a few tall stems
      const base = new vec3(x, lift, z)
      const o = orient(base, sp[6] * R, 0.9, 0.45, 0.4)
      all.push({ base, right: o.right, up: o.up, w: sp[4] * R, h: sp[5] * R, uv: [sp[0], sp[1], sp[2], sp[3]], thr: threshold(x, z), win: 0.09 + rnd() * 0.12 })
    }
    const addTuft = (x: number, z: number) => {
      const sp = tufts[Math.floor(rnd() * tufts.length)]
      const R = 2.6 + rnd() * 1.8 // half width, cm
      const base = new vec3(x, 0, z)
      const o = orient(base, 1, 0.8, 0.1, 0.15)
      all.push({ base, right: o.right, up: o.up, w: sp[4] * R, h: sp[5] * R * (0.8 + rnd() * 0.6), uv: [sp[0], sp[1], sp[2], sp[3]], thr: threshold(x, z) * 0.97, win: 0.12 + rnd() * 0.12 })
    }

    // a tight cluster around the figure's legs so he stands IN the field
    for (let i = 0; i < 60 && occupied.length < 9; i++) addHead((rnd() - 0.5) * 18, Z_FIG + 1.5 + rnd() * 6, 4.0, true)
    // heads: irregular outline, thinning towards the rim, clustered (gaps show grass)
    let nHeads = occupied.length
    for (let i = 0; i < 20000 && nHeads < N_FLOWERS; i++) {
      const x = (rnd() * 2 - 1) * FIELD_RX * 1.3
      const z = FIELD_CZ + (rnd() * 2 - 1) * FIELD_RZ * 1.3
      const e = inField(x, z)
      if (e > 1) continue
      const clusterField = 0.55 + 0.45 * Math.sin(x * 0.13 + 0.4) * Math.sin(z * 0.21 + 1.1)
      if (rnd() > (1 - 0.85 * e * e) * clusterField) continue
      const before = occupied.length
      addHead(x, z, 4.2)
      if (occupied.length > before) nHeads++
    }
    // grass tufts everywhere in the field, also slightly beyond the heads (grass reaches further)
    for (let i = 0, n = 0; i < 20000 && n < N_TUFTS; i++) {
      const x = (rnd() * 2 - 1) * FIELD_RX * 1.4
      const z = FIELD_CZ + (rnd() * 2 - 1) * FIELD_RZ * 1.4
      if (inField(x, z) > 1.18) continue
      addTuft(x, z)
      n++
    }
    // the first plant to appear is a head right at the release point
    let best = -1
    for (let i = 0; i < all.length; i++) {
      if (all[i].h < all[i].w * 0.8) continue // skip tufts
      const a = all[i].base
      if (best < 0 || Math.abs(a.x - CLUSTER.x) + Math.abs(a.z - CLUSTER.z) < Math.abs(all[best].base.x - CLUSTER.x) + Math.abs(all[best].base.z - CLUSTER.z)) best = i
    }
    if (best >= 0) all[best].thr = 0.0
    for (const f of all) this.flowers[f.base.z < Z_FIG ? 0 : 1].push(f)
    // far -> near inside each mesh (alpha blending)
    for (const list of this.flowers) list.sort((a, b) => EYE.distance(b.base) - EYE.distance(a.base))
  }

  private buildFieldMesh(isBack: boolean, order: number) {
    if (this.flowers[0].length + this.flowers[1].length === 0) this.placeFlowers()
    const list = this.flowers[isBack ? 0 : 1]
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
      { name: "texture1", components: 2 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const idx: number[] = []
    for (let i = 0; i < list.length; i++) {
      const a = i * 4
      idx.push(a, a + 1, a + 2, a, a + 2, a + 3)
    }
    mb.appendVerticesInterleaved(this.flowerVerts(list, 1))
    mb.appendIndices(idx)
    mb.updateMesh()
    const so = global.scene.createSceneObject(isBack ? "FlowersBack" : "FlowersFront")
    so.setParent(this.root)
    const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = mb.getMesh()
    const m = this.revealMat.clone()
    const pass: any = m.mainPass
    pass.baseTex = this.tex("flowers_atlas")
    // sunflowers are drawn smaller on screen than their texels: sample the atlas mipmaps (trilinear)
    // so they stay clean instead of aliasing / looking pixelated on device
    try {
      pass.samplers.baseTex.filtering = FilteringMode.Trilinear
    } catch (e) {
      print("[FlowerBoy] could not set trilinear filtering on the flower atlas: " + e)
    }
    pass.noiseParams = new vec4(160, 40, 0.1, 0.1)
    pass.edgeParams = new vec4(0, 0.2, 0, 0)
    pass.tintColor = new vec4(1, 1, 1, 1)
    pass.modeParams = new vec4(2, 0, 0.95, 0.8)
    pass.revealParams = new vec4(0, 0, 0, 0)
    rmv.mainMaterial = m
    rmv.setRenderOrder(order)
    this.fieldMB.push(mb)
    this.fieldPass.push(pass)
    this.fieldMBList.push(list)
  }
  private fieldMBList: Flower[][] = []

  /** Quad vertices for a flower list; P = field progress (growth), 1 = fully grown. */
  private flowerVerts(list: Flower[], P: number): number[] {
    const v: number[] = []
    for (const f of list) {
      // each flower grows up out of the ground as the reveal passes it
      const g = P >= 1 ? 1 : 0.55 + 0.45 * easeOut((P - f.thr) / f.win)
      const s = P > f.thr || P >= 1 ? g : 0
      const w = f.w * s * 0.5
      const h = f.h * s
      const b = f.base.add(new vec3(0, -(1 - s) * 1.2, 0))
      const r = f.right.uniformScale(w)
      const u = f.up.uniformScale(h)
      const p0 = b.sub(r)
      const p1 = b.add(r)
      const p2 = b.add(r).add(u)
      const p3 = b.sub(r).add(u)
      v.push(p0.x, p0.y, p0.z, f.uv[0], f.uv[1], f.thr, 0)
      v.push(p1.x, p1.y, p1.z, f.uv[2], f.uv[1], f.thr, 0)
      v.push(p2.x, p2.y, p2.z, f.uv[2], f.uv[3], f.thr, 1)
      v.push(p3.x, p3.y, p3.z, f.uv[0], f.uv[3], f.thr, 1)
    }
    return v
  }

  private updateField(t: number) {
    const P = t < 0 ? 0 : fieldProgress(t)
    for (const pass of this.fieldPass) pass.revealParams = new vec4(P, 0, 0, 0)
    const growing = P > 0 && P < 1
    if (growing || (P >= 1 && !this.fieldGrown) || (P === 0 && this.fieldGrown)) {
      for (let i = 0; i < this.fieldMB.length; i++) {
        const mb = this.fieldMB[i]
        mb.eraseVertices(0, mb.getVerticesCount())
        mb.appendVerticesInterleaved(this.flowerVerts(this.fieldMBList[i], P))
        mb.updateMesh()
      }
      this.fieldGrown = P >= 1
    }
  }

  /**
   * Move a layer to depth zNew along the ray from the design eye, scaling it so it covers
   * exactly the same part of the view from the launch position. From there the composition is
   * unchanged; when the head moves, the layer shows the parallax of its real distance.
   */
  private pushBack(l: Layer, zNew: number): Layer {
    const f = (EYE.z - zNew) / (EYE.z - l.pos.z)
    const p = EYE.add(l.pos.sub(EYE).uniformScale(f))
    l.pos = p // p.z == zNew by construction
    l.w *= f
    l.h *= f
    if (l.zTilt) l.zTilt *= f
    l.concave = (l.concave ?? CONCAVE) / f
    return l
  }

  private backdropRect(name: string, tex: Texture, u0: number, v0: number, u1: number, v1: number, z: number, outline: vec4, reveal: Reveal): Layer {
    const w = (u1 - u0) * KB
    const h = (v1 - v0) * KB
    const cx = ((u0 + u1) / 2 - COVER_CX) * KB
    const cy = BACK_BASE_Y + (352 - (v0 + v1) / 2) * KB
    return { name, tex, w, h, pos: new vec3(cx, cy, z + curveZ(cx)), curve: true, outline, reveal }
  }

  /** Anchored to its cover position on the backdrop as seen from EYE, slid along the eye ray to depth z. */
  private projectedRect(name: string, tex: Texture, u0: number, v0: number, u1: number, v1: number, z: number, reveal: Reveal): Layer {
    const b = this.backdropRect(name, tex, u0, v0, u1, v1, Z_CLOUDS, new vec4(0, 0, 0, 0), reveal)
    const f = (EYE.z - z) / (EYE.z - Z_CLOUDS)
    const p = EYE.add(b.pos.sub(EYE).uniformScale(f))
    return { name, tex, w: b.w * f, h: b.h * f, pos: new vec3(p.x, p.y, z + curveZ(p.x)), outline: b.outline, reveal }
  }

  private figureRect(name: string, tex: Texture, u0: number, v0: number, u1: number, v1: number, z: number, reveal: Reveal): Layer {
    const w = (u1 - u0) * K_FIG
    const h = (v1 - v0) * K_FIG
    const cx = ((u0 + u1) / 2 - COVER_CX) * K_FIG
    const cy = (FIG_FEET_V - (v0 + v1) / 2) * K_FIG
    return { name, tex, w, h, pos: new vec3(cx, cy, z), outline: new vec4(0, 0.2, 0, 0), reveal }
  }

  private flip(l: Layer) {
    const a = l.u0 ?? 0
    const b = l.u1 ?? 1
    l.u0 = b
    l.u1 = a
  }

  private spawn(l: Layer, order: number) {
    const so = global.scene.createSceneObject(l.name)
    so.setParent(this.root)
    so.getTransform().setLocalPosition(l.pos)
    const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = l.horizontal ? this.groundMesh(l.w, l.h) : this.grid(l.w, l.h, l.u0 ?? 0, l.u1 ?? 1, l.curve ? l.pos.x : NaN, l.zTilt ?? 0, l.concave ?? CONCAVE, l.vTop ?? 1)
    const m = this.revealMat.clone()
    const pass: any = m.mainPass
    pass.baseTex = l.tex
    pass.noiseParams = new vec4(l.reveal.cells.x, l.reveal.cells.y, l.reveal.edge, l.reveal.ghost)
    pass.edgeParams = l.outline
    pass.tintColor = new vec4(1, 1, 1, 1)
    pass.modeParams = new vec4(0, l.reveal.grain, l.reveal.pale ? 0.95 : 1.0, l.reveal.pale ?? 0)
    pass.revealParams = new vec4(0, 0.5, 0.5, 0)
    l.pass = pass
    rmv.mainMaterial = m
    rmv.setRenderOrder(order)
  }

  /** Flat ground grid in the XZ plane (u along x, v from back (0) to front (1)). */
  private groundMesh(w: number, d: number): RenderMesh {
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
      { name: "texture1", components: 2 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const sx = 24
    const sz = 8
    const v: number[] = []
    for (let j = 0; j <= sz; j++) {
      for (let i = 0; i <= sx; i++) {
        const s = i / sx
        const t = j / sz
        v.push(-w / 2 + w * s, 0, -d / 2 + d * t, s, t, s, t)
      }
    }
    const idx: number[] = []
    for (let j = 0; j < sz; j++) {
      for (let i = 0; i < sx; i++) {
        const a = j * (sx + 1) + i
        idx.push(a, a + 1, a + sx + 2, a, a + sx + 2, a + sx + 1)
      }
    }
    mb.appendVerticesInterleaved(v)
    mb.appendIndices(idx)
    mb.updateMesh()
    return mb.getMesh()
  }

  /** Subdivided quad. cx = layer centre x for the concave wrap (NaN = flat); zTilt pushes the top edge back. */
  private grid(w: number, h: number, u0: number, u1: number, cx: number, zTilt: number, conc: number, vTop: number): RenderMesh {
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
      { name: "texture1", components: 2 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const segX = isNaN(cx) ? 1 : Math.max(2, Math.ceil(w / 6))
    const segY = zTilt !== 0 ? 6 : 1
    const v: number[] = []
    for (let j = 0; j <= segY; j++) {
      const tv = j / segY
      for (let i = 0; i <= segX; i++) {
        const s = i / segX
        const x = -w / 2 + w * s
        const z = (isNaN(cx) ? 0 : conc * ((cx + x) * (cx + x) - cx * cx)) - zTilt * tv * tv
        v.push(x, -h / 2 + h * tv, z, u0 + (u1 - u0) * s, tv * vTop, s, tv)
      }
    }
    const idx: number[] = []
    for (let j = 0; j < segY; j++) {
      for (let i = 0; i < segX; i++) {
        const a = j * (segX + 1) + i
        idx.push(a, a + 1, a + segX + 2, a, a + segX + 2, a + segX + 1)
      }
    }
    mb.appendVerticesInterleaved(v)
    mb.appendIndices(idx)
    mb.updateMesh()
    return mb.getMesh()
  }

  // ===========================================================================
  // Particles (cover-coloured specks)
  // ===========================================================================
  private buildParticles() {
    seedState = 777
    for (let i = 0; i < 520; i++) {
      // uniform in a sphere, radius 7 cm
      let d: vec3
      do {
        d = new vec3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1)
      } while (d.length > 1)
      const dir = new vec3(rnd() * 2 - 1, rnd() * 0.9 - 0.15, (rnd() * 2 - 1) * 0.6).normalize()
      const reach = 0.35 + rnd() * 0.65
      this.clusterPs.push({
        uv: new vec2(rnd(), rnd()),
        offs: d.uniformScale(7),
        burst: new vec3(dir.x * 70 * reach, Math.abs(dir.y) * 55 * reach + 10 * rnd(), dir.z * 32 * reach),
        size: 0.8 + rnd() * 0.6,
        fadeAt: 1.15 + rnd() * 0.45,
        phase: rnd() * 6.283,
      })
    }
    for (let i = 0; i < 420; i++) {
      const x = (rnd() * 2 - 1) * 120
      this.sparklePs.push({
        uv: new vec2(rnd(), 0.45 + rnd() * 0.55), // sky / cloud colours of the cover
        offs: new vec3(x, 14 + rnd() * 42, -120 - rnd() * 50),
        burst: new vec3((rnd() * 2 - 1) * 3, (rnd() * 2 - 1) * 3, 4 + rnd() * 6),
        size: 0.7 + rnd() * 0.7,
        fadeAt: 0.25 * clamp01((120 - x) / 240) + rnd() * 0.15, // right side first
        phase: rnd() * 6.283,
      })
    }
    this.clusterMB = this.particleMesh(this.clusterPs.length)
    this.clusterObj = this.particleObject("ParticleCluster", this.clusterMB, 1000)
    this.sparkleMB = this.particleMesh(this.sparklePs.length)
    this.sparkleObj = this.particleObject("ParticleSparkle", this.sparkleMB, 999)
  }

  private particleMesh(n: number): MeshBuilder {
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
      { name: "texture1", components: 2 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const v: number[] = []
    const idx: number[] = []
    for (let i = 0; i < n; i++) {
      v.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1)
      const a = i * 4
      idx.push(a, a + 1, a + 2, a, a + 2, a + 3)
    }
    mb.appendVerticesInterleaved(v)
    mb.appendIndices(idx)
    mb.updateMesh()
    return mb
  }

  private particleObject(name: string, mb: MeshBuilder, order: number): SceneObject {
    const so = global.scene.createSceneObject(name)
    so.setParent(this.root)
    const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = mb.getMesh()
    const m = this.particleMat.clone()
    const pass: any = m.mainPass
    pass.baseTex = this.coverTex
    pass.modeParams = new vec4(1, 0, 1, 0)
    pass.tintColor = new vec4(1.15, 1.15, 1.15, 1)
    pass.revealParams = new vec4(1, 0.5, 0.5, 0)
    pass.noiseParams = new vec4(1, 1, 0.1, 0.1)
    pass.edgeParams = new vec4(0, 0.2, 0, 0)
    rmv.mainMaterial = m
    rmv.setRenderOrder(order)
    so.enabled = false
    return so
  }

  private writeParticles(mb: MeshBuilder, ps: Particle[], posOf: (p: Particle, i: number) => vec3 | null, sizeOf: (p: Particle) => number) {
    const v: number[] = []
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i]
      const c = posOf(p, i)
      let s = c ? sizeOf(p) * 0.5 : 0
      const x = c ? c.x : 0
      const y = c ? c.y : 0
      const z = c ? c.z : 0
      const u = p.uv.x
      const w = p.uv.y
      v.push(x - s, y - s, z, u, w, 0, 0, x + s, y - s, z, u, w, 1, 0, x + s, y + s, z, u, w, 1, 1, x - s, y + s, z, u, w, 0, 1)
    }
    mb.eraseVertices(0, mb.getVerticesCount())
    mb.appendVerticesInterleaved(v)
    mb.updateMesh()
  }

  private updateCluster(t: number) {
    const on = t >= 0 && t < 1.7
    this.clusterObj.enabled = on
    if (!on) return
    const swirl = t * 2.2
    this.writeParticles(
      this.clusterMB,
      this.clusterPs,
      (p) => {
        if (t > p.fadeAt + 0.15) return null
        // churning compact cluster
        const a = swirl + p.phase * 0.15
        const ca = Math.cos(a)
        const sa = Math.sin(a)
        let o = new vec3(p.offs.x * ca - p.offs.z * sa, p.offs.y, p.offs.x * sa + p.offs.z * ca)
        // converge into the cluster
        o = o.uniformScale(1 + 1.6 * (1 - easeOut(t / 0.3)))
        // flatten / widen before the burst
        const k = easeOut((t - T_RELEASE) / 0.2)
        o = new vec3(o.x * (1 + 0.7 * k), o.y * (1 - 0.2 * k), o.z * (1 + 0.3 * k))
        // burst into dust
        const b = easeOut((t - (T_RELEASE + 0.2)) / 0.75)
        return CLUSTER.add(o).add(p.burst.uniformScale(b))
      },
      (p) => {
        const grow = easeOut(t / 0.25)
        const shrink = 1 - 0.65 * easeOut((t - (T_RELEASE + 0.2)) / 0.6)
        const twinkle = t > T_RELEASE + 0.3 ? 0.55 + 0.45 * Math.sin(t * 40 + p.phase * 7) : 1
        const fade = 1 - clamp01((t - p.fadeAt) / 0.15)
        return p.size * grow * shrink * twinkle * fade
      }
    )
  }

  private updateSparkle(t: number) {
    const local = t - T_SPARKLE
    const on = t >= 0 && local >= 0 && local < 1.2
    this.sparkleObj.enabled = on
    if (!on) return
    this.writeParticles(
      this.sparkleMB,
      this.sparklePs,
      (p) => {
        const s = local - p.fadeAt
        if (s < 0 || s > 0.75) return null
        return p.offs.add(p.burst.uniformScale(easeOut(s / 0.75)))
      },
      (p) => {
        const s = local - p.fadeAt
        const env = Math.sin(Math.PI * clamp01(s / 0.75))
        return p.size * env * (0.6 + 0.4 * Math.sin(local * 45 + p.phase * 5))
      }
    )
  }

  // ---------------------------------------------------------------------------
  private texCache: { [k: string]: Texture } = {}
  private tex(n: string): Texture {
    if (!this.texCache[n]) this.texCache[n] = TEXTURES[n]()
    return this.texCache[n]
  }
}

const TEXTURES: { [k: string]: () => Texture } = {
  sky: () => requireAsset("../Textures/sky.png") as Texture,
  hills: () => requireAsset("../Textures/hills.png") as Texture,
  figure: () => requireAsset("../Textures/figure.png") as Texture,
  cloud_a: () => requireAsset("../Textures/cloud_a.png") as Texture,
  cloud_b: () => requireAsset("../Textures/cloud_b.png") as Texture,
  cloud_c: () => requireAsset("../Textures/cloud_c.png") as Texture,
  bee_big: () => requireAsset("../Textures/bee_big.png") as Texture,
  bee_top: () => requireAsset("../Textures/bee_top.png") as Texture,
  bee_top_right: () => requireAsset("../Textures/bee_top_right.png") as Texture,
  bee_small_right: () => requireAsset("../Textures/bee_small_right.png") as Texture,
  bee_right_edge: () => requireAsset("../Textures/bee_right_edge.png") as Texture,
  bee_elbow: () => requireAsset("../Textures/bee_elbow.png") as Texture,
  bee_hip: () => requireAsset("../Textures/bee_hip.png") as Texture,
  ground: () => requireAsset("../Textures/ground.png") as Texture,
  flowers_atlas: () => requireAsset("../Textures/flowers_atlas.png") as Texture,
}
