/**
 * The world of Glass Animals' "Heat Waves": the Dreamland cover stood in space, with
 * its waves set moving.
 *
 * The cover's picture has grown out to where the portal would be. There it gives
 * way to a wall three times its width, in the room's own colours and nothing else.
 * The pink waves that cross the cover run across that wall and keep flowing. Before
 * them the cover's things come back one after another, each cut out whole and each
 * at its own depth, the furthest first: the picture frame, the cloud, the computer,
 * the car, the tape, the bowl, the pool, then the head and the two titles. Each
 * pops forward out of the wall as it forms.
 *
 * It is kept clean: every piece is a thing with its own outline, nothing is a patch
 * of the room, and nothing wobbles. The waves travel; everything else only floats,
 * a little, each in its own time.
 *
 * The pictures are cut from the cover by tools/heat-waves/cut_cover.py. They are
 * drawn with Fynn's reveal material, which lets each one form out of grain.
 *
 * Its own frame: the middle of the cover's picture is the origin, +X to the
 * wearer's right, +Y up, +Z toward the wearer. Depths are in cm; everything else
 * is in cover heights, so the whole scales with the picture.
 */

/** The albums this is the world of, in small letters: part of the album's name is enough. */
export const HEAT_WAVES_ALBUMS = ["dreamland", "heat waves"]

const LOG_TAG = "[HeatWaves]"

// The way in, in seconds from the cover being let go. The picture is still flying
// out for the first of them, and thins away from 1.5 s.
const SPECKS_END_S = 1.7
const SPECKS_BURST_S = 0.8
const WALL_AT_S = 1.3
const WALL_S = 1.4
const WAVES_AT_S = 1.9
const WAVES_S = 2.0
const FORM_S = 0.6 // a thing forms out of grain over this long
const POP_S = 0.6 // and pops forward over this long
const POP_FROM = 22 // cm behind where it ends up
const POP_SMALL = 0.7 // of its size, when it starts
const SETTLED_S = 5.2

const WALL_WIDE = 3 // cover heights
const WALL_TALL = 1.25
const WALL_OUT = -45 // cm: behind the picture's plane

const WAVE_POINTS = 120
const WAVE_HALF_LENGTH = (WALL_WIDE / 2) * 0.76 // the waves die out inside the wall, short of where it melts away
const WAVE_WIDTH = 0.045 // of the cover's height: the glow, the bright line is a seventh of it
const SPECKS = 260

type Piece = {
  name: string
  on: number[] // where it is on the cover: left, bottom, right, top, from the bottom left
  x: number // where its middle stands, from the world's middle
  y: number
  out: number // cm toward the wearer
  grow: number // times its size on the cover
  at: number // s: when it pops into view
  floats: number // cm: how far it rises and sinks as it floats
}

// Back to front. To the sides they stand further out than on the cover: the world is wider than it.
const PIECES: Piece[] = [
  {name: "frame", on: [0.886, 0.604, 0.946, 0.792], x: 0.66, y: 0.2, out: -16, grow: 1.5, at: 2.2, floats: 0.7},
  {name: "cloud", on: [0.083, 0.46, 0.204, 0.516], x: -0.6, y: 0.13, out: -12, grow: 1.7, at: 2.4, floats: 1.1},
  {name: "computer", on: [0.816, 0.276, 1, 0.584], x: 0.64, y: -0.08, out: -4, grow: 1.2, at: 2.6, floats: 0.6},
  {name: "car", on: [0.211, 0.479, 0.329, 0.545], x: -0.42, y: -0.03, out: 4, grow: 1.7, at: 2.8, floats: 0.9},
  {name: "tape", on: [0.766, 0.305, 0.854, 0.49], x: 0.45, y: -0.13, out: 8, grow: 1.25, at: 3.0, floats: 0.8},
  {name: "title_top", on: [0.043, 0.771, 0.954, 0.912], x: 0, y: 0.4, out: 14, grow: 1.05, at: 4.0, floats: 0.5},
  {name: "bowl", on: [0.603, 0.297, 0.725, 0.445], x: 0.24, y: -0.14, out: 18, grow: 1.3, at: 3.2, floats: 0.9},
  {name: "pool", on: [0.183, 0.162, 0.803, 0.345], x: -0.02, y: -0.32, out: 26, grow: 1.15, at: 3.4, floats: 0.5},
  {name: "head", on: [0.35, 0.346, 0.63, 0.728], x: -0.01, y: 0.05, out: 38, grow: 1.35, at: 3.7, floats: 1.4},
  {name: "title_bottom", on: [0.228, 0.045, 0.757, 0.137], x: 0, y: -0.47, out: 52, grow: 1.05, at: 4.3, floats: 0.5},
]

