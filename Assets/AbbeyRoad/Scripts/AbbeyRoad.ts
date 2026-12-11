/**
 * The world of The Beatles' "Abbey Road": the cover stood in space as a small
 * street on a table, the way Fynn's Flower Boy reveal stands its field.
 *
 * The same principles as there:
 *
 * It stands at table height, 55 cm under the eyes and 1.5 m ahead, and is made to
 * be looked at from there. Every piece keeps to the line from the eyes to its
 * place on the cover and is slid along that line to its own depth, growing as it
 * goes back. From where the wearer stands it looks like the cover; a step to the
 * side shows what is before what.
 *
 * It comes up from the front to the back. Specks in the cover's colours gather
 * where the cover was let go and burst. Then the road spreads out from there and
 * the crossing's stripes come one by one, the middle ones first, pale at first.
 * The four walkers form on the crossing, head first, the one in front first. Then
 * the two cars up the road, the trees and houses on either side with the far
 * street between them, and last the sky, out of grain.
 *
 * It is kept clean. Every piece is a thing with its own outline, or melts away at
 * its edges; no piece is there twice; the sky is the cover's blue and nothing else.
 *
 * The road is a raked one: it rises toward the back as a stage does, because a
 * hundred metres of street are a metre deep here. That is what keeps every piece
 * both on the road and on its line from the eyes.
 *
 * Once up it stays a little alive: the four walk on the spot and the trees sway.
 *
 * The pictures are cut from the cover by tools/abbey-road/cut_cover.py, and drawn
 * with Fynn's reveal material, which lets each one form out of grain.
 *
 * Its own frame, as Fynn's: the origin is the front middle of the road at table
 * height, +X right, +Y up, -Z away from the wearer, in cm. Places on the cover are
 * in pixels of the 1568-pixel cover, from its top left.
 */

/** The albums this is the world of, in small letters: part of the album's name is enough. */
export const ABBEY_ROAD_ALBUMS = ["abbey road"]

const LOG_TAG = "[AbbeyRoad]"

// Where it is made to be seen from, in its own frame.
const EYE_UP = 55
const EYE_BACK = 150

// The cover.
const MIDDLE = 784 // its middle column
const BOTTOM_ROW = 1568
const HORIZON_ROW = 735 // where the street runs out
const WALK_ROW = 1372 // where the four walkers' feet are
const CM_PER_PIXEL = 33 / 580 // a walker is 580 pixels tall on the cover and 33 cm here, as Fynn's figure
const HORIZON_DEEP = 100 // cm from the front of the road to where it runs out
const WALK_DEEP = (HORIZON_DEEP * (BOTTOM_ROW - WALK_ROW)) / (BOTTOM_ROW - HORIZON_ROW)

/** Where the specks gather and the road starts from: over the crossing, among the walkers. */
const RELEASE = new vec3(0, 14, -WALK_DEEP)

// The way in, in seconds from the cover being let go: Fynn's beats.
const T_BURST = 0.8
const T_SPECKS_END = 1.7
const T_ROAD = 1.6
const T_STRIPES = 1.72
const T_WALKERS = 2.5
const T_CARS = 3.8
const T_TREES = 4.4
const T_SPARKLE = 5.3
const T_FAR = 5.5
const T_END = 6.6

const POP_S = 0.5 // a cut-out grows to its size over this long as it forms
const POP_SMALL = 0.82

type Form = {
  at: number // s
  over: number // s
  fromU: number // where on the piece it starts forming: 0 to 1 from its left, and from its bottom
  fromV: number
  spread: number // 0 forms all over at once, 1 strictly outward from there
  cellsU: number // grain cells across and up
  cellsV: number
  edge: number
  ghost: number
  grain: number
  pale: number // 0 forms in its own colours, 1 as a pale ghost first
}

/** A thing forming head first, as Fynn's figure does. */
function headFirst(at: number): Form {
  return {at, over: 0.35, fromU: 0.5, fromV: 1, spread: 0.5, cellsU: 6, cellsV: 18, edge: 0.15, ghost: 0.12, grain: 0.7, pale: 0.7}
}

