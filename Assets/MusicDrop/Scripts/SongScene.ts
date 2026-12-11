/**
 * The song as a scene of album-art pixels around the wearer, and the same pixels as the orb.
 *
 * In front, a mosaic: a grid of square pixels that together show the cover, big, a step
 * away. Around it, loose pixels in the cover's colours fill the room. Every pixel takes
 * its colour from one point of the cover (all four corners of its square share one
 * texture coordinate), so the album art colours the scene with no pixel reading.
 *
 * One value drives it all: collapse, from 0 (scene open) to 1 (every pixel packed into
 * the orb at orbCenter). Pixels leave on a staggered, swirling path, so the scene streams
 * into the hand. The animation follows the song's progress (the mosaic fills in left to
 * right as it plays) and breathes while it plays; the audio itself stays on the phone.
 *
 * All pixels are one mesh in world space, rewritten each frame while shown; its object
 * stays at the world origin.
 */
import {Config} from "./Config"
import {unlitMaterial} from "./Visuals"

const FLOATS_PER_PIXEL = 20 // 4 corners x (position 3 + uv 2)
const SWIRL_CM = 22
const BOB_CM = 1.4

export class SongScene {
  readonly object: SceneObject
  /** 0 = scene open, 1 = all pixels in the orb. */
  collapse = 0
  orbCenter = vec3.zero()
  /** The orb's size: 1 normal, 0 gone (sunk into a phone, flown into another). */
  orbScale = 1
  /** Song progress, 0 to 1, and whether it is playing. */
  progress = 0
  playing = true

  private readonly n: number
  private readonly mosaic: number
  private readonly local: Float32Array // per pixel: direction from the wearer, before turning to face them (x, y, z)
  private readonly radius: Float32Array
  private readonly home: Float32Array // world position, set by recenter()
  private readonly slot: Float32Array // place in the orb, inside a unit ball
  private readonly uv: Float32Array
  private readonly size: Float32Array // cm in the scene
  private readonly delay: Float32Array // 0..0.45: when, in the collapse, the pixel leaves
  private readonly phase: Float32Array
  private readonly swirl: Float32Array // unit sideways direction of the pixel's arc
  private readonly verts: number[]
  private readonly builder: MeshBuilder
  readonly material: Material
  private clock = 0
  private tween: {from: number; to: number; t: number; dur: number; done?: () => void} | null = null