type Wave = {
  height: number // from the world's middle
  out: number // cm: just before the wall, behind every thing
  swell: number
  length: number // of one wave
  speed: number // cover heights a second; below zero runs to the left
  phase: number
}

// As on the cover: lines one above the other. They run opposite ways by turns.
const WAVES: Wave[] = [
  {height: 0.31, out: -34, swell: 0.02, length: 0.62, speed: 0.2, phase: 0.4},
  {height: 0.2, out: -30, swell: 0.024, length: 0.5, speed: -0.26, phase: 2.1},
  {height: 0.09, out: -33, swell: 0.02, length: 0.44, speed: 0.3, phase: 4.0},
  {height: -0.02, out: -28, swell: 0.026, length: 0.56, speed: -0.22, phase: 1.2},
  {height: -0.12, out: -32, swell: 0.022, length: 0.48, speed: 0.27, phase: 5.3},
  {height: -0.215, out: -29, swell: 0.022, length: 0.66, speed: -0.18, phase: 3.1},
]

type Sheet = {
  builder: MeshBuilder
  data: number[]
  pass: Pass
  object: SceneObject
}

type Speck = {
  from: vec3
  burst: vec3
  size: number
  gone: number
  phase: number
}

export class HeatWaves {
  private readonly revealMat = requireAsset("../../FlowerBoySpatialReveal/Materials/FlowerBoyReveal.mat") as Material
  private readonly speckMat = requireAsset("../../FlowerBoySpatialReveal/Materials/FlowerBoyParticle.mat") as Material
  private readonly textures: {[name: string]: Texture} = {
    cover: requireAsset("../Textures/cover.jpg") as Texture,
    wall: requireAsset("../Textures/wall.png") as Texture,
    frame: requireAsset("../Textures/frame.png") as Texture,
    cloud: requireAsset("../Textures/cloud.png") as Texture,
    computer: requireAsset("../Textures/computer.png") as Texture,
    car: requireAsset("../Textures/car.png") as Texture,
    tape: requireAsset("../Textures/tape.png") as Texture,
    bowl: requireAsset("../Textures/bowl.png") as Texture,
    pool: requireAsset("../Textures/pool.png") as Texture,
    head: requireAsset("../Textures/head.png") as Texture,
    title_top: requireAsset("../Textures/title_top.png") as Texture,
    title_bottom: requireAsset("../Textures/title_bottom.png") as Texture,
    wave: requireAsset("../Textures/wave.png") as Texture,
  }

  private root: SceneObject | null = null
  private wall!: Sheet
  private readonly pieces: {sheet: Sheet; piece: Piece}[] = []
  private readonly waves: {sheet: Sheet; wave: Wave}[] = []
  private specks!: Sheet
  private readonly speckList: Speck[] = []

  private size = 100 // the cover's height in space, in cm
  private t = -1 // seconds into the way in; below zero, nothing shows

  /**
   * Stands the world where the cover's picture grows to and starts its way in.
   * `centre` is the middle of that picture and `height` its height; `out` is level
   * and of unit length, from the wearer to it.
   */
  playAt(centre: vec3, out: vec3, height: number): void {
    if (this.root === null) {
      this.build()
    }
    const root = this.root as SceneObject
    root.getTransform().setWorldPosition(centre)
    root.getTransform().setWorldRotation(quat.angleAxis(Math.atan2(-out.x, -out.z), vec3.up()))
    this.size = height
    this.t = 0
    root.enabled = true
    this.layWall()
    this.pose(0, 0)
    print(`${LOG_TAG} Opening at ${centre.toString()}, ${height.toFixed(0)} cm tall`)
  }