/** A background forming in its own colours, as Fynn's hills and sky do. */
function background(at: number, over: number, fromV: number): Form {
  return {at, over, fromU: 0.5, fromV, spread: 0.55, cellsU: 60, cellsV: 8, edge: 0.12, ghost: 0.18, grain: 0.85, pale: 0}
}

type Life = "walks" | "sways" | "still"

type Standing = {
  name: string
  box: number[] // on the cover: left, top, right, bottom
  stands: number // the row of the cover it stands on: that says how deep it is
  behind: number // cm further back than that
  cols: number
  rows: number
  pops: boolean
  life: Life
  bright: number // times its own brightness: the glasses add light, so what is dark on the cover hardly shows unless it is lifted
  edge: vec4 // the material's own soft border: how much, how softly, a seed, how far the top is spared
  form: Form
}

const OWN_EDGE = new vec4(0, 0.2, 0, 0)

// Back to front: nothing here writes depth, so what is nearer is drawn later.
const BEHIND_THE_ROAD: Standing[] = [
  {name: "sky", box: [-330, -90, 1898, 800], stands: 800, behind: 16, cols: 1, rows: 1, pops: false, life: "still", bright: 1, edge: new vec4(0.45, 0.62, 1, 2.6), form: background(T_FAR, 1.0, 0.3)},
  {name: "trees_left", box: [0, 0, 784, 800], stands: 800, behind: 0, cols: 5, rows: 5, pops: false, life: "sways", bright: 1.25, edge: new vec4(0, 0.35, 3, 1), form: background(T_TREES, 0.9, 0)},
  {name: "trees_right", box: [784, 0, 1568, 800], stands: 800, behind: 0, cols: 5, rows: 5, pops: false, life: "sways", bright: 1.25, edge: new vec4(0, 0.35, 4, 1), form: background(T_TREES + 0.3, 0.9, 0)},
]
const ON_THE_ROAD: Standing[] = [
  {name: "cab", box: [990, 728, 1138, 874], stands: 870, behind: 0, cols: 1, rows: 1, pops: true, life: "still", bright: 1.3, edge: OWN_EDGE, form: headFirst(T_CARS + 0.25)},
  {name: "beetle", box: [274, 772, 504, 960], stands: 956, behind: 0, cols: 1, rows: 1, pops: true, life: "still", bright: 1.1, edge: OWN_EDGE, form: headFirst(T_CARS)},
  // The four, the furthest first. They form in the order they walk: the one in front (John) first.
  {name: "paul", box: [454, 800, 738, 1356], stands: 1352, behind: 0, cols: 1, rows: 1, pops: true, life: "walks", bright: 1.3, edge: OWN_EDGE, form: headFirst(T_WALKERS + 0.5)},
  {name: "ringo", box: [750, 824, 1084, 1372], stands: 1368, behind: 0, cols: 1, rows: 1, pops: true, life: "walks", bright: 1.3, edge: OWN_EDGE, form: headFirst(T_WALKERS + 0.25)},
  {name: "george", box: [98, 797, 433, 1381], stands: 1377, behind: 0, cols: 1, rows: 1, pops: true, life: "walks", bright: 1.2, edge: OWN_EDGE, form: headFirst(T_WALKERS + 0.75)},
  {name: "john", box: [1097, 803, 1419, 1390], stands: 1386, behind: 0, cols: 1, rows: 1, pops: true, life: "walks", bright: 1.05, edge: OWN_EDGE, form: headFirst(T_WALKERS)},
]

// The road: much wider than the cover, so that the whole crossing lies on it, and a
// little nearer than the cover's bottom edge. Its picture melts away at the sides and the front.
const ROAD_LEFT = -760
const ROAD_RIGHT = 2360
const ROAD_FAR_ROW = 800
const ROAD_NEAR_ROW = 1610
const ROAD_COLS = 10
const ROAD_ROWS = 8

