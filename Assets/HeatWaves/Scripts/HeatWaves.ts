/**
 * The world of Glass Animals' "Heat Waves": the Dreamland cover stood in space, with
 * its waves set moving.
 *
 * The cover's picture has grown out to where the portal would be. There it gives
 * way to a wall three times its width, in the room's own colours, and the cover's
 * things come back one after another, each at its own depth: what is on the left
 * of the room and what is on the right, behind; the pool, the head and the two
 * titles, in front. Each pops forward out of the wall as it forms. The pink waves
 * that cross the cover are ribbons that run the width of the wall, between the
 * back things and the front ones, and keep flowing. Nothing stands still: the
 * waves travel, the head hovers, the titles ride the waves, the pool ripples and
 * the wall shimmers like air over a hot road.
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
const WAVES_AT_S = 2.0
const WAVES_S = 2.0
const FORM_S = 0.7 // a thing forms out of grain over this long
const POP_S = 0.65 // and pops forward over this long
const POP_FROM = 26 // cm behind where it ends up
const POP_SMALL = 0.6 // of its size, when it starts
const SETTLED_S = 5.2

const WALL_WIDE = 3 // cover heights
const WALL_TALL = 1.25
const WALL_OUT = -45 // cm: behind the picture's plane

const WAVE_POINTS = 120
const WAVE_HALF_LENGTH = (WALL_WIDE / 2) * 0.78 // the waves die out inside the wall, short of where it melts away
const WAVE_WIDTH = 0.05 // of the cover's height: the glow, the bright line is a sixth of it
const SPECKS = 260

// The reveal material can melt a picture's border away by itself: how much, how softly,
// a seed, and how far the top is spared. Not here: every picture's own outline is its edge.
const OWN_EDGE = new vec4(0, 0.2, 0, 0)

type Motion = "drift" | "ripple" | "hover" | "flag"

type Piece = {
  name: string
  on: number[] // where it is on the cover: left, bottom, right, top, from the bottom left
  x: number // where its middle stands, from the world's middle
  y: number
  out: number // cm toward the wearer
  grow: number // times its size on the cover
  at: number // s: when it pops into view
  across: number // cells of its grid
  motion: Motion
}

// Back to front. The side pieces stand further out than on the cover: the world is wider than it.
// The parts of the room (left, right, pool) fade out at their edges into the wall, which
// cut_cover.py makes of those same parts where they stand here: move one, and run it again.
const PIECES: Piece[] = [
  {name: "left", on: [0.028, 0.281, 0.379, 0.808], x: -0.62, y: 0.05, out: -14, grow: 1.15, at: 2.3, across: 1, motion: "drift"},
  {name: "right", on: [0.592, 0.241, 0.973, 0.972], x: 0.62, y: 0.1, out: -8, grow: 1.15, at: 2.7, across: 1, motion: "drift"},
  {name: "title_top", on: [0.039, 0.767, 0.958, 0.916], x: 0, y: 0.4, out: 14, grow: 1.05, at: 3.9, across: 22, motion: "flag"},
  {name: "pool", on: [0.112, 0.101, 0.973, 0.413], x: 0.03, y: -0.31, out: 26, grow: 1.1, at: 3.1, across: 18, motion: "ripple"},
  {name: "head", on: [0.346, 0.343, 0.636, 0.736], x: -0.01, y: 0.05, out: 38, grow: 1.35, at: 3.5, across: 1, motion: "hover"},
  {name: "title_bottom", on: [0.224, 0.041, 0.761, 0.141], x: 0, y: -0.46, out: 52, grow: 1.05, at: 4.2, across: 22, motion: "flag"},
]

type Wave = {
  height: number // from the world's middle
  out: number // cm: before the side pieces, behind the pool and the head
  swell: number
  length: number // of one wave
  speed: number // cover heights a second; below zero runs to the left
  phase: number
}

// As on the cover: lines one above the other. They run opposite ways by turns.
const WAVES: Wave[] = [
  {height: 0.31, out: -2, swell: 0.022, length: 0.62, speed: 0.2, phase: 0.4},
  {height: 0.2, out: 6, swell: 0.026, length: 0.5, speed: -0.26, phase: 2.1},
  {height: 0.09, out: 2, swell: 0.02, length: 0.44, speed: 0.3, phase: 4.0},
  {height: -0.02, out: 8, swell: 0.028, length: 0.56, speed: -0.22, phase: 1.2},
  {height: -0.12, out: 0, swell: 0.024, length: 0.48, speed: 0.27, phase: 5.3},
  {height: -0.215, out: 5, swell: 0.022, length: 0.66, speed: -0.18, phase: 3.1},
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
    left: requireAsset("../Textures/left.png") as Texture,
    right: requireAsset("../Textures/right.png") as Texture,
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
    this.wall = this.grid("wall", 16, 8, order++, 26, 0.6, OWN_EDGE)
    let wavesIn = false
    for (const piece of PIECES) {
      if (!wavesIn && piece.out > 10) {
        for (const wave of WAVES) {
          this.waves.push({sheet: this.ribbon(order++), wave})
        }
        wavesIn = true
      }
      this.pieces.push({sheet: this.grid(piece.name, piece.across, 1, order++, 34, 0.45, OWN_EDGE), piece})
    }
    this.buildSpecks(order)
  }

  /**
   * A picture on a grid of `across` by `up` cells, which forms out of grain as it is revealed.
   * `edge` is the material's own word for how its border melts away: how much, how softly, and a seed.
   */
  private grid(name: string, across: number, up: number, order: number, grainCells: number, grain: number, edge: vec4): Sheet {
    const data: number[] = []
    const indices: number[] = []
    for (let j = 0; j <= up; j++) {
      for (let i = 0; i <= across; i++) {
        data.push(0, 0, 0, i / across, j / up, i / across, j / up)
      }
    }
    for (let j = 0; j < up; j++) {
      for (let i = 0; i < across; i++) {
        const a = j * (across + 1) + i
        indices.push(a, a + 1, a + across + 2, a, a + across + 2, a + across + 1)
      }
    }
    const made = this.mesh(name, data, indices, this.revealMat, this.textures[name], order)
    made.pass.noiseParams = new vec4(grainCells, grainCells, 0.12, 0.25)
    made.pass.modeParams = new vec4(0, grain, 1, 0)
    made.pass.revealParams = new vec4(0, 0.5, 0.5, 0.5)
    made.pass.edgeParams = edge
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
    pass.edgeParams = new vec4(0, 0.2, 0, 0)
    pass.tintColor = new vec4(1, 1, 1, 1)
    visual.mainMaterial = mine
    visual.setRenderOrder(order)
    return {builder, data, pass, object}
  }

  // ---------------------------------------------------------------- moving it

  /** Everything as it is `t` seconds into the way in; `clock` keeps running, for what never stops. */
  private pose(t: number, clock: number): void {
    const s = this.size

    // The wall forms from its middle outward, and shimmers.
    this.wall.pass.revealParams = new vec4(easeInOut(unit((t - WALL_AT_S) / WALL_S)), 0.5, 0.5, 0.8)
    const wall = this.wall.data
    let at = 0
    for (let j = 0; j <= 8; j++) {
      const y = (j / 8 - 0.5) * WALL_TALL * s
      for (let i = 0; i <= 16; i++) {
        const x = (i / 16 - 0.5) * WALL_WIDE * s
        wall[at] = x + 0.004 * s * Math.sin(y * 0.33 - clock * 2.6 + x * 0.05)
        wall[at + 1] = y + 0.003 * s * Math.sin(x * 0.27 + clock * 1.9)
        wall[at + 2] = WALL_OUT
        at += 7
      }
    }
    this.write(this.wall)

    for (const each of this.pieces) {
      this.pop(each.sheet, each.piece, t, clock)
    }
    const drawn = easeInOut(unit((t - WAVES_AT_S) / WAVES_S))
    for (const each of this.waves) {
      this.flow(each.sheet, each.wave, drawn, clock)
    }
    this.scatter(t)
  }

  /** One of the cover's things: it forms out of grain and pops forward out of the wall, then moves in its own way. */
  private pop(sheet: Sheet, piece: Piece, t: number, clock: number): void {
    const s = this.size
    const since = t - piece.at
    sheet.object.enabled = since > 0
    if (since <= 0) {
      return
    }
    sheet.pass.revealParams = new vec4(easeInOut(unit(since / FORM_S)), 0.5, 0.5, 0.4)
    const come = easeOutBack(unit(since / POP_S))
    const there = unit(since / POP_S) // its own movement sets in as it arrives
    const big = (POP_SMALL + (1 - POP_SMALL) * come) * piece.grow * s
    const wide = (piece.on[2] - piece.on[0]) * big
    const tall = (piece.on[3] - piece.on[1]) * big
    const forward = piece.out - POP_FROM * (1 - come)
    const beat = clock + piece.at * 3 // each thing keeps its own time
    const bob = piece.motion === "hover" ? 0.014 * s * Math.sin(beat * 1.1) : piece.motion === "drift" ? 0.008 * s * Math.sin(beat * 0.8) : 0
    const lean = piece.motion === "hover" ? 0.045 * Math.sin(beat * 0.7 + 1) : piece.motion === "drift" ? 0.012 * Math.sin(beat * 0.5) : 0
    const data = sheet.data
    let at = 0
    for (let j = 0; j <= 1; j++) {
      const y = (j - 0.5) * tall
      for (let i = 0; i <= piece.across; i++) {
        const x = (i / piece.across - 0.5) * wide
        let dy = bob + lean * x
        let dz = 0
        if (piece.motion === "flag") {
          // The titles ride a wave of their own, like a flag in it.
          const run = x * 0.11 - beat * 2.4
          dy = 0.016 * s * Math.sin(run)
          dz = 2.5 * Math.sin(run + 1.2)
        } else if (piece.motion === "ripple") {
          // The pool's water: its near edge more than its far one.
          dy = 0.007 * s * Math.sin(x * 0.19 - beat * 2.2) * (1.4 - j)
        }
        data[at] = piece.x * s + x - lean * y * there
        data[at + 1] = piece.y * s + y + dy * there
        data[at + 2] = forward + dz * there
        at += 7
      }
    }
    this.write(sheet)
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
      const y = wave.height * s + wave.swell * s * (Math.sin(run) + 0.35 * Math.sin(run * 2.3 + clock * 0.9))
      const z = wave.out + 3 * Math.sin(run * 0.7 + 1.3)
      // Not yet run this far out: no width, so nothing of it shows.
      const wide = Math.abs(x) <= reach ? (WAVE_WIDTH * s) / 2 : 0
      data[at] = x
      data[at + 1] = y - wide
      data[at + 2] = z
      data[at + 7] = x
      data[at + 8] = y + wide
      data[at + 9] = z
      at += 14
    }
    this.write(sheet)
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
    this.write(this.specks)
  }

  private write(sheet: Sheet): void {
    sheet.builder.eraseVertices(0, sheet.builder.getVerticesCount())
    sheet.builder.appendVerticesInterleaved(sheet.data)
    sheet.builder.updateMesh()
  }
}

/** True for an album this is the world of. */
export function isHeatWavesAlbum(album: string): boolean {
  const name = album.toLowerCase()
  return HEAT_WAVES_ALBUMS.some((part) => name.indexOf(part) >= 0)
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