  /** Puts the world away. */
  reset(): void {
    this.t = -1
    if (this.root) {
      this.root.enabled = false
    }
  }

  /** To be called every frame. */
  update(dt: number): void {
    if (this.t < 0) {
      return
    }
    const before = this.t
    this.t += dt
    if (before < SETTLED_S && this.t >= SETTLED_S) {
      print(`${LOG_TAG} All there: the waves keep flowing`)
    }
    this.pose(this.t, getTime())
  }

  // ---------------------------------------------------------------- building it

  private build(): void {
    const root = global.scene.createSceneObject("HeatWavesWorld")
    root.enabled = false
    this.root = root
    // Back to front: nothing here writes depth, so what is nearer is drawn later.
    let order = 0
    this.wall = this.picture("wall", order++, 26, 0.6)
    for (const wave of WAVES) {
      this.waves.push({sheet: this.ribbon(order++), wave})
    }
    for (const piece of PIECES) {
      this.pieces.push({sheet: this.picture(piece.name, order++, 34, 0.45), piece})
    }
    this.buildSpecks(order)
  }

  /** A picture on one square, which forms out of grain as it is revealed. */
  private picture(name: string, order: number, grainCells: number, grain: number): Sheet {
    const made = this.mesh(name, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 1, 1, 1], [0, 1, 3, 0, 3, 2], this.revealMat, this.textures[name], order)
    made.pass.noiseParams = new vec4(grainCells, grainCells, 0.12, 0.25)
    made.pass.modeParams = new vec4(0, grain, 1, 0)
    made.pass.revealParams = new vec4(0, 0.5, 0.5, 0.5)
    return made
  }

  /** One wave: a strip that is laid along its line anew every frame. */
  private ribbon(order: number): Sheet {
    const data: number[] = []
    const indices: number[] = []
    for (let i = 0; i < WAVE_POINTS; i++) {
      const u = i / (WAVE_POINTS - 1)
      data.push(0, 0, 0, u, 0, u, 0, 0, 0, 0, u, 1, u, 1)
      if (i > 0) {
        const a = (i - 1) * 2
        indices.push(a, a + 2, a + 3, a, a + 3, a + 1)
      }
    }
    const made = this.mesh(`wave${order}`, data, indices, this.revealMat, this.textures.wave, order)
    made.pass.modeParams = new vec4(0, 0, 1, 0)
    made.pass.revealParams = new vec4(1, 0.5, 0.5, 0)
    return made
  }

  private buildSpecks(order: number): void {
    const data: number[] = []
    const indices: number[] = []
    for (let i = 0; i < SPECKS; i++) {
      // Each speck takes its colour from one point of the cover.
      const u = Math.random()
      const v = Math.random()
      const way = new vec3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 1.2 - 0.2).normalize()
      this.speckList.push({
        from: way.uniformScale(0.07 * Math.cbrt(Math.random())),
        burst: new vec3(way.x * 0.95, way.y * 0.5, way.z * 0.35).uniformScale(0.35 + 0.65 * Math.random()),
        size: 0.008 + 0.007 * Math.random(),
        gone: 1.1 + 0.5 * Math.random(),
        phase: Math.random() * 6.283,
      })
      data.push(0, 0, 0, u, v, 0, 0, 0, 0, 0, u, v, 1, 0, 0, 0, 0, u, v, 1, 1, 0, 0, 0, u, v, 0, 1)
      const a = i * 4
      indices.push(a, a + 1, a + 2, a, a + 2, a + 3)
    }
    this.specks = this.mesh("specks", data, indices, this.speckMat, this.textures.cover, 1000 + order)
    this.specks.pass.modeParams = new vec4(1, 0, 1, 0)
    this.specks.pass.tintColor = new vec4(1.15, 1.15, 1.15, 1)
    this.specks.pass.revealParams = new vec4(1, 0.5, 0.5, 0)
  }

  private mesh(name: string, data: number[], indices: number[], material: Material, tex: Texture, order: number): Sheet {
    const builder = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
      {name: "texture1", components: 2},
    ])
    builder.topology = MeshTopology.Triangles
    builder.indexType = MeshIndexType.UInt16
    builder.appendVerticesInterleaved(data)
    builder.appendIndices(indices)
    builder.updateMesh()
    const object = global.scene.createSceneObject(`HeatWaves_${name}`)
    object.setParent(this.root as SceneObject)
    const visual = object.createComponent("Component.RenderMeshVisual")
    visual.mesh = builder.getMesh()
    const mine = material.clone()
    const pass = mine.mainPass
    pass.baseTex = tex
    pass.noiseParams = new vec4(1, 1, 0.1, 0.1)
    pass.edgeParams = new vec4(0, 0.2, 0, 0) // no border of the material's own: every picture's outline is its edge
    pass.tintColor = new vec4(1, 1, 1, 1)
    visual.mainMaterial = mine
    visual.setRenderOrder(order)
    return {builder, data, pass, object}
  }

  // ---------------------------------------------------------------- moving it

  /** The wall stands still: it is laid once, when the world is placed. */
  private layWall(): void {
    const s = this.size
    square(this.wall.data, 0, 0, (WALL_WIDE * s) / 2, (WALL_TALL * s) / 2, WALL_OUT, 0)
    write(this.wall)
  }

  /** Everything as it is `t` seconds into the way in; `clock` keeps running, for what never stops. */
  private pose(t: number, clock: number): void {
    // The wall forms from its middle outward.
    this.wall.pass.revealParams = new vec4(easeInOut(unit((t - WALL_AT_S) / WALL_S)), 0.5, 0.5, 0.8)
    for (const each of this.pieces) {
      this.pop(each.sheet, each.piece, t, clock)
    }
    const drawn = easeInOut(unit((t - WAVES_AT_S) / WAVES_S))
    for (const each of this.waves) {
      this.flow(each.sheet, each.wave, drawn, clock)
    }
    this.scatter(t)
  }

  /** One of the cover's things: it forms out of grain and pops forward out of the wall, then floats. */
  private pop(sheet: Sheet, piece: Piece, t: number, clock: number): void {
    const s = this.size
    const since = t - piece.at
    sheet.object.enabled = since > 0
    if (since <= 0) {
      return
    }
    sheet.pass.revealParams = new vec4(easeInOut(unit(since / FORM_S)), 0.5, 0.5, 0.4)
    const come = easeOutBack(unit(since / POP_S))
    const there = easeInOut(unit((since - POP_S) / 1.2)) // its floating sets in gently once it has arrived
    const big = (POP_SMALL + (1 - POP_SMALL) * come) * piece.grow * s
    const beat = clock * 0.9 + piece.at * 3 // each thing keeps its own time
    const rise = piece.floats * Math.sin(beat) * there
    const lean = 0.012 * piece.floats * Math.sin(beat * 0.7 + 1) * there
    square(
      sheet.data,
      piece.x * s,
      piece.y * s + rise,
      ((piece.on[2] - piece.on[0]) * big) / 2,
      ((piece.on[3] - piece.on[1]) * big) / 2,
      piece.out - POP_FROM * (1 - come),
      lean,
    )
    write(sheet)
  }

  /** Lays one wave along its line as it is now. `drawn` 0 to 1: how far it has run out from the middle. */
  private flow(sheet: Sheet, wave: Wave, drawn: number, clock: number): void {
    const s = this.size
    const half = WAVE_HALF_LENGTH * s
    const k = 6.283 / (wave.length * s)
    const reach = drawn * half
    const data = sheet.data
    let at = 0
    for (let i = 0; i < WAVE_POINTS; i++) {
      const x = -half + (2 * half * i) / (WAVE_POINTS - 1)
      const run = k * (x - wave.speed * s * clock) + wave.phase
      const y = wave.height * s + wave.swell * s * (Math.sin(run) + 0.3 * Math.sin(run * 2.3 + clock * 0.9))
      // Not yet run this far out: no width, so nothing of it shows.
      const wide = Math.abs(x) <= reach ? (WAVE_WIDTH * s) / 2 : 0
      data[at] = x
      data[at + 1] = y - wide
      data[at + 2] = wave.out
      data[at + 7] = x
      data[at + 8] = y + wide
      data[at + 9] = wave.out
      at += 14
    }
    write(sheet)
  }

  /** The specks the cover's picture ends in: they gather where the world will stand, then burst and go out. */
  private scatter(t: number): void {
    const on = t < SPECKS_END_S
    this.specks.object.enabled = on
    if (!on) {
      return
    }
    const s = this.size
    const gather = 1 + 1.6 * (1 - easeOut(unit(t / 0.3)))
    const burst = easeOut(unit((t - SPECKS_BURST_S) / 0.75))
    const turn = t * 2.2
    const data = this.specks.data
    let at = 0
    for (const speck of this.speckList) {
      const a = turn + speck.phase * 0.15
      const cx = ((speck.from.x * Math.cos(a) - speck.from.z * Math.sin(a)) * gather + speck.burst.x * burst) * s
      const cy = (speck.from.y * gather + speck.burst.y * burst) * s
      const cz = ((speck.from.x * Math.sin(a) + speck.from.z * Math.cos(a)) * gather + speck.burst.z * burst) * s + 15
      const twinkle = t > SPECKS_BURST_S + 0.1 ? 0.55 + 0.45 * Math.sin(t * 40 + speck.phase * 7) : 1
      const h = (speck.size * s * easeOut(unit(t / 0.25)) * twinkle * (1 - unit((t - speck.gone) / 0.15))) / 2
      data[at] = cx - h
      data[at + 1] = cy - h
      data[at + 2] = cz
      data[at + 7] = cx + h
      data[at + 8] = cy - h
      data[at + 9] = cz
      data[at + 14] = cx + h
      data[at + 15] = cy + h
      data[at + 16] = cz
      data[at + 21] = cx - h
      data[at + 22] = cy + h
      data[at + 23] = cz
      at += 28
    }
    write(this.specks)
  }
}