// The crossing. Its stripes run up the road and fan out toward the wearer, from a
// point of the cover they all aim at. Each is given by its left and right at row 1420.
const STRIPES_AIM = [880, 688]
const STRIPES_AT_ROW = 1420
const STRIPES = [
  [-349, -137],
  [76, 288],
  [498, 719],
  [927, 1150],
  [1350, 1566],
  [1775, 1991],
]
const STRIPE_FAR_ROW = 1190
const STRIPE_NEAR_ROW = 1600
const STRIPE_ROWS = 4
// The broken line up the middle of the road: each dash from one row to another.
const DASHES = [
  [1000, 1075],
  [915, 960],
  [862, 886],
]

const SPECKS = 300
const SPARKLES = 220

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
  at: number
  phase: number
}

export class AbbeyRoad {
  private readonly revealMat = requireAsset("../../FlowerBoySpatialReveal/Materials/FlowerBoyReveal.mat") as Material
  private readonly speckMat = requireAsset("../../FlowerBoySpatialReveal/Materials/FlowerBoyParticle.mat") as Material
  private readonly textures: {[name: string]: Texture} = {
    cover: requireAsset("../Textures/cover.jpg") as Texture,
    sky: requireAsset("../Textures/sky.jpg") as Texture,
    trees_left: requireAsset("../Textures/trees_left.png") as Texture,
    trees_right: requireAsset("../Textures/trees_right.png") as Texture,
    cab: requireAsset("../Textures/cab.png") as Texture,
    beetle: requireAsset("../Textures/beetle.png") as Texture,
    george: requireAsset("../Textures/george.png") as Texture,
    paul: requireAsset("../Textures/paul.png") as Texture,
    ringo: requireAsset("../Textures/ringo.png") as Texture,
    john: requireAsset("../Textures/john.png") as Texture,
    asphalt: requireAsset("../Textures/asphalt.png") as Texture,
    stripe: requireAsset("../Textures/stripe.png") as Texture,
  }

  private root: SceneObject | null = null
  private readonly standing: {sheet: Sheet; piece: Standing}[] = []
  private road!: Sheet
  private readonly paint: {sheet: Sheet; at: number}[] = [] // the stripes and the dashes
  private gathered!: Sheet
  private sparkle!: Sheet
  private readonly gatherList: Speck[] = []
  private readonly sparkleList: Speck[] = []

  private t = -1 // seconds into the way in; below zero, nothing shows

  /**
   * Stands the world so that its release point (where the specks gather, over the
   * crossing) is at `point`, facing the wearer whose eyes are at `eyes`, and starts
   * its way in. The same as playAt of Fynn's reveal.
   */
  playAt(point: vec3, eyes: vec3): void {
    if (this.root === null) {
      this.build()
    }
    const root = this.root as SceneObject
    const turn = quat.angleAxis(Math.atan2(-(point.x - eyes.x), -(point.z - eyes.z)), vec3.up())
    root.getTransform().setWorldRotation(turn)
    root.getTransform().setWorldPosition(point.sub(turn.multiplyVec3(RELEASE)))
    this.t = 0
    root.enabled = true
    this.pose(0, 0)
    print(`${LOG_TAG} Opening, released at ${point.toString()}`)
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
    if (before < T_END && this.t >= T_END) {
      print(`${LOG_TAG} All there`)
    }
    this.pose(this.t, getTime())
  }

  // ---------------------------------------------------------------- building it