  constructor(art: Texture) {
    const cols = Config.MOSAIC_COLS
    const rows = Config.MOSAIC_ROWS
    this.mosaic = cols * rows
    const n = this.mosaic + Config.SCATTER_PIXELS
    this.n = n
    this.local = new Float32Array(n * 3)
    this.radius = new Float32Array(n)
    this.home = new Float32Array(n * 3)
    this.slot = new Float32Array(n * 3)
    this.uv = new Float32Array(n * 2)
    this.size = new Float32Array(n)
    this.delay = new Float32Array(n)
    this.phase = new Float32Array(n)
    this.swirl = new Float32Array(n * 3)
    const D2R = Math.PI / 180

    const span = Config.MOSAIC_SPAN_DEG
    const tall = Config.MOSAIC_HEIGHT_DEG
    const cell = (span / cols) * D2R
    let i = 0
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++, i++) {
        const az = (-span / 2 + ((c + 0.5) / cols) * span) * D2R
        const el = (Config.MOSAIC_CENTER_UP_DEG - tall / 2 + ((r + 0.5) / rows) * tall) * D2R
        this.setLocal(i, az, el)
        this.radius[i] = Config.SCENE_NEAR_CM + Math.random() * 10
        this.uv[i * 2] = (c + 0.5) / cols
        this.uv[i * 2 + 1] = (r + 0.5) / rows
        this.size[i] = cell * this.radius[i] * Config.PIXEL_FILL
      }
    }
    for (; i < n; i++) {
      const az = (Math.random() * 2 - 1) * Math.PI
      const el = (-40 + Math.random() * 110) * D2R
      this.setLocal(i, az, el)
      this.radius[i] = Config.SCENE_NEAR_CM + 30 + Math.random() * (Config.SCENE_FAR_CM - Config.SCENE_NEAR_CM - 30)
      this.uv[i * 2] = Math.random()
      this.uv[i * 2 + 1] = Math.random()
      this.size[i] = 3 + Math.random() * 5
    }
    for (let k = 0; k < n; k++) {
      // A point in the unit ball, most of them near its surface: the orb reads as a shell of pixels.
      let x = 0
      let y = 0
      let z = 0
      let d = 0
      do {
        x = Math.random() * 2 - 1
        y = Math.random() * 2 - 1
        z = Math.random() * 2 - 1
        d = x * x + y * y + z * z
      } while (d > 1 || d < 0.0001)
      const len = Math.sqrt(d)
      const r = Math.pow(Math.random(), 0.25)
      this.slot[k * 3] = (x / len) * r
      this.slot[k * 3 + 1] = (y / len) * r
      this.slot[k * 3 + 2] = (z / len) * r
      this.delay[k] = Math.random() * 0.45
      this.phase[k] = Math.random() * Math.PI * 2
      const sx = Math.random() * 2 - 1
      const sy = Math.random() * 2 - 1
      const sz = Math.random() * 2 - 1
      const sl = Math.max(0.001, Math.sqrt(sx * sx + sy * sy + sz * sz))
      this.swirl[k * 3] = sx / sl
      this.swirl[k * 3 + 1] = sy / sl
      this.swirl[k * 3 + 2] = sz / sl
    }

    this.object = global.scene.createSceneObject("MusicDropPixels")
    this.material = unlitMaterial(art, false)
    const b = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
    ])
    b.topology = MeshTopology.Triangles
    b.indexType = MeshIndexType.UInt16
    this.verts = new Array<number>(n * FLOATS_PER_PIXEL).fill(0)
    const idx: number[] = []
    for (let k = 0; k < n; k++) {
      const a = k * 4
      idx.push(a, a + 1, a + 2, a, a + 2, a + 3)
    }
    b.appendVerticesInterleaved(this.verts)
    b.appendIndices(idx)
    b.updateMesh()
    this.builder = b
    const visual = this.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    visual.mesh = b.getMesh()
    visual.mainMaterial = this.material
    print(`[MusicDrop] scene: ${n} pixels (${this.mosaic} in the cover mosaic)`)
  }

  private setLocal(i: number, az: number, el: number): void {
    // Facing -Z; azimuth to the right, elevation up.
    this.local[i * 3] = Math.sin(az) * Math.cos(el)
    this.local[i * 3 + 1] = Math.sin(el)
    this.local[i * 3 + 2] = -Math.cos(az) * Math.cos(el)
  }

  set art(tex: Texture) {
    if (tex && this.material.mainPass.baseTex !== tex) this.material.mainPass.baseTex = tex
  }

  /** Where the scene was last laid out, and its flat heading (for following the wearer). */
  anchorEye = vec3.zero()
  heading = new vec3(0, 0, -1)

  /** Lays the scene out around `eye`, the mosaic in the direction `forward` (only its heading counts). */
  recenter(eye: vec3, forward: vec3): void {
    let fx = forward.x
    let fz = forward.z
    const fl = Math.sqrt(fx * fx + fz * fz)
    if (fl < 0.001) {
      fx = 0
      fz = -1
    } else {
      fx /= fl
      fz /= fl
    }
    this.anchorEye = eye
    this.heading = new vec3(fx, 0, fz)
    // right = (-fz, 0, fx); local -Z is forward.
    for (let i = 0; i < this.n; i++) {
      const lx = this.local[i * 3]
      const ly = this.local[i * 3 + 1]
      const lz = this.local[i * 3 + 2]
      const r = this.radius[i]
      this.home[i * 3] = eye.x + (-fz * lx + fx * -lz) * r
      this.home[i * 3 + 1] = eye.y + ly * r
      this.home[i * 3 + 2] = eye.z + (fx * lx + fz * -lz) * r
    }
  }

  /** Eases collapse to `to` over `seconds`; then calls `done`. Setting collapse directly cancels it. */
  animateTo(to: number, seconds: number, done?: () => void): void {
    this.tween = {from: this.collapse, to, t: 0, dur: Math.max(0.01, seconds), done}
  }

  stopAnimation(): void {
    this.tween = null
  }

  get animating(): boolean {
    return this.tween !== null
  }

  update(dt: number, camera: Transform): void {
    this.clock += dt
    if (this.tween) {
      const tw = this.tween
      tw.t += dt
      const k = Math.min(1, tw.t / tw.dur)
      const e = k * k * (3 - 2 * k)
      this.collapse = tw.from + (tw.to - tw.from) * e
      if (k >= 1) {
        this.tween = null
        if (tw.done) tw.done()
      }
    }
    const hidden = this.collapse >= 0.999 && this.orbScale <= 0.001
    this.object.enabled = !hidden
    if (hidden) return

    const rot = camera.getWorldRotation()
    const right = rot.multiplyVec3(new vec3(1, 0, 0))
    const up = rot.multiplyVec3(new vec3(0, 1, 0))
    const rx = right.x
    const ry = right.y
    const rz = right.z
    const ux = up.x
    const uy = up.y
    const uz = up.z
    const t = this.clock
    const spin = t * 0.9
    const cs = Math.cos(spin)
    const sn = Math.sin(spin)
    const orbR = Config.ORB_RADIUS_CM * this.orbScale * (1 + 0.05 * Math.sin(t * 3.1))
    const orbPx = Config.ORB_PIXEL_CM * Math.min(1, this.orbScale * 1.5)
    const ox = this.orbCenter.x
    const oy = this.orbCenter.y
    const oz = this.orbCenter.z
    const c = this.collapse
    const breathe = this.playing ? 1 + 0.05 * Math.sin(t * Math.PI) : 0.92
    const prog = this.progress
    const v = this.verts

    for (let i = 0; i < this.n; i++) {
      const d = this.delay[i]
      let k = (c - d) / (1 - d)
      k = k < 0 ? 0 : k > 1 ? 1 : k
      const e = k * k * (3 - 2 * k)
      const h3 = i * 3
      const bob = Math.sin(t * 1.3 + this.phase[i]) * BOB_CM * (1 - e)
      const hx = this.home[h3]
      const hy = this.home[h3 + 1] + bob
      const hz = this.home[h3 + 2]
      const sx = this.slot[h3]
      const sy = this.slot[h3 + 1]
      const sz = this.slot[h3 + 2]
      const tx = ox + (sx * cs - sz * sn) * orbR
      const ty = oy + sy * orbR
      const tz = oz + (sx * sn + sz * cs) * orbR
      const arc = e * (1 - e) * 4 * SWIRL_CM
      const px = hx + (tx - hx) * e + this.swirl[h3] * arc
      const py = hy + (ty - hy) * e + this.swirl[h3 + 1] * arc
      const pz = hz + (tz - hz) * e + this.swirl[h3 + 2] * arc
      const u = this.uv[i * 2]
      const vv = this.uv[i * 2 + 1]
      // The mosaic fills in as the song plays: the part already played is full size.
      const played = i < this.mosaic ? (u <= prog ? 1 : 0.8) : 1
      const s = (this.size[i] * played * breathe * (1 - e) + orbPx * e) * 0.5
      const ax = rx * s
      const ay = ry * s
      const az = rz * s
      const bx = ux * s
      const by = uy * s
      const bz = uz * s
      const o = i * FLOATS_PER_PIXEL
      v[o] = px - ax - bx
      v[o + 1] = py - ay - by
      v[o + 2] = pz - az - bz
      v[o + 3] = u
      v[o + 4] = vv
      v[o + 5] = px + ax - bx
      v[o + 6] = py + ay - by
      v[o + 7] = pz + az - bz
      v[o + 8] = u
      v[o + 9] = vv
      v[o + 10] = px + ax + bx
      v[o + 11] = py + ay + by
      v[o + 12] = pz + az + bz
      v[o + 13] = u
      v[o + 14] = vv
      v[o + 15] = px - ax + bx
      v[o + 16] = py - ay + by
      v[o + 17] = pz - az + bz
      v[o + 18] = u
      v[o + 19] = vv
    }
    const b = this.builder
    b.eraseVertices(0, b.getVerticesCount())
    b.appendVerticesInterleaved(v)
    b.updateMesh()
  }
}