/** True for an album this is the world of. */
export function isHeatWavesAlbum(album: string): boolean {
  const name = album.toLowerCase()
  return HEAT_WAVES_ALBUMS.some((part) => name.indexOf(part) >= 0)
}

/**
 * Writes a picture's four corners into `data`: an upright rectangle with its middle
 * at (`x`, `y`), `halfW` by `halfH` to each side, `z` out, leaning by `lean` (radians) about its middle.
 * The corners are in the order of `picture`: bottom left, bottom right, top left, top right.
 */
function square(data: number[], x: number, y: number, halfW: number, halfH: number, z: number, lean: number): void {
  const c = Math.cos(lean)
  const s = Math.sin(lean)
  let at = 0
  for (let j = -1; j <= 1; j += 2) {
    for (let i = -1; i <= 1; i += 2) {
      data[at] = x + i * halfW * c - j * halfH * s
      data[at + 1] = y + i * halfW * s + j * halfH * c
      data[at + 2] = z
      at += 7
    }
  }
}

function write(sheet: Sheet): void {
  sheet.builder.eraseVertices(0, sheet.builder.getVerticesCount())
  sheet.builder.appendVerticesInterleaved(sheet.data)
  sheet.builder.updateMesh()
}

function unit(x: number): number {
  return Math.max(0, Math.min(1, x))
}

function easeOut(x: number): number {
  return 1 - (1 - x) * (1 - x) * (1 - x)
}

function easeInOut(x: number): number {
  return x * x * (3 - 2 * x)
}

/** Goes a little past the end and settles back: what pops out overshoots. */
function easeOutBack(x: number): number {
  const c = 1.70158
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2)
}