  private build(): void {
    const root = global.scene.createSceneObject("AbbeyRoadWorld")
    root.enabled = false
    this.root = root
    let order = 0
    for (const piece of BEHIND_THE_ROAD) {
      this.standing.push({sheet: this.stand(piece, order++), piece})
    }
    this.buildRoad(order++)
    order = this.buildPaint(order)
    for (const piece of ON_THE_ROAD) {
      this.standing.push({sheet: this.stand(piece, order++), piece})
    }
    this.gathered = this.speckSheet("gathered", SPECKS, 1000)
    this.sparkle = this.speckSheet("sparkle", SPARKLES, 999)
    for (let i = 0; i < SPECKS; i++) {
      const way = new vec3(Math.random() * 2 - 1, Math.random() * 0.9 - 0.15, (Math.random() * 2 - 1) * 0.6).normalize()
      const reach = 0.35 + 0.65 * Math.random()
      this.gatherList.push({
        from: new vec3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).uniformScale(4 * Math.cbrt(Math.random())),
        burst: new vec3(way.x * 60 * reach, Math.abs(way.y) * 45 * reach + 8 * Math.random(), way.z * 30 * reach),
        size: 0.8 + 0.6 * Math.random(),
        at: 1.15 + 0.45 * Math.random(),
        phase: Math.random() * 6.283,
      })
    }
    for (let i = 0; i < SPARKLES; i++) {
      // Fine dust up where the sky is about to form, the right side first.
      const x = (Math.random() * 2 - 1) * 70
      this.sparkleList.push({
        from: new vec3(x, 30 + 55 * Math.random(), -HORIZON_DEEP - 12 * Math.random()),
        burst: new vec3((Math.random() * 2 - 1) * 3, (Math.random() * 2 - 1) * 3, 4 + 6 * Math.random()),
        size: 0.6 + 0.6 * Math.random(),
        at: 0.25 * unit((70 - x) / 140) + 0.15 * Math.random(),
        phase: Math.random() * 6.283,
      })
    }
  }

  /** An upright piece of the cover. It is laid when the world is placed and whenever it moves. */
  private stand(piece: Standing, order: number): Sheet {
    const made = this.grid(piece.name, piece.cols, piece.rows, this.textures[piece.name], order)
    this.dress(made, piece.form, piece.edge)
    made.pass.tintColor = new vec4(piece.bright, piece.bright, piece.bright, 1)
    return made
  }

  private buildRoad(order: number): void {
    this.road = this.grid("road", ROAD_COLS, ROAD_ROWS, this.textures.asphalt, order)
    // It spreads out from under the release point, and melts away at its edges.
    const fromU = (MIDDLE - ROAD_LEFT) / (ROAD_RIGHT - ROAD_LEFT)
    const fromV = (ROAD_NEAR_ROW - WALK_ROW) / (ROAD_NEAR_ROW - ROAD_FAR_ROW)
    this.dress(
      this.road,
      {at: T_ROAD, over: 1.5, fromU, fromV, spread: 1, cellsU: 50, cellsV: 30, edge: 0.12, ghost: 0.2, grain: 0.8, pale: 0.4},
      OWN_EDGE,
    )
    this.road.pass.tintColor = new vec4(1.3, 1.3, 1.3, 1)
    const data = this.road.data
    let at = 0
    for (let j = 0; j <= ROAD_ROWS; j++) {
      const row = ROAD_NEAR_ROW + ((ROAD_FAR_ROW - ROAD_NEAR_ROW) * j) / ROAD_ROWS
      for (let i = 0; i <= ROAD_COLS; i++) {
        place(data, at, ROAD_LEFT + ((ROAD_RIGHT - ROAD_LEFT) * i) / ROAD_COLS, row, deepOf(row), 0)
        at += 7
      }
    }
    write(this.road)
  }

  /** The stripes of the crossing and the dashes up the road, each a strip lying on the road. Returns the next draw order. */
  private buildPaint(first: number): number {
    let order = first
    const lie = (name: string, at: number, farRow: number, nearRow: number, leftAt: (row: number) => number, rightAt: (row: number) => number) => {
      const sheet = this.grid(name, 1, STRIPE_ROWS, this.textures.stripe, order++)
      // Paint forms as a pale ghost and then takes its colour, as Fynn's flowers do.
      this.dress(sheet, {at, over: 0.45, fromU: 0.5, fromV: 0.4, spread: 0.6, cellsU: 5, cellsV: 20, edge: 0.15, ghost: 0.3, grain: 0.7, pale: 1}, OWN_EDGE)
      let k = 0
      for (let j = 0; j <= STRIPE_ROWS; j++) {
        const row = nearRow + ((farRow - nearRow) * j) / STRIPE_ROWS
        // A hair above the road, so that it is the paint that shows.
        place(sheet.data, k, leftAt(row), row, deepOf(row), 0.15)
        place(sheet.data, k + 7, rightAt(row), row, deepOf(row), 0.15)
        k += 14
      }
      write(sheet)
      this.paint.push({sheet, at})
    }
    const fan = (atRow: number, row: number) => STRIPES_AIM[0] + ((atRow - STRIPES_AIM[0]) * (row - STRIPES_AIM[1])) / (STRIPES_AT_ROW - STRIPES_AIM[1])
    STRIPES.forEach((stripe, i) => {
      // The middle ones first, then outward.
      const fromMiddle = Math.abs(i - (STRIPES.length - 1) / 2)
      lie(`stripe${i}`, T_STRIPES + 0.13 * fromMiddle, STRIPE_FAR_ROW, STRIPE_NEAR_ROW, (row) => fan(stripe[0], row), (row) => fan(stripe[1], row))
    })
    DASHES.forEach((dash, i) => {
      const middle = (row: number) => 792 + (row - HORIZON_ROW) * 0.19
      const half = (row: number) => (row - HORIZON_ROW) * 0.033
      lie(`dash${i}`, T_STRIPES + 0.6 + 0.15 * i, dash[1] > dash[0] ? dash[0] : dash[1], dash[1] > dash[0] ? dash[1] : dash[0], (row) => middle(row) - half(row), (row) => middle(row) + half(row))
    })
    return order
  }

  /** A picture on a grid of `cols` by `rows` cells: its points from the left, row by row from the bottom. */
  private grid(name: string, cols: number, rows: number, tex: Texture, order: number): Sheet {
    const data: number[] = []
    const indices: number[] = []
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        data.push(0, 0, 0, i / cols, j / rows, i / cols, j / rows)
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = j * (cols + 1) + i
        indices.push(a, a + 1, a + cols + 2, a, a + cols + 2, a + cols + 1)
      }
    }
    return this.mesh(name, data, indices, this.revealMat, tex, order)
  }

  private dress(sheet: Sheet, form: Form, edge: vec4): void {
    sheet.pass.noiseParams = new vec4(form.cellsU, form.cellsV, form.edge, form.ghost)
    sheet.pass.modeParams = new vec4(0, form.grain, form.pale > 0 ? 0.95 : 1, form.pale)
    sheet.pass.revealParams = new vec4(0, form.fromU, form.fromV, form.spread)
    sheet.pass.edgeParams = edge
  }

  private speckSheet(name: string, count: number, order: number): Sheet {
    const data: number[] = []
    const indices: number[] = []
    for (let i = 0; i < count; i++) {
      // Each speck takes its colour from one point of the cover.
      const u = Math.random()
      const v = Math.random()
      data.push(0, 0, 0, u, v, 0, 0, 0, 0, 0, u, v, 1, 0, 0, 0, 0, u, v, 1, 1, 0, 0, 0, u, v, 0, 1)
      const a = i * 4
      indices.push(a, a + 1, a + 2, a, a + 2, a + 3)
    }
    const made = this.mesh(name, data, indices, this.speckMat, this.textures.cover, order)
    made.pass.modeParams = new vec4(1, 0, 1, 0)
    made.pass.tintColor = new vec4(1.15, 1.15, 1.15, 1)
    made.pass.revealParams = new vec4(1, 0.5, 0.5, 0)
    made.object.enabled = false
    return made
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
    const object = global.scene.createSceneObject(`AbbeyRoad_${name}`)
    object.setParent(this.root as SceneObject)
    const visual = object.createComponent("Component.RenderMeshVisual")
    visual.mesh = builder.getMesh()
    const mine = material.clone()
    const pass = mine.mainPass
    pass.baseTex = tex
    pass.noiseParams = new vec4(1, 1, 0.1, 0.1)
    pass.edgeParams = OWN_EDGE
    pass.tintColor = new vec4(1, 1, 1, 1)
    visual.mainMaterial = mine
    visual.setRenderOrder(order)
    return {builder, data, pass, object}
  }

  // ---------------------------------------------------------------- moving it

  /** Everything as it is `t` seconds into the way in; `clock` keeps running, for what never stops. */
  private pose(t: number, clock: number): void {
    this.road.pass.revealParams = formed(this.road.pass.revealParams, t, T_ROAD, 1.5)
    for (const each of this.paint) {
      each.sheet.pass.revealParams = formed(each.sheet.pass.revealParams, t, each.at, 0.45)
    }
    for (const each of this.standing) {
      const piece = each.piece
      const since = t - piece.form.at
      each.sheet.pass.revealParams = formed(each.sheet.pass.revealParams, t, piece.form.at, piece.form.over)
      // Laid anew only while it moves: as it pops, and for good if it walks or sways.
      if (t === 0 || piece.life !== "still" || (piece.pops && since > -0.1 && since < POP_S + 0.1)) {
        this.lay(each.sheet, piece, since, clock)
      }
    }
    this.gather(t)
    this.twinkle(t - T_SPARKLE)
  }

  /** Lays an upright piece: every point on its line from the eyes, at the piece's depth, then moved as the piece lives. */
  private lay(sheet: Sheet, piece: Standing, since: number, clock: number): void {
    const deep = deepOf(piece.stands) + piece.behind
    const big = piece.pops ? POP_SMALL + (1 - POP_SMALL) * easeOutBack(unit(since / POP_S)) : 1
    const there = unit(since / piece.form.over)
    // Its foot: the middle of its bottom edge. It grows from there and leans about it.
    const footU = (piece.box[0] + piece.box[2]) / 2
    const footRow = piece.box[3]
    const beat = clock * 2.6 + piece.box[0] * 0.01 // each keeps its own step
    const step = piece.life === "walks" ? 0.3 * (0.5 - 0.5 * Math.cos(beat * 2)) * there : 0
    const lean = piece.life === "walks" ? 0.012 * Math.sin(beat) * there : 0
    const sway = piece.life === "sways" ? 0.9 * Math.sin(clock * 0.9 + piece.box[0] * 0.004) * there : 0
    const data = sheet.data
    let at = 0
    for (let j = 0; j <= piece.rows; j++) {
      const up = j / piece.rows
      const row = footRow + (piece.box[1] - footRow) * up * big
      for (let i = 0; i <= piece.cols; i++) {
        const u = footU + (piece.box[0] + ((piece.box[2] - piece.box[0]) * i) / piece.cols - footU) * big
        place(data, at, u, row, deep, 0)
        const tall = data[at + 1] - (EYE_UP + ((WALK_ROW - footRow) * CM_PER_PIXEL - EYE_UP) * nearOf(deep))
        data[at] += lean * tall + sway * up * up * (1 + 0.3 * Math.sin(clock * 1.7 + i))
        data[at + 1] += step
        at += 7
      }
    }
    write(sheet)
  }

  /** The specks the cover's picture ends in: they gather at the release point, flatten, burst into dust and go out. */
  private gather(t: number): void {
    const on = t < T_SPECKS_END
    this.gathered.object.enabled = on
    if (!on) {
      return
    }
    const close = 1 + 1.6 * (1 - easeOut(unit(t / 0.3)))
    const flat = easeOut(unit((t - 0.6) / 0.2))
    const burst = easeOut(unit((t - T_BURST) / 0.75))
    const turn = t * 2.2
    const shrink = 1 - 0.65 * easeOut(unit((t - T_BURST) / 0.6))
    const data = this.gathered.data
    let at = 0
    for (const speck of this.gatherList) {
      const a = turn + speck.phase * 0.15
      const x = (speck.from.x * Math.cos(a) - speck.from.z * Math.sin(a)) * close * (1 + 0.7 * flat) + speck.burst.x * burst
      const y = speck.from.y * close * (1 - 0.2 * flat) + speck.burst.y * burst
      const z = (speck.from.x * Math.sin(a) + speck.from.z * Math.cos(a)) * close * (1 + 0.3 * flat) + speck.burst.z * burst
      const twinkle = t > T_BURST + 0.1 ? 0.55 + 0.45 * Math.sin(t * 40 + speck.phase * 7) : 1
      const size = speck.size * easeOut(unit(t / 0.25)) * shrink * twinkle * (1 - unit((t - speck.at) / 0.15))
      quad(data, at, RELEASE.x + x, RELEASE.y + y, RELEASE.z + z, size / 2)
      at += 28
    }
    write(this.gathered)
  }

  /** Fine dust where the sky is about to form. `since` is seconds from when it starts. */
  private twinkle(since: number): void {
    const on = since >= 0 && since < 1.2
    this.sparkle.object.enabled = on
    if (!on) {
      return
    }
    const data = this.sparkle.data
    let at = 0
    for (const speck of this.sparkleList) {
      const s = since - speck.at
      const lit = s >= 0 && s <= 0.75
      const out = lit ? easeOut(s / 0.75) : 0
      const size = lit ? speck.size * Math.sin(Math.PI * unit(s / 0.75)) * (0.6 + 0.4 * Math.sin(since * 45 + speck.phase * 5)) : 0
      quad(data, at, speck.from.x + speck.burst.x * out, speck.from.y + speck.burst.y * out, speck.from.z + speck.burst.z * out, size / 2)
      at += 28
    }
    write(this.sparkle)
  }
}

/** True for an album this is the world of. */
export function isAbbeyRoadAlbum(album: string): boolean {
  const name = album.toLowerCase()
  return ABBEY_ROAD_ALBUMS.some((part) => name.indexOf(part) >= 0)
}

/** How deep into the street a row of the cover is, in cm from the front of the road: the horizon is HORIZON_DEEP in. */
function deepOf(row: number): number {
  return (HORIZON_DEEP * (BOTTOM_ROW - row)) / (BOTTOM_ROW - HORIZON_ROW)
}

/** How much bigger a thing `deep` cm in is than it would be where the four walk, to look the same from the eyes. */
function nearOf(deep: number): number {
  return (EYE_BACK + deep) / (EYE_BACK + WALK_DEEP)
}

/**
 * Writes into `data` at `at` where the cover's point (`u`, `row`) is when it is `deep` cm in:
 * on the line from the eyes through that point in the plane the four walk in. `lift` raises it, in cm.
 */
function place(data: number[], at: number, u: number, row: number, deep: number, lift: number): void {
  const s = nearOf(deep)
  data[at] = (u - MIDDLE) * CM_PER_PIXEL * s
  data[at + 1] = EYE_UP + ((WALK_ROW - row) * CM_PER_PIXEL - EYE_UP) * s + lift
  data[at + 2] = -deep
}

/** Writes a speck: a square of half side `h` facing the wearer, its four corners at `at`. */
function quad(data: number[], at: number, x: number, y: number, z: number, h: number): void {
  data[at] = x - h
  data[at + 1] = y - h
  data[at + 2] = z
  data[at + 7] = x + h
  data[at + 8] = y - h
  data[at + 9] = z
  data[at + 14] = x + h
  data[at + 15] = y + h
  data[at + 16] = z
  data[at + 21] = x - h
  data[at + 22] = y + h
  data[at + 23] = z
}

function write(sheet: Sheet): void {
  sheet.builder.eraseVertices(0, sheet.builder.getVerticesCount())
  sheet.builder.appendVerticesInterleaved(sheet.data)
  sheet.builder.updateMesh()
}

/** The material's reveal value with its first part, how far formed, set for time `t`: the rest says where it forms from. */
function formed(now: vec4, t: number, at: number, over: number): vec4 {
  const x = unit((t - at) / over)
  return new vec4(x * x * (3 - 2 * x), now.y, now.z, now.w)
}

function unit(x: number): number {
  return Math.max(0, Math.min(1, x))
}

function easeOut(x: number): number {
  return 1 - (1 - x) * (1 - x) * (1 - x)
}

/** Goes a little past the end and settles back: what pops up overshoots. */
function easeOutBack(x: number): number {
  const c = 1.70158
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2)
}
