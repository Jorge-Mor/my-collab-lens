/**
 * The Flower Boy world, opening out of Jorge's Inside the Track cover: an add-on, his
 * scripts unchanged. It only takes over when the cover showing is Flower Boy.
 *
 * Opening    pinch the cover's picture on the phone: it breaks up into tiny blue points of
 *            light (ParticleCloud) that gather at the pinch; let go and they carry out to
 *            where the world comes up as a stage across the room: first a patch of
 *            sunflowers, then Tyler in the middle of it. No orb, no round backdrop: the room
 *            stays the room.
 * Inside     Tyler turns round and keeps facing the wearer as they walk. Sunflowers sway,
 *            and bend away from a wearer who walks in among them. The cover card is a
 *            small glowing orb of the world. The world's own bees are kept but not shown:
 *            they fly only when the sky is all round, which it no longer is.
 * Capture    ONE pinch (thumb and index), toward the world (CaptureProtocol). The capture
 *            seems to work; then the world lags (freezes, drops frames, catches up), then
 *            breaks where it stands into coarser and coarser pixels.
 * Return     the encoded world rises as the blue points and gathers just outside the phone.
 *            An open hand guiding them toward it (GuideGesture) sends them as one narrowing
 *            stream into the middle of its screen, gone exactly at the glass; the picture is
 *            rebuilt there from coarse to whole as they go in, and as the last one enters the
 *            music stops.
 * Closing    pinching the small orb (Jorge's card) still closes it too.
 *
 * Art made with Higgsfield (Art/FlowerBoyWorld has the full-size sources).
 */
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {CaptureProtocol} from "./CaptureProtocol"
import {GuideGesture} from "./GuideGesture"
import {LyricMouth} from "./LyricMouth"
import {ParticleCloud, PictureGrid} from "./ParticleCloud"

const LOG_TAG = "[FlowerBoyWorld]"
const LAT_STEPS = 48
const LON_STEPS = 48 // per half

// Jorge's sizes (InsideTheTrackInteraction): his card is 14 cm, his picture 100 cm tall at scale 1.
const CARD_SIZE = 14
const HERO_UNIT = 100
// The longest Jorge's picture takes to grow, in case his stage is missed.
const GROW_MAX_S = 3.2

// The world is a stage across the room, not a place all round the wearer: a patch of
// sunflowers on the floor, Tyler in the middle of it, and the sky as a backdrop behind.
const STAGE_AHEAD = 350 // cm from the wearer to its middle, where Tyler stands: far enough to see all of him
const STAGE_ACROSS = 230 // the patch's half width
const STAGE_DEEP = 150 // and its half depth
const TYLER_ROOM = 40 // no sunflower is planted this near him
// The sunflowers stand this tall beside their size all round the wearer: about to Tyler's
// waist, as on the cover, so he is seen over them and they do not wall him off.
const WAIST_HIGH = 0.55
const BACKDROP = 0.6 // radians: how far the sky opens, round a point just above the way to the stage
const BACKDROP_RISE = 0.08 // that point's height, for each cm ahead

// The way in, in seconds from the moment the cover is let go. Three beats, like a pop-up
// book: the sunflowers first, from the middle of the patch outward; then Tyler; then,
// after a pause, the background behind them.
const FLOWERS_AT_S = 0.9 // the cover's pieces have flown off ahead by then
const FLOWERS_SPREAD_S = 1.3 // from the middle sunflowers starting up to the outermost
const FLOWER_RISE_S = 0.7
const TYLER_AT_S = 2.3
const TYLER_RISE_S = 0.8
const SKY_AT_S = 4.2
const REVEAL_S = 1.6 // the backdrop opening
const COLLAPSE_S = 0.8
// The capture (CaptureProtocol), in seconds from the pinch: it seems to work, it lags, it breaks.
const LAG_AT_S = 0.15
const LAG_S = 0.5
const LAG_CATCHUPS = [0.3, 0.42] // into the lag: the world jumps to catch up, then sticks again
const BREAK_AT_S = LAG_AT_S + LAG_S
const STEP_S = 0.3 // each level down
const RASTER_LEVELS = 4
const BREAK_SPREAD_S = 0.45 // later by this much for each radian away from where the pinch pointed
const CARD_BACK_S = 1.5 // after the capture, the card is a card again: pinch it to close
const SAY_CAPTURE = "Pinch to capture the world"
const SAY_GUIDE = "Guide it back into your phone"
// The blue particles (ParticleCloud).
const PARTICLE_COUNT = 1400
const WORLD_CARRY_S = 1.1 // out: from the hand to where the world comes up
const ENCODED_HOLD_S = 1.2 // the pixelated world holds this long before it rises as points
const GATHER_S = 1.4 // the points gathering by the phone
const CLOUD_OUT = 16 // cm in front of the phone's screen: where they gather
const GATHERED_WAIT_S = 25 // no guiding hand by then: they go in anyway
type CardFrame = {pos: vec3; right: vec3; up: vec3; normal: vec3; width: number}
// Tyler's jaw joint (added to TylerFlowerBoy.glb): it turns about this axis, in its own
// space, to open the mouth, this far at most.
const JAW_AXIS = new vec3(0.9951, 0.0649, -0.074)
const JAW_OPEN_RAD = (7 * Math.PI) / 180
const SAY_CLOSE = "Pinch the cover to close"
const EDGE_WIDTH = 0.09 // radians: the misty edge of the orb
const MINI_ORB_RADIUS = 6.5 // cm, in place of the card

/**
 * Where each cut-out sits in PaintedSunflowerAtlas.png (v from the bottom), and how often it is
 * used. The cut-outs are painted clumps of sunflowers in the manner of the cover's own field:
 * pictures from Lens Studio's texture generator, their plain blue backgrounds keyed out.
 */
const SPRITES = [
  {u0: 0.00391, u1: 0.32617, vTop: 0.90723, vBottom: 0.50391, aspect: 0.799, weight: 3, scale: 1.0}, // hedge
  {u0: 0.33398, u1: 0.65479, vTop: 0.99609, vBottom: 0.50391, aspect: 0.6518, weight: 3, scale: 1.05}, // field
  {u0: 0.6626, u1: 0.95703, vTop: 0.99609, vBottom: 0.50391, aspect: 0.5982, weight: 2, scale: 0.8}, // mound
  {u0: 0.00391, u1: 0.32617, vTop: 0.40088, vBottom: 0.00391, aspect: 0.8118, weight: 2, scale: 0.95}, // bush
  {u0: 0.33398, u1: 0.61182, vTop: 0.49609, vBottom: 0.00391, aspect: 0.5645, weight: 1, scale: 0.95}, // clump
]
const WIND = new vec3(0.8, 0, 0.6)

// The bee model (RealBee.glb): nose along +Z, back along +Y, this long in its own units.
const BEE_LENGTH = 1.88
const WING_ROOT = new vec3(0.2, 0.5, 0.18) // on the bee's left (+X), in its own units
const WING_LENGTH = 1.15
const WING_ASPECT = 222 / 512
const WING_BEAT_HZ = 13

type Card = {
  base: vec3
  h: number
  w: number
  u0: number
  u1: number
  vTop: number
  vBottom: number
  phase: number
  push: vec3
  at: number // seconds into the way in at which it starts to come up
}
type Flower = {t: Transform; base: vec3; rot: quat; phase: number; h: number; push: vec3; at: number; scale: vec3}
type Bee = {t: Transform; cx: number; cz: number; rx: number; rz: number; y: number; speed: number; phase: number}
type Wing = {t: Transform; side: number; phase: number; ghost: boolean}
// Per cell, the direction of its middle in the sky's own space (x, y, z).
type SkyHalf = {builder: MeshBuilder; cellDirs: Float32Array}
/** A random spot on the patch: where; how far out from its middle, 0 to 1; how far back, 0 at the front edge to 1. */
type Spot = () => {at: vec3; far: number; back: number}

enum Phase {
  Off,
  Growing, // Jorge's picture is growing, unseen: the orb grows in its place
  Open,
  Captured, // pinched: lagging, then breaking into pixels, then held so
  Gathered, // the encoded world is points of light by the phone, waiting to be guided in
  Returning, // the points streaming into the phone's screen
  Collapsing, // closed from the card
}

@component
export class FlowerBoyWorld extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("Jorge's Inside the Track: the world opens out of its cover. Not set: the InsideTheTrack object's.")
  insideTheTrack: InsideTheTrackInteraction

  @input
  @allowUndefined
  @hint("Unlit material with a base texture; copies show the sky, the field and the glow. Not set: Jorge's CoverUnlit.")
  material: Material

  @input
  @allowUndefined
  @hint("Left half (u 0 to 0.5) of the 360 panorama. Not set: FlowerBoyWorld360_L, from this folder.")
  skyLeft: Texture

  @input
  @allowUndefined
  @hint("Right half (u 0.5 to 1) of the 360 panorama. Not set: FlowerBoyWorld360_R, from this folder.")
  skyRight: Texture

  @input
  @hint("Radius of the sky sphere, in cm. The field stands inside it.")
  radius: number = 3000

  @input
  @allowUndefined
  @hint("Tyler: the imported, animated 3D model. Not set: the child of this object named TylerFlowerBoy.")
  tyler: SceneObject

  @input
  @hint("Eye height above the ground, in cm: the ground is this far below the eyes")
  eyeHeight: number = 160

  @input
  @hint("Seconds after the swap before Tyler turns round to face the wearer")
  turnAfter: number = 3.2

  @input
  @hint("Seconds the turn takes")
  turnSeconds: number = 2.0

  @input
  @hint("How many bees of our own fly round the wearer (Jorge's are on top)")
  beeCount: number = 6

  @input
  @hint("Jorge's bees wear the realistic bee too")
  dressJorgesBees: boolean = true

  @input
  @hint("How many painted sunflowers fill the patch")
  cardCount: number = 260

  @input
  @hint("Also stand the 3D sunflower models among the painted ones")
  modelSunflowers: boolean = false

  @input
  @allowUndefined
  @hint("One 3D sunflower, copied close round the wearer. Not set: the child of this object named Sunflower.")
  sunflower: SceneObject

  @input
  @hint("How many 3D sunflowers stand close by")
  sunflowerCount: number = 14

  @input
  @hint("Sunflower height, in cm (each varies)")
  sunflowerHeight: number = 140

  @input
  @hint("How close the wearer gets before a sunflower bends away, in cm")
  pushRadius: number = 80

  private camT: Transform
  private root: SceneObject
  private skyObj: SceneObject
  private skyT: Transform
  private halves: SkyHalf[] = []
  private edgeBuilder: MeshBuilder
  private edgeObj: SceneObject
  private edgeMat: Material
  private shownAngle = -1
  private shownCentre = vec3.zero()
  private revealTime = 0 // since the orb began to widen round the wearer
  private skyMats: Material[] = []

  private phase = Phase.Off
  private phaseTime = 0
  private time = 0
  private frame = 0
  private enter = 0 // seconds since the cover was let go: the way in runs on this
  private standing = 1 // how far up the sunflowers may be: 1, less while the world closes or is gathered
  private angle = 0 // how far the background has opened, radians from its centre
  private openAngle = 0 // how far it has opened, before any gathering
  private collapseFrom = 0
  private gather = 0 // 0 the world is out, 1 it is all in the captured picture
  private centre = new vec3(0, 0, 1) // the orb's centre, as a direction in the sky's own space

  private head0 = vec3.zero()
  private out = new vec3(0, 0, -1)
  private ground = 0
  private tylerBaseScale = vec3.one()
  private tylerTo = vec3.zero()
  private awayRot = quat.quatIdentity()
  private facingRot = quat.quatIdentity()
  private head: SceneObject | null = null

  private beeModel: ObjectPrefab | null = null
  private beeTemplate: SceneObject | null = null
  private wings: Wing[] = []
  private flowers: Flower[] = []
  private bees: Bee[] = []
  private cards: Card[] = []
  private cardBuilder: MeshBuilder | null = null
  private cardObj: SceneObject | null = null
  private cardMat: Material | null = null

  // Jorge's objects that the world stands in for while it is open.
  private jorgeHero: SceneObject | null = null
  private jorgeFace: SceneObject | null = null
  private jorgeCard: SceneObject | null = null
  private miniOrb: SceneObject | null = null
  private miniOrbT: Transform | null = null
  private haloT: Transform | null = null
  private heroHidden = false

  // The capture, and how far each part (Tyler, the sunflowers, the sky) has broken down.
  private protocol: CaptureProtocol | null = null
  private captureDir = new vec3(0, 0, -1)
  private capturePoint = vec3.zero() // where gathered parts go: nothing is gathered now
  private levels = [0, 0, 0]
  private breakDelay = [0, 0, 0]
  private lagging = false
  private lagSample = -1
  private heldPos = vec3.zero()
  private heldRot = quat.quatIdentity()
  private rootT: Transform
  private said2 = false
  private rasterSkyL: Texture[] = []
  private rasterSkyR: Texture[] = []
  private rasterField: Texture[] = []
  private rasterTyler: Texture[] = []
  private fieldTex: Texture | null = null
  private tylerMats: {material: Material; original: Texture | null}[] = []
  private tylerPlayers: AnimationPlayer[] = []
  private cardInteractable: Interactable | null = null
  private cardHeld = false

  // The blue particles, the phone's picture rebuilt, and the guiding hand.
  private cloud: ParticleCloud | null = null
  private particleMat: Material | null = null
  private particleHolder: SceneObject
  private grid: PictureGrid | null = null
  private gridDir = 0 // -1 breaking up, 1 rebuilding, 0 still
  private gridTime = 0
  private guide: GuideGesture | null = null
  private jorgeDust: RenderMeshVisual | null = null
  private lastStage = ""
  private outTime = 0
  private worldFrom = vec3.zero()

  // Tyler's mouth, sung to the lyrics (LyricMouth), on the jaw joint added to his model.
  private mouth: LyricMouth | null = null
  private jaw: Transform | null = null
  private jawOpen = 0
  private said = false

  onAwake(): void {
    // Inputs a scene sync cleared, or that were never wired, are found here.
    this.material = this.material ?? (requireAsset("../../InsideTheTrack/Materials/CoverUnlit.mat") as Material)
    // requireAsset finds a file only when its path is written out in the call itself.
    this.skyLeft = this.skyLeft ?? (tryAsset(() => requireAsset("../Textures/FlowerBoyWorld360_L.jpg"), "FlowerBoyWorld360_L.jpg") as Texture)
    this.skyRight = this.skyRight ?? (tryAsset(() => requireAsset("../Textures/FlowerBoyWorld360_R.jpg"), "FlowerBoyWorld360_R.jpg") as Texture)
    this.tyler = this.tyler ?? findByName(this.getSceneObject(), "TylerFlowerBoy")
    // A model file that changed can leave the scene's copy of it without its mesh: then he is
    // made afresh from the file, at the scene copy's size (life size at 100).
    if (!this.tyler || meshBox(this.tyler).height <= 0) {
      const prefab = tryAsset(() => requireAsset("../Models/TylerFlowerBoy.glb"), "TylerFlowerBoy.glb") as ObjectPrefab
      if (prefab) {
        const scale = this.tyler ? this.tyler.getTransform().getWorldScale() : new vec3(100, 100, 100)
        if (this.tyler) this.tyler.enabled = false
        this.tyler = prefab.instantiate(this.getSceneObject())
        this.tyler.name = "TylerFlowerBoy"
        this.tyler.getTransform().setWorldScale(scale)
        print(`${LOG_TAG} Tyler made afresh from TylerFlowerBoy.glb`)
      }
    }
    this.sunflower = this.sunflower ?? findByName(this.getSceneObject(), "Sunflower")
    this.beeModel = tryAsset(() => requireAsset("../Models/RealBeeLite.glb"), "RealBeeLite.glb") as ObjectPrefab

    // A root-level holder: everything in it is placed in world space, and it renders after
    // Jorge's objects, which the see-through sunflowers and the glow need.
    this.root = global.scene.createSceneObject("FlowerBoyWorldRuntime")
    this.rootT = this.root.getTransform()
    this.particleHolder = global.scene.createSceneObject("FlowerBoyWorldParticles")
    this.buildSky()
    this.buildFieldMaterial()
    this.buildBeeTemplate()
    this.root.enabled = false
    this.loadRaster()

    if (this.tyler) {
      this.tyler.enabled = false
      this.tylerBaseScale = this.tyler.getTransform().getWorldScale()
      this.head = findByName(this.tyler, "Head")
      const jaw = findByName(this.tyler, "Jaw")
      this.jaw = jaw ? jaw.getTransform() : null
      if (!this.jaw) print(`${LOG_TAG} Tyler has no Jaw joint; his mouth stays still`)
      // In the world's holder, so the lag moves him with the rest of it.
      this.tyler.setParentPreserveWorldTransform(this.root)
      this.collectTyler()
    }
    if (this.sunflower) this.sunflower.enabled = false
    // Placeholders from earlier versions, if the scene still has them.
    const oldBee = findByName(this.getSceneObject(), "HandBee")
    if (oldBee) oldBee.enabled = false

    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart(): void {
    this.camT = WorldCameraFinderProvider.getInstance().getTransform()
    if (!this.insideTheTrack) this.insideTheTrack = findInsideTheTrack()
    if (!this.insideTheTrack) {
      print(`${LOG_TAG} No InsideTheTrackInteraction found; the world never opens`)
      return
    }
    // For this album Jorge's script builds nothing of its own once the picture has grown.
    this.insideTheTrack.offerWorld("Flower Boy")
    const jorge = this.insideTheTrack.getSceneObject()
    this.jorgeHero = findByName(jorge, "TrackWorld")
    this.jorgeCard = findByName(jorge, "CoverCard")
    this.cardInteractable = this.jorgeCard
      ? (this.jorgeCard.getComponent(Interactable.getTypeName()) as Interactable)
      : null
    this.jorgeFace = this.jorgeCard ? findByName(this.jorgeCard, "CoverFace") : null
    // No glowing orb on the card: the card keeps showing the cover.
    if (this.dressJorgesBees) this.dressBees(jorge)
    this.protocol = new CaptureProtocol()
    this.mouth = new LyricMouth()
    this.guide = new GuideGesture()
    print(
      `${LOG_TAG} Ready: cover ${this.jorgeHero ? "found" : "MISSING"}, ` +
        `card ${this.jorgeCard ? "found" : "MISSING"}, Tyler ${this.tyler ? "found" : "MISSING"}`,
    )
  }

  // ------------------------------------------------------------------ building

  private buildSky(): void {
    this.skyObj = global.scene.createSceneObject("FlowerBoySky")
    this.skyObj.setParent(this.root)
    // No orb: the round sky backdrop is not shown. The world is the stage in the room.
    this.skyObj.enabled = false
    this.skyT = this.skyObj.getTransform()
    const textures: [Texture, number][] = [
      [this.skyLeft, 0],
      [this.skyRight, 0.5],
    ]
    for (const [tex, u0] of textures) {
      if (!tex) continue
      const mat = this.material.clone()
      mat.mainPass.baseTex = tex
      mat.mainPass.twoSided = true
      this.skyMats.push(mat)
      const half = sphereBuilder(LAT_STEPS, LON_STEPS, u0, u0 + 0.5, false)
      const obj = global.scene.createSceneObject("SkyHalf")
      obj.setParent(this.skyObj)
      const visual = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      visual.mesh = half.builder.getMesh()
      visual.mainMaterial = mat
      this.halves.push(half)
    }
    if (this.halves.length < 2) print(`${LOG_TAG} A sky half is missing; the sky has a gap`)

    // The orb's misty edge: a glowing band just inside the sky, added to what is behind.
    const glow = tryAsset(() => requireAsset("../Textures/OrbEdgeGlow.png"), "OrbEdgeGlow.png") as Texture
    this.edgeMat = this.material.clone()
    if (glow) this.edgeMat.mainPass.baseTex = glow
    this.edgeMat.mainPass.twoSided = true
    this.edgeMat.mainPass.blendMode = BlendMode.Add
    this.edgeMat.mainPass.depthWrite = false
    this.edgeBuilder = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
    ])
    this.edgeBuilder.topology = MeshTopology.Triangles
    this.edgeBuilder.indexType = MeshIndexType.UInt16
    const segs = 128
    const verts: number[] = []
    const idx: number[] = []
    for (let i = 0; i <= segs; i++) {
      verts.push(0, 0, 0, i / segs, 0, 0, 0, 0, i / segs, 1)
      if (i < segs) {
        const a = i * 2
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    }
    this.edgeBuilder.appendVerticesInterleaved(verts)
    this.edgeBuilder.appendIndices(idx)
    this.edgeBuilder.updateMesh()
    this.edgeObj = global.scene.createSceneObject("OrbEdge")
    this.edgeObj.setParent(this.skyObj)
    const ev = this.edgeObj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    ev.mesh = this.edgeBuilder.getMesh()
    ev.mainMaterial = this.edgeMat
  }

  private buildFieldMaterial(): void {
    const atlas = tryAsset(() => requireAsset("../Textures/PaintedSunflowerAtlas.png"), "PaintedSunflowerAtlas.png") as Texture
    if (!atlas) return
    const mat = this.material.clone()
    mat.mainPass.baseTex = atlas
    mat.mainPass.twoSided = true
    mat.mainPass.blendMode = BlendMode.Normal
    mat.mainPass.depthWrite = false
    this.cardMat = mat
    this.fieldTex = atlas
  }

  /**
   * One realistic bee, one unit long with its nose along +Z (as Jorge's bees expect), with
   * see-through wings that beat. Copies of it are the bees.
   */
  private buildBeeTemplate(): void {
    if (!this.beeModel) return
    const bee = global.scene.createSceneObject("RealBee")
    bee.setParent(this.getSceneObject())
    const body = this.beeModel.instantiate(bee)
    const k = 1 / BEE_LENGTH
    body.getTransform().setLocalScale(new vec3(k, k, k))
    const wingTex = tryAsset(() => requireAsset("../Textures/BeeWing.png"), "BeeWing.png") as Texture
    if (wingTex) {
      const mat = this.material.clone()
      mat.mainPass.baseTex = wingTex
      mat.mainPass.twoSided = true
      mat.mainPass.blendMode = BlendMode.Add
      mat.mainPass.depthWrite = false
      mat.mainPass.baseColor = new vec4(0.85, 0.85, 0.85, 1)
      const quad = wingQuad()
      for (const side of [1, -1]) {
        for (const ghost of [false, true]) {
          const pivot = global.scene.createSceneObject(side > 0 ? "WingL" : "WingR")
          pivot.setParent(bee)
          const pt = pivot.getTransform()
          pt.setLocalPosition(new vec3(WING_ROOT.x * side, WING_ROOT.y, WING_ROOT.z).uniformScale(k))
          const blade = global.scene.createSceneObject("Blade")
          blade.setParent(pivot)
          const v = blade.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
          v.mesh = quad
          v.mainMaterial = mat
          const bt = blade.getTransform()
          // Swept back from the root: the quad's +X (root to tip) out to its side and toward
          // the tail (-Z). A turn of a about +Y takes +X to (cos a, 0, -sin a).
          const a = 0.95
          bt.setLocalRotation(quat.angleAxis(side > 0 ? a : Math.PI - a, vec3.up()))
          bt.setLocalScale(new vec3(WING_LENGTH * k, 1, WING_LENGTH * k))
          if (ghost) pivot.name += "Ghost"
        }
      }
    }
    bee.enabled = false
    this.beeTemplate = bee
  }

  /** A copy of the bee under `parent`, its wings beating. */
  private makeBee(parent: SceneObject): SceneObject | null {
    if (!this.beeTemplate) return null
    const copy = parent.copyWholeHierarchy(this.beeTemplate)
    copy.setParent(parent)
    copy.enabled = true
    const t = copy.getTransform()
    t.setLocalPosition(vec3.zero())
    t.setLocalRotation(quat.quatIdentity())
    t.setLocalScale(vec3.one())
    const phase = Math.random() * 6.28
    for (let i = 0; i < copy.getChildrenCount(); i++) {
      const c = copy.getChild(i)
      if (c.name.indexOf("Wing") === 0) {
        this.wings.push({
          t: c.getTransform(),
          side: c.name.indexOf("WingL") === 0 ? 1 : -1,
          phase,
          ghost: c.name.indexOf("Ghost") > 0,
        })
      }
    }
    return copy
  }

  /** Jorge's bees keep their flight and their catch, and wear the realistic bee. */
  private dressBees(jorge: SceneObject): void {
    let n = 0
    const visit = (o: SceneObject) => {
      for (let i = 0; i < o.getChildrenCount(); i++) {
        const c = o.getChild(i)
        if (/^Bee\d+$/.test(c.name)) {
          for (let j = 0; j < c.getChildrenCount(); j++) c.getChild(j).enabled = false
          if (this.makeBee(c)) n++
        } else {
          visit(c)
        }
      }
    }
    visit(jorge)
    print(`${LOG_TAG} Dressed ${n} of Jorge's bees`)
  }

  /** A small glowing orb of the world where the card is, while the world is open. */
  private buildMiniOrb(card: SceneObject): void {
    const orb = global.scene.createSceneObject("MiniWorldOrb")
    orb.setParent(card)
    let i = 0
    for (const [mat, u0] of this.skyMats.map((m, j) => [m, j * 0.5] as [Material, number])) {
      const half = global.scene.createSceneObject(`MiniHalf${i++}`)
      half.setParent(orb)
      const v = half.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      v.mesh = sphereBuilder(24, 24, u0, u0 + 0.5, true).builder.getMesh()
      v.mainMaterial = mat
    }
    const ot = orb.getTransform()
    ot.setLocalScale(new vec3(MINI_ORB_RADIUS, MINI_ORB_RADIUS, MINI_ORB_RADIUS))
    const haloTex = tryAsset(() => requireAsset("../Textures/OrbHalo.png"), "OrbHalo.png") as Texture
    if (haloTex) {
      const mat = this.material.clone()
      mat.mainPass.baseTex = haloTex
      mat.mainPass.twoSided = true
      mat.mainPass.blendMode = BlendMode.Add
      mat.mainPass.depthWrite = false
      const halo = global.scene.createSceneObject("MiniOrbHalo")
      halo.setParent(card)
      const v = halo.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      v.mesh = centredQuad()
      v.mainMaterial = mat
      const s = MINI_ORB_RADIUS * 3.2
      halo.getTransform().setLocalScale(new vec3(s, s, 1))
      this.haloT = halo.getTransform()
      halo.enabled = false
    }
    orb.enabled = false
    this.miniOrb = orb
    this.miniOrbT = ot
  }

  // ------------------------------------------------------------------ frame

  private onUpdate(): void {
    const dt = Math.min(0.1, getDeltaTime())
    // Captured, the world holds still: it is locked.
    if (!this.frozen) this.time += dt
    this.flapWings()
    if (!this.camT || !this.insideTheTrack) return

    const stage = this.insideTheTrack.stageName
    const ours = this.insideTheTrack.showsBeeCover // Flower Boy is showing
    this.phaseTime += dt

    switch (this.phase) {
      case Phase.Off:
        if (stage === "Opening" && ours) this.begin()
        else if (stage === "Inside" && ours && this.insideTheTrack.worldOpen) {
          this.begin() // re-opened straight to Inside: no growing to follow
          this.startReveal()
        } else if (this.heroHidden && stage === "Ready") {
          // Jorge's picture is back on the card: his own again.
          if (this.jorgeHero) this.jorgeHero.enabled = true
          this.heroHidden = false
        }
        break
      case Phase.Growing:
        if (stage !== "Opening" && stage !== "Inside") this.startCollapse()
        else if (stage === "Inside" || this.phaseTime >= GROW_MAX_S) this.startReveal()
        break
      case Phase.Open:
      case Phase.Captured:
        // Growing gives way to Open after GROW_MAX_S even if the card is still Opening: that is
        // no reason to close, or the world shuts and reopens before the wearer is let in.
        if ((stage !== "Inside" && stage !== "Opening") || !ours) this.startCollapse()
        else if (this.phase === Phase.Open && !this.said && this.revealTime > 4) {
          // Shown in Jorge's line above the card, as his own news is.
          this.said = true
          this.tell(SAY_CAPTURE)
        }
        break
      case Phase.Gathered:
      case Phase.Returning:
        if (stage !== "Inside" && this.phase === Phase.Gathered) {
          if (this.cloud) this.cloud.visible = false
          this.showFace(true)
          this.holdCard(false)
          this.setPhase(Phase.Off)
        }
        break
      case Phase.Collapsing:
        if (this.phaseTime >= COLLAPSE_S) this.close()
        break
    }
    // During the lag the world is a stalled frame: nothing in it is updated.
    const world = this.phase !== Phase.Off && this.phase !== Phase.Gathered && this.phase !== Phase.Returning
    if (world && !this.frozen) this.updateWorld(dt)
    this.updateMouth(dt)
    this.updateParticles(dt)
    this.updateCapture(dt)
  }

  private setPhase(p: Phase): void {
    this.phase = p
    this.phaseTime = 0
  }

  private updateWorld(dt: number): void {
    this.frame++
    const cam = this.camT.getWorldPosition()
    // Pulled in, the world goes into the captured picture; let go, it comes back out.
    this.gather = 0 // nothing is gathered in: the world breaks where it stands
    const g = easeInOutCubic(this.gather)

    this.enter += dt
    const collapse = this.phase === Phase.Collapsing ? easeInOutCubic(clamp01(this.phaseTime / COLLAPSE_S)) : 0
    this.standing = (1 - collapse) * (1 - g)
    // The background comes last: a round backdrop behind the stage.
    const sky = BACKDROP * easeInOutCubic(clamp01((this.enter - SKY_AT_S) / REVEAL_S))
    if (this.phase === Phase.Collapsing) {
      this.openAngle = this.collapseFrom * (1 - collapse)
    } else if (this.phase === Phase.Growing || this.phase === Phase.Open) {
      this.openAngle = sky
    }
    if (this.phase !== Phase.Growing) this.revealTime += dt
    this.angle = this.openAngle * (1 - g)

    // The sky is far away: it stays centred on the head while the wearer walks.
    this.skyT.setWorldPosition(cam)
    this.showSky(this.angle)
    this.updateTyler(cam, dt, g)
    this.updateFlowers(cam, dt)
    this.updateCards(cam, dt)
    this.updateBees()
  }

  /** Shows the sky out to `angle` round the orb's centre, with its glowing edge there. */
  private showSky(angle: number): void {
    const c = this.centre
    if (Math.abs(angle - this.shownAngle) < 0.004 && this.shownCentre.distance(c) < 0.002) return
    this.shownAngle = angle
    this.shownCentre = c
    const full = angle >= Math.PI
    const cosA = Math.cos(angle)
    for (const half of this.halves) {
      const b = half.builder
      const idx: number[] = []
      const row = LON_STEPS + 1
      const dirs = half.cellDirs
      for (let i = 0; i < LAT_STEPS; i++) {
        for (let j = 0; j < LON_STEPS; j++) {
          const n = (i * LON_STEPS + j) * 3
          if (!full && dirs[n] * c.x + dirs[n + 1] * c.y + dirs[n + 2] * c.z < cosA) continue
          const a = i * row + j
          idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row)
        }
      }
      if (b.getIndicesCount() > 0) b.eraseIndices(0, b.getIndicesCount())
      if (idx.length > 0) b.appendIndices(idx)
      b.updateMesh()
    }
    // The edge glows while the orb is small, and fades as it closes round the wearer.
    // No glowing rim: the backdrop's edge is the painting's own.
    const glow = 0 * clamp01((2.8 - angle) / 0.6)
    this.edgeObj.enabled = glow > 0.01
    if (this.edgeObj.enabled) {
      this.edgeObj.getTransform().setLocalRotation(quat.lookAt(c, Math.abs(c.y) > 0.95 ? vec3.forward() : vec3.up()))
      this.edgeMat.mainPass.baseColor = new vec4(glow, glow, glow, 1)
      const segs = 128
      const r = 0.985
      // A small orb gets a narrower edge, so it stays a soft rim and not a blob.
      const width = Math.min(EDGE_WIDTH, angle * 0.35)
      const a0 = Math.max(0.001, angle - width)
      const a1 = Math.min(Math.PI - 0.001, angle + width * 0.6)
      for (let i = 0; i <= segs; i++) {
        const t = (i / segs) * 2 * Math.PI
        const co = Math.cos(t)
        const si = Math.sin(t)
        this.edgeBuilder.setVertexInterleaved(i * 2, [Math.sin(a0) * co * r, Math.sin(a0) * si * r, Math.cos(a0) * r, i / segs, 0])
        this.edgeBuilder.setVertexInterleaved(i * 2 + 1, [Math.sin(a1) * co * r, Math.sin(a1) * si * r, Math.cos(a1) * r, i / segs, 1])
      }
      this.edgeBuilder.updateMesh()
    }
  }

  /**
   * How far up a sunflower is, 0 to 1 and a little over as it springs up: it starts
   * `at` seconds into the way in, and goes down again as the world closes.
   */
  private risen(at: number): number {
    return popUp(clamp01((this.enter - at) / FLOWER_RISE_S)) * this.standing
  }

  private updateTyler(cam: vec3, dt: number, gathered: number): void {
    if (!this.tyler) return
    const t = this.tyler.getTransform()
    // He comes up after the sunflowers, life size, out of the floor: nothing of him before his beat.
    const up = popUp(clamp01((this.enter - TYLER_AT_S) / TYLER_RISE_S))
    this.tyler.enabled = up > 0 && gathered < 0.98 && this.phase !== Phase.Collapsing
    if (!this.tyler.enabled) return

    let pos = this.tylerTo
    let s = up
    // Gathered, he goes into the fist with the rest.
    if (gathered > 0) {
      pos = vec3.lerp(pos, this.capturePoint, gathered)
      s *= 1 - gathered
    }
    t.setWorldPosition(pos)
    t.setWorldScale(this.tylerBaseScale.uniformScale(Math.max(0.001, s)))

    const k = easeInOutCubic(clamp01((this.revealTime - this.turnAfter) / Math.max(0.01, this.turnSeconds)))
    if (this.phase !== Phase.Growing && k >= 1) {
      // Turned: from now on he keeps facing the wearer, wherever they walk.
      const toWearer = flat(cam.sub(t.getWorldPosition()))
      if (toWearer.length > 1) {
        const want = quat.lookAt(toWearer.normalize(), vec3.up())
        this.facingRot = quat.slerp(this.facingRot, want, Math.min(1, dt * 2.5))
      }
    }
    t.setWorldRotation(this.phase === Phase.Growing ? this.awayRot : quat.slerp(this.awayRot, this.facingRot, k))
  }

  /** How far (as a top offset, cm) a plant of height h at base bends: wind plus the wearer. */
  private bend(base: vec3, h: number, phase: number, push: vec3, cam: vec3, dt: number): vec3 {
    const sway = (Math.sin(this.time * 0.8 + phase) * 0.6 + Math.sin(this.time * 1.9 + phase * 1.7) * 0.25) * 0.06 * h
    const away = flat(base.sub(cam))
    const d = away.length
    let target = vec3.zero()
    if (d < this.pushRadius && d > 0.01) {
      const k = 1 - d / this.pushRadius
      target = away.uniformScale((k * k * 0.6 * h) / d)
    }
    // Springs out of the way quickly and back slowly.
    const rate = target.length > push.length ? 8 : 2.5
    const next = vec3.lerp(push, target, Math.min(1, dt * rate))
    push.x = next.x
    push.y = 0
    push.z = next.z
    return WIND.uniformScale(sway).add(push)
  }

  private updateFlowers(cam: vec3, dt: number): void {
    for (const f of this.flowers) {
      const shown = this.risen(f.at)
      const obj = f.t.getSceneObject()
      obj.enabled = shown > 0.01
      if (!obj.enabled) continue
      f.t.setWorldScale(f.scale.uniformScale(Math.max(0.01, shown)))
      const o = this.bend(f.base, f.h, f.phase, f.push, cam, dt)
      const len = o.length
      let rot = f.rot
      if (len > 0.01) {
        // Tip the top toward o: about the horizontal axis at right angles to it.
        const axis = vec3.up().cross(o.uniformScale(1 / len))
        rot = quat.angleAxis(Math.atan2(len, f.h), axis).multiply(f.rot)
      }
      f.t.setWorldRotation(rot)
    }
  }

  private updateCards(cam: vec3, dt: number): void {
    const b = this.cardBuilder
    if (!b) return
    for (let i = 0; i < this.cards.length; i++) {
      const c = this.cards[i]
      let to = flat(cam.sub(c.base))
      to = to.length > 0.01 ? to.normalize() : new vec3(0, 0, 1)
      // Turned to face the wearer, upright (round the vertical only).
      const rise = this.risen(c.at)
      const right = new vec3(to.z, 0, -to.x).uniformScale(c.w * 0.5 * Math.max(0.001, rise))
      const o = this.bend(c.base, c.h, c.phase, c.push, cam, dt)
      const h = c.h * rise
      const drop = (o.length * o.length) / (2 * Math.max(1, c.h))
      const mid = c.base.add(new vec3(0, h * 0.5, 0)).add(o.uniformScale(0.3 * rise))
      const top = c.base.add(new vec3(0, h - drop * rise, 0)).add(o.uniformScale(rise))
      const vMid = (c.vTop + c.vBottom) * 0.5
      const n = i * 6
      setVert(b, n + 0, c.base.sub(right), c.u0, c.vBottom)
      setVert(b, n + 1, c.base.add(right), c.u1, c.vBottom)
      setVert(b, n + 2, mid.sub(right), c.u0, vMid)
      setVert(b, n + 3, mid.add(right), c.u1, vMid)
      setVert(b, n + 4, top.sub(right), c.u0, c.vTop)
      setVert(b, n + 5, top.add(right), c.u1, c.vTop)
    }
    // See-through cut-outs must draw back to front: re-sort now and then as the wearer moves.
    if (this.frame % 4 === 1) {
      const order = this.cards.map((c, i) => ({i, d: c.base.distanceSquared(cam)}))
      order.sort((a, z) => z.d - a.d)
      const idx: number[] = []
      for (const {i} of order) {
        const n = i * 6
        idx.push(n, n + 1, n + 3, n, n + 3, n + 2, n + 2, n + 3, n + 5, n + 2, n + 5, n + 4)
      }
      if (b.getIndicesCount() > 0) b.eraseIndices(0, b.getIndicesCount())
      b.appendIndices(idx)
    }
    b.updateMesh()
  }

  private updateBees(): void {
    const out = this.angle > 1.6
    for (const bee of this.bees) {
      const obj = bee.t.getSceneObject()
      obj.enabled = out
      if (!out) continue
      const a = this.time * bee.speed + bee.phase
      const pos = new vec3(
        bee.cx + Math.cos(a) * bee.rx,
        bee.y + Math.sin(a * 2.3 + bee.phase) * 25,
        bee.cz + Math.sin(a) * bee.rz,
      )
      const vel = new vec3(-Math.sin(a) * bee.rx, 0, Math.cos(a) * bee.rz).uniformScale(Math.sign(bee.speed))
      bee.t.setWorldPosition(pos)
      if (vel.length > 0.001) bee.t.setWorldRotation(quat.lookAt(vel.normalize(), vec3.up()))
    }
  }

  /** Every bee's wings beat, with a fainter copy half a beat behind for the blur. */
  private flapWings(): void {
    const beat = this.time * WING_BEAT_HZ * 2 * Math.PI
    if (this.wings.some((w) => isNull(w.t))) this.wings = this.wings.filter((w) => !isNull(w.t))
    for (const w of this.wings) {
      const a = 0.35 + 0.6 * Math.sin(beat + w.phase + (w.ghost ? Math.PI * 0.6 : 0))
      w.t.setLocalRotation(quat.angleAxis(a * w.side, vec3.forward()))
    }
  }

  // ------------------------------------------------------------------ singing

  /** Tyler's jaw follows the lyrics of what is playing while he is out. */
  private updateMouth(dt: number): void {
    const mouth = this.mouth
    if (!mouth || !this.jaw) return
    const spotify = (this.insideTheTrack as any)?.spotify
    mouth.setBridge(spotify && spotify.bridge ? spotify.bridge : null)
    const out =
      (this.phase === Phase.Growing || this.phase === Phase.Open || this.phase === Phase.Captured) &&
      !!this.tyler &&
      this.tyler.enabled
    const want = mouth.update(dt, out)
    if (this.frozen) return // the lag holds his face too
    // Opens fast, closes a little slower, as a mouth does.
    const rate = want > this.jawOpen ? 30 : 16
    this.jawOpen += (want - this.jawOpen) * Math.min(1, dt * rate)
    this.jaw.setLocalRotation(quat.angleAxis(this.jawOpen * JAW_OPEN_RAD, JAW_AXIS))
  }

  // ------------------------------------------------------------------ the blue particles

  /**
   * The cover as blue points of light, both ways (ParticleCloud). Out: Jorge's pinch on the
   * phone's picture breaks it into the points, which gather at the pinch and, let go, carry
   * out to where the world comes up. Back: the captured world rises as the points, which
   * gather just outside the phone; an open hand guiding them toward it sends them into the
   * middle of its screen, where the picture is rebuilt from them, and as the last goes in
   * the music stops. Jorge's own square pieces are not drawn for this album meanwhile.
   */
  private updateParticles(dt: number): void {
    const cloud = this.makeCloud()
    if (!cloud || !this.jorgeCard) return
    const j = this.insideTheTrack as any
    const stage = this.insideTheTrack.stageName
    const ours = this.insideTheTrack.showsBeeCover
    const card = this.cardFrame()
    if (this.grid && j.cover) this.grid.picture = j.cover as Texture
    if (this.particleMat && j.cover) {
      // nothing: the points are blue whatever the cover; the grid carries its colours
    }

    // Out of the phone (Jorge's stages), for this album.
    const outbound = ours && (stage === "Carrying" || stage === "Returning" || stage === "Opening")
    this.hideJorgeDust(outbound)
    if (stage !== this.lastStage) {
      const was = this.lastStage
      this.lastStage = stage
      if (ours && stage === "Carrying") {
        // The picture leaves the screen as the points: coarser and coarser, then gone.
        cloud.riseFromPicture(card.pos, card.right, card.up, card.width)
        cloud.centre = card.pos.add(card.normal.uniformScale(2))
        cloud.radius = 4.5
        cloud.sizeScale = 1
        cloud.glow = 1
        this.outTime = 0
        this.showFace(false)
        this.gridDir = -1
        this.gridTime = 0
      } else if (ours && stage === "Returning" && was === "Carrying") {
        cloud.streamInto(card.pos, card.normal)
        this.gridDir = 1
      } else if (ours && stage === "Opening") {
        this.outTime = 0
        this.worldFrom = cloud.centre
      } else if (stage === "Ready" && this.phase === Phase.Off) {
        this.showFace(true)
        this.grid?.hide()
      }
    }
    this.outTime += dt

    if (ours && stage === "Carrying") {
      const hand = j.carryPos as vec3
      if (hand) cloud.centre = vec3.lerp(cloud.centre, hand, Math.min(1, dt * 14))
    } else if (ours && stage === "Opening" && cloud.visible && this.phase !== Phase.Gathered) {
      // Out into the world: the cloud carries to where it stands, widens, and is spent there.
      const head = this.camT.getWorldPosition()
      const out = flat(this.insideTheTrack.roomAhead).normalize()
      const stagePos = head.add(out.uniformScale(STAGE_AHEAD * 0.85)).add(new vec3(0, -50, 0))
      const k = easeInOutCubic(clamp01(this.outTime / WORLD_CARRY_S))
      cloud.centre = vec3.lerp(this.worldFrom, stagePos, k)
      cloud.radius = 4.5 + 70 * k
      cloud.sizeScale = 1 + 3 * k
      const spent = clamp01((this.outTime - WORLD_CARRY_S * 0.8) / 0.5)
      cloud.glow = 1 - spent
      if (spent >= 1) cloud.visible = false
    }

    // The picture on the phone, breaking up as it leaves or rebuilt as it comes back.
    this.updateGrid(dt, cloud, card)

    // Back into the phone.
    if (this.phase === Phase.Gathered) {
      const k = easeInOutCubic(clamp01(this.phaseTime / GATHER_S))
      cloud.centre = card.pos.add(card.normal.uniformScale(CLOUD_OUT)).add(card.up.uniformScale(4))
      cloud.radius = 6 + 40 * (1 - k)
      cloud.sizeScale = 1 + 2.5 * (1 - k)
      const eye = this.camT.getWorldPosition()
      const armed = this.phaseTime > GATHER_S * 0.8
      const guided = this.guide ? this.guide.update(dt, card.pos, armed) : false
      const pinched = this.protocol ? this.protocol.update(dt, eye, this.camT.back, armed) !== null : false
      if (guided || pinched || this.phaseTime > GATHERED_WAIT_S) this.startReturn(card, guided ? "guided" : pinched ? "pinched" : "waited")
    } else if (this.phase === Phase.Returning) {
      if (cloud.left === 0) this.finishReturn()
    }
    cloud.update(dt, this.camT.right, this.camT.up)
  }

  /** The world, encoded, rises as the points and gathers just outside the phone. */
  private gatherWorld(): void {
    const cloud = this.makeCloud()
    if (!cloud) return
    const rand = Math.random
    const tyler = this.tylerTo
    const out = this.out
    const across = new vec3(-out.z, 0, out.x)
    // Where the world was: Tyler, the patch round him, the sky behind.
    cloud.riseFrom(() => {
      const r = rand()
      if (r < 0.3) return tyler.add(new vec3((rand() - 0.5) * 50, rand() * 180, (rand() - 0.5) * 30))
      if (r < 0.75) {
        return tyler
          .add(across.uniformScale((rand() - 0.5) * 2 * STAGE_ACROSS))
          .add(out.uniformScale((rand() - 0.5) * 2 * STAGE_DEEP))
          .add(new vec3(0, rand() * 90, 0))
      }
      return tyler.add(across.uniformScale((rand() - 0.5) * 120)).add(new vec3(0, rand() * 200, 0))
    })
    cloud.centre = this.cardFrame().pos
    cloud.glow = 1
    this.clearWorld()
    this.holdCard(true)
    this.showFace(false)
    this.guide?.reset()
    this.setPhase(Phase.Gathered)
    this.tell(SAY_GUIDE)
    print(`${LOG_TAG} The world is points of light, gathering by the phone`)
  }

  private startReturn(card: CardFrame, why: string): void {
    const cloud = this.cloud
    if (!cloud) return
    cloud.streamInto(card.pos, card.normal)
    this.gridDir = 1
    this.setPhase(Phase.Returning)
    this.tell("")
    print(`${LOG_TAG} Back into the phone (${why})`)
  }

  /** The last point is in: the picture is whole, the music stops, the world is closed. */
  private finishReturn(): void {
    if (this.cloud) this.cloud.visible = false
    this.grid?.hide()
    this.showFace(true)
    this.closeJorge()
    this.holdCard(false)
    this.setPhase(Phase.Off)
    print(`${LOG_TAG} Back in the phone: music stopped`)
  }

  /** Coarse to whole as the points come in; whole to nothing as they leave. */
  private updateGrid(dt: number, cloud: ParticleCloud, card: CardFrame): void {
    const grid = this.grid
    if (!grid) return
    this.gridTime += dt
    let level = 0
    if (this.gridDir < 0) {
      const steps = [32, 16, 8, 4, 0]
      level = steps[Math.min(steps.length - 1, Math.floor(this.gridTime / 0.08))]
      if (level === 0) this.gridDir = 0
    } else if (this.gridDir > 0) {
      const f = cloud.entered / Math.max(1, cloud.count)
      level = f < 0.12 ? 0 : f < 0.3 ? 4 : f < 0.5 ? 8 : f < 0.7 ? 16 : f < 0.9 ? 32 : 64
      if (cloud.left === 0) {
        level = 0
        this.gridDir = 0
        this.showFace(true)
      }
    }
    grid.show(level, card.width)
  }

  private cardFrame(): CardFrame {
    const t = this.jorgeCard!.getTransform()
    const eye = this.camT.getWorldPosition()
    let n = t.forward
    if (n.dot(eye.sub(t.getWorldPosition())) < 0) n = n.uniformScale(-1)
    return {pos: t.getWorldPosition(), right: t.right, up: t.up, normal: n, width: CARD_SIZE * t.getWorldScale().x}
  }

  private makeCloud(): ParticleCloud | null {
    if (this.cloud) return this.cloud
    const dots = tryAsset(() => requireAsset("../Textures/ParticleDots.png"), "ParticleDots.png") as Texture
    if (!dots || !this.jorgeCard) return null
    const mat = this.material.clone()
    mat.mainPass.baseTex = dots
    mat.mainPass.blendMode = BlendMode.Add
    mat.mainPass.depthWrite = false
    mat.mainPass.twoSided = true
    this.particleMat = mat
    this.cloud = new ParticleCloud(this.particleHolder, mat, PARTICLE_COUNT)
    this.cloud.glow = 1
    const gmat = this.material.clone()
    gmat.mainPass.twoSided = true
    this.grid = new PictureGrid(this.jorgeCard, gmat)
    this.grid.object.getTransform().setLocalPosition(new vec3(0, 0, 0.2))
    return this.cloud
  }

  /** Jorge's square pieces are not drawn while ours stand in for them. */
  private hideJorgeDust(hide: boolean): void {
    if (!this.jorgeDust) {
      const o = findByName(this.insideTheTrack.getSceneObject(), "CoverDust")
      this.jorgeDust = o ? (o.getComponent("Component.RenderMeshVisual") as RenderMeshVisual) : null
    }
    if (this.jorgeDust && this.jorgeDust.enabled === hide) this.jorgeDust.enabled = !hide
  }

  /** The picture on the phone (Jorge's card face): gone while it is out of the phone. */
  private showFace(on: boolean): void {
    if (this.jorgeFace && this.jorgeFace.enabled !== on) this.jorgeFace.enabled = on
  }

  // ------------------------------------------------------------------ the capture

  /**
   * PINCH, then CAPTURE, LAG, BREAK, PIXELATE. One pinch, on the cover or toward the world,
   * and the rest is the world's reaction, in place: nothing shrinks, flies or is pulled in.
   */
  private updateCapture(dt: number): void {
    const protocol = this.protocol
    if (!protocol) return
    const eye = this.camT.getWorldPosition()
    const armed = this.phase === Phase.Open && this.revealTime > 1 && this.insideTheTrack.stageName === "Inside"
    // While a pinch captures, the cover card does not take it as "put it back".
    if (this.phase === Phase.Open || this.phase === Phase.Captured) this.holdCard(armed || this.phase === Phase.Captured)
    // (While the points wait by the phone, the pinch is read there instead.)
    const event = this.phase === Phase.Gathered ? null : protocol.update(dt, eye, this.camT.back, armed)
    if (event) this.capture(event.point, event.dir)
    if (this.phase === Phase.Captured) this.updateBreak()
  }

  /** The fingers met: the capture seems to have worked. Then it lags, and the world breaks. */
  private capture(point: vec3, dir: vec3): void {
    this.captureDir = dir
    this.lagSample = -1
    this.levels = [0, 0, 0]
    // Each part breaks a little later the further it is from where the pinch pointed.
    const eye = this.camT.getWorldPosition()
    const delay = (at: vec3) => dir.angleTo(at.sub(eye).normalize()) * BREAK_SPREAD_S
    const sky = this.skyT.getWorldRotation().multiplyVec3(this.centre)
    this.breakDelay = [
      delay(this.tylerTo.add(new vec3(0, 120, 0))), // Tyler
      delay(this.tylerTo.add(new vec3(0, 60, 0))), // the sunflowers round him
      dir.angleTo(sky) * BREAK_SPREAD_S, // the sky behind
    ]
    this.setPhase(Phase.Captured)
    this.tell("")
    print(`${LOG_TAG} Captured: pinch at ${fmt(point)}`)
  }

  /** The lag (a stalled frame, then catching up), then the cascade down to pixels. */
  private updateBreak(): void {
    const t = this.phaseTime
    const lagging = t >= LAG_AT_S && t < LAG_AT_S + LAG_S
    if (lagging !== this.lagging) {
      this.lagging = lagging
      if (lagging) {
        this.pauseTyler(true)
        this.sampleHead()
      } else {
        this.pauseTyler(false)
        this.rootT.setWorldPosition(vec3.zero())
        this.rootT.setWorldRotation(quat.quatIdentity())
      }
    }
    if (lagging) {
      // The world drops frames: it is held where the head was, then jumps to catch up.
      const into = t - LAG_AT_S
      const catches = LAG_CATCHUPS.filter((c) => into >= c).length
      if (catches !== this.lagSample) {
        this.lagSample = catches
        if (catches > 0) this.sampleHead()
      }
      const rot = this.camT.getWorldRotation().multiply(this.heldRot.invert())
      this.rootT.setWorldRotation(rot)
      this.rootT.setWorldPosition(this.camT.getWorldPosition().sub(rot.multiplyVec3(this.heldPos)))
    }
    // The cascade: each part steps down through the levels, from where the pinch pointed out.
    for (let part = 0; part < 3; part++) {
      const since = t - BREAK_AT_S - this.breakDelay[part]
      const level = since < 0 ? 0 : Math.min(RASTER_LEVELS, 1 + Math.floor(since / STEP_S))
      if (level !== this.levels[part]) {
        this.levels[part] = level
        this.rasterize(part, level)
      }
    }
    // Encoded, it holds a moment, then rises as the points and gathers by the phone.
    const done = BREAK_AT_S + Math.max(...this.breakDelay) + RASTER_LEVELS * STEP_S
    if (t > done + ENCODED_HOLD_S) this.gatherWorld()
  }

  /** The world is frozen during the lag: its own clock, Tyler's animation and every update stop. */
  private get frozen(): boolean {
    return this.phase === Phase.Captured && this.lagging
  }

  private sampleHead(): void {
    this.heldPos = this.camT.getWorldPosition()
    this.heldRot = this.camT.getWorldRotation()
  }

  /** Part 0 Tyler, 1 the sunflowers, 2 the sky: shown at `level`, 0 as painted, 1 to 4 ever coarser. */
  private rasterize(part: number, level: number): void {
    const pick = (set: Texture[], original: Texture | null) => (level > 0 && set[level - 1] ? set[level - 1] : original)
    if (part === 2) {
      if (this.skyMats[0]) this.skyMats[0].mainPass.baseTex = pick(this.rasterSkyL, this.skyLeft)
      if (this.skyMats[1]) this.skyMats[1].mainPass.baseTex = pick(this.rasterSkyR, this.skyRight)
    } else if (part === 1) {
      if (this.cardMat) this.cardMat.mainPass.baseTex = pick(this.rasterField, this.fieldTex)
    } else {
      for (const m of this.tylerMats) {
        try {
          m.material.mainPass.baseTex = pick(this.rasterTyler, m.original)
        } catch (e) {
          // A material with no base texture keeps its look.
        }
      }
    }
  }

  private unrasterize(): void {
    for (let part = 0; part < 3; part++) this.rasterize(part, 0)
    this.levels = [0, 0, 0]
    if (this.lagging) {
      this.lagging = false
      this.pauseTyler(false)
    }
    this.rootT.setWorldPosition(vec3.zero())
    this.rootT.setWorldRotation(quat.quatIdentity())
  }

  private pauseTyler(pause: boolean): void {
    for (const p of this.tylerPlayers) {
      if (pause) p.pauseAll()
      else p.resumeAll()
    }
  }

  /** Jorge's card ignores pinches while `hold`: a pinch on it then captures, not closes. */
  private holdCard(hold: boolean): void {
    if (!this.jorgeCard || this.cardHeld === hold) return
    this.cardHeld = hold
    if (this.cardInteractable) this.cardInteractable.enabled = !hold
    // Without its collider the card cannot be aimed at at all, whatever the Interaction Kit does.
    for (const c of this.jorgeCard.getComponents("Physics.ColliderComponent") as ColliderComponent[]) c.enabled = !hold
  }

  /**
   * Closes Jorge's side as a pinch on his card would (his own close, which puts the music
   * back as it was), keeps his pieces out of sight, and stops the music.
   */
  private closeJorge(): void {
    // His script's own members, used as they are: nothing of his is changed.
    const j = this.insideTheTrack as any
    const started = j.startedMusic === true
    if (this.insideTheTrack.stageName === "Inside" && typeof j.close === "function") {
      j.close()
      if (typeof j.thinDust === "function") j.thinDust(0)
    }
    const spotify = j.spotify
    if (!started && spotify && typeof spotify.isLoggedIn === "function" && spotify.isLoggedIn()) {
      spotify.pause()
      j.playing = false
    }
  }

  private tell(words: string): void {
    const j = this.insideTheTrack as any
    if (typeof j.say === "function") j.say(words, words ? 10 : 0)
  }

  /** Tyler's materials, each his own copy, with the base texture each had. */
  private collectTyler(): void {
    if (!this.tyler) return
    const visit = (o: SceneObject) => {
      for (const v of o.getComponents("Component.RenderMeshVisual") as RenderMeshVisual[]) {
        const material = v.mainMaterial ? v.mainMaterial.clone() : null
        if (!material) continue
        v.mainMaterial = material
        let original: Texture | null = null
        try {
          original = material.mainPass.baseTex
        } catch (e) {
          original = null
        }
        this.tylerMats.push({material, original})
      }
      for (const p of o.getComponents("Component.AnimationPlayer") as AnimationPlayer[]) this.tylerPlayers.push(p)
      for (let i = 0; i < o.getChildrenCount(); i++) visit(o.getChild(i))
    }
    visit(this.tyler)
  }

  /** The textures the world breaks down through, coarser at each level. */
  private loadRaster(): void {
    const t = (load: () => Asset, name: string) => tryAsset(load, name) as Texture
    this.rasterSkyL = [
      t(() => requireAsset("../Textures/Raster/SkyL_1.jpg"), "SkyL_1.jpg"),
      t(() => requireAsset("../Textures/Raster/SkyL_2.jpg"), "SkyL_2.jpg"),
      t(() => requireAsset("../Textures/Raster/SkyL_3.jpg"), "SkyL_3.jpg"),
      t(() => requireAsset("../Textures/Raster/SkyL_4.jpg"), "SkyL_4.jpg"),
    ]
    this.rasterSkyR = [
      t(() => requireAsset("../Textures/Raster/SkyR_1.jpg"), "SkyR_1.jpg"),
      t(() => requireAsset("../Textures/Raster/SkyR_2.jpg"), "SkyR_2.jpg"),
      t(() => requireAsset("../Textures/Raster/SkyR_3.jpg"), "SkyR_3.jpg"),
      t(() => requireAsset("../Textures/Raster/SkyR_4.jpg"), "SkyR_4.jpg"),
    ]
    this.rasterField = [
      t(() => requireAsset("../Textures/Raster/Field_1.png"), "Field_1.png"),
      t(() => requireAsset("../Textures/Raster/Field_2.png"), "Field_2.png"),
      t(() => requireAsset("../Textures/Raster/Field_3.png"), "Field_3.png"),
      t(() => requireAsset("../Textures/Raster/Field_4.png"), "Field_4.png"),
    ]
    this.rasterTyler = [
      t(() => requireAsset("../Textures/Raster/Tyler_1.png"), "Tyler_1.png"),
      t(() => requireAsset("../Textures/Raster/Tyler_2.png"), "Tyler_2.png"),
      t(() => requireAsset("../Textures/Raster/Tyler_3.png"), "Tyler_3.png"),
      t(() => requireAsset("../Textures/Raster/Tyler_4.png"), "Tyler_4.png"),
    ]
  }

  /** The card shows a small glowing orb of the world while it is open. */
  private updateMiniOrb(): void {
    if (!this.miniOrb || !this.miniOrbT) return
    const on = this.phase === Phase.Growing || this.phase === Phase.Open || this.phase === Phase.Captured
    if (this.miniOrb.enabled !== on) {
      this.miniOrb.enabled = on
      if (this.haloT) this.haloT.getSceneObject().enabled = on
      // The cover on the card is not darkened while the world is open: it is not there.
      if (this.jorgeFace) this.jorgeFace.enabled = !on
    }
    if (!on) return
    const grow = easeInOutCubic(clamp01(this.phaseTime / 0.6))
    const r = MINI_ORB_RADIUS * (this.phase === Phase.Growing ? grow : 1)
    this.miniOrbT.setLocalScale(new vec3(r, r, r))
    this.miniOrbT.setLocalRotation(quat.angleAxis(this.time * 0.4, vec3.up()))
    if (this.haloT) {
      const p = this.haloT.getWorldPosition()
      const toCam = this.camT.getWorldPosition().sub(p)
      if (toCam.length > 0.01) this.haloT.setWorldRotation(quat.lookAt(toCam.normalize(), vec3.up()))
      const pulse = 1 + 0.06 * Math.sin(this.time * 2.4)
      const s = MINI_ORB_RADIUS * 3.2 * pulse * (r / MINI_ORB_RADIUS)
      this.haloT.setLocalScale(new vec3(s, s, 1))
    }
  }

  // ------------------------------------------------------------------ open and close

  /**
   * Jorge's cover was let go: his picture (and the portal window it grows into) is hidden for
   * good, and the orb grows in its place with the 3D Tyler in it.
   */
  private begin(): void {
    const head = this.camT.getWorldPosition()
    this.head0 = head
    this.ground = head.y - this.eyeHeight
    let out = flat(this.insideTheTrack.roomAhead)
    out = out.length > 0.01 ? out.normalize() : flat(this.camT.back).normalize()
    this.out = out
    if (this.jorgeHero) {
      this.jorgeHero.enabled = false
      this.heroHidden = true
    }

    // The sky's middle (u = 0.5) lands straight ahead.
    this.skyT.setWorldPosition(head)
    this.skyT.setWorldRotation(quat.lookAt(out, vec3.up()))
    this.skyT.setLocalScale(new vec3(this.radius, this.radius, this.radius))
    // The backdrop's middle: just above the way to the stage.
    const middle = new vec3(out.x, BACKDROP_RISE, out.z).normalize()
    this.centre = this.skyT.getWorldRotation().invert().multiplyVec3(middle)
    this.shownAngle = -1
    this.gather = 0
    this.enter = 0
    this.standing = 1
    this.revealTime = 0
    this.said = false
    this.said2 = false
    this.root.enabled = true

    // The stage: Tyler in the middle of the patch.
    const stage = head.add(out.uniformScale(STAGE_AHEAD))
    this.tylerTo = new vec3(stage.x, this.ground, stage.z)
    if (this.tyler) {
      // A model faces its +Z: away from the wearer first, as on the cover, then back at them.
      this.awayRot = quat.lookAt(out, vec3.up())
      this.facingRot = quat.lookAt(out.uniformScale(-1), vec3.up())
      this.tyler.getTransform().setWorldRotation(this.awayRot)
    }

    const rand = seeded(7)
    const across = new vec3(-out.z, 0, out.x)
    const spot: Spot = () => {
      const a = rand() * 2 * Math.PI
      const far = Math.sqrt(rand())
      const along = Math.sin(a) * far
      const at = this.tylerTo
        .add(across.uniformScale(Math.cos(a) * far * STAGE_ACROSS))
        .add(out.uniformScale(along * STAGE_DEEP))
      return {at, far, back: (along + 1) / 2}
    }
    const clear = (p: vec3, room: number) => p.distance(this.tylerTo) < TYLER_ROOM + room // round Tyler
    if (this.modelSunflowers) this.plantFlowers(head, rand, spot, clear)
    this.plantCards(head, rand, spot, clear)
    this.releaseBees(head, rand)
    this.setPhase(Phase.Growing)
    this.updateWorld(0)
    print(
      `${LOG_TAG} World opening out of the cover: ${this.cards.length} painted sunflowers, ` +
        `${this.flowers.length} 3D, ${this.bees.length} bees`,
    )
  }

  /** The picture has grown and stands where it will: from here the way in no longer follows it. */
  private startReveal(): void {
    this.revealTime = 0
    this.setPhase(Phase.Open)
    print(`${LOG_TAG} Cover grown, ${this.enter.toFixed(1)} s into the way in; Tyler stands at ${fmt(this.tylerTo)}`)
  }

  private startCollapse(): void {
    this.collapseFrom = this.angle
    this.gather = 0
    this.setPhase(Phase.Collapsing)
    print(`${LOG_TAG} World closing from the card`)
  }

  private close(): void {
    this.clearWorld()
    // Jorge's picture stays hidden until it is back on his card (see Phase.Off).
    this.setPhase(Phase.Off)
    print(`${LOG_TAG} World closed`)
  }

  /** Takes the world down: the sky, Tyler, the field, the bees. */
  private clearWorld(): void {
    this.unrasterize()
    this.holdCard(false)
    this.root.enabled = false
    if (this.tyler) this.tyler.enabled = false
    for (const f of this.flowers) f.t.getSceneObject().destroy()
    for (const bee of this.bees) bee.t.getSceneObject().destroy()
    if (this.cardObj) this.cardObj.destroy()
    this.flowers = []
    this.bees = []
    this.cards = []
    this.cardObj = null
    this.cardBuilder = null
    this.angle = 0
    this.openAngle = 0
  }

  /** A few 3D sunflowers among the painted ones, turned toward the wearer. */
  private plantFlowers(head: vec3, rand: () => number, spot: Spot, clear: (p: vec3, r: number) => boolean): void {
    if (!this.sunflower) return
    const box = meshBox(this.sunflower)
    if (box.height <= 0) {
      print(`${LOG_TAG} Sunflower has no mesh; no 3D sunflowers`)
      return
    }
    for (let tries = 0; this.flowers.length < this.sunflowerCount && tries < this.sunflowerCount * 8; tries++) {
      const {at, far} = spot()
      if (clear(at, 15)) continue
      const copy = this.root.copyWholeHierarchy(this.sunflower)
      copy.setParent(this.root)
      copy.enabled = false
      const t = copy.getTransform()
      const h = this.sunflowerHeight * WAIST_HIGH * (0.8 + rand() * 0.45)
      const k = h / box.height
      const scale = this.sunflower.getTransform().getWorldScale().uniformScale(k)
      t.setWorldScale(scale)
      // Models can have their origin mid-stem: lift each so its lowest point is on the ground.
      t.setWorldPosition(new vec3(at.x, this.ground - box.bottom * k, at.z))
      const toWearer = flat(head.sub(at)).normalize()
      const rot = quat.lookAt(toWearer, vec3.up()).multiply(quat.angleAxis((rand() - 0.5) * 0.8, vec3.up()))
      t.setWorldRotation(rot)
      this.flowers.push({
        t,
        base: new vec3(at.x, this.ground, at.z),
        rot,
        phase: rand() * 6.28,
        h,
        push: vec3.zero(),
        at: startsUp(far),
        scale,
      })
    }
  }

  /** Hundreds of painted sunflowers in one mesh, all over the patch. */
  private plantCards(head: vec3, rand: () => number, spot: Spot, clear: (p: vec3, r: number) => boolean): void {
    if (!this.cardMat) return
    const totalWeight = SPRITES.reduce((s, x) => s + x.weight, 0)
    for (let tries = 0; this.cards.length < this.cardCount && tries < this.cardCount * 6; tries++) {
      const {at, far, back} = spot()
      if (clear(at, 30)) continue
      let pick = rand() * totalWeight
      let s = SPRITES[0]
      for (const x of SPRITES) {
        pick -= x.weight
        if (pick <= 0) {
          s = x
          break
        }
      }
      // Further back, a little taller, so the patch rises away from the wearer as the field does on the cover.
      const h = (115 + rand() * 60) * WAIST_HIGH * s.scale * (1 + back * 0.25)
      const flip = rand() < 0.5
      this.cards.push({
        base: at,
        h,
        w: h * s.aspect,
        u0: flip ? s.u1 : s.u0,
        u1: flip ? s.u0 : s.u1,
        vTop: s.vTop,
        vBottom: s.vBottom,
        phase: rand() * 6.28,
        push: vec3.zero(),
        at: startsUp(far),
      })
    }
    const b = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
    ])
    b.topology = MeshTopology.Triangles
    b.indexType = MeshIndexType.UInt16
    const verts: number[] = []
    for (let i = 0; i < this.cards.length * 6; i++) verts.push(0, 0, 0, 0, 0)
    b.appendVerticesInterleaved(verts)
    this.cardBuilder = b
    this.frame = 0
    this.updateCards(head, 0) // builds the first index order and shape
    this.cardObj = global.scene.createSceneObject("PaintedSunflowers")
    this.cardObj.setParent(this.root)
    const visual = this.cardObj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    visual.mesh = b.getMesh()
    visual.mainMaterial = this.cardMat
  }

  /** Bees circling the wearer at different distances and heights. */
  private releaseBees(head: vec3, rand: () => number): void {
    for (let i = 0; i < this.beeCount; i++) {
      const copy = this.makeBee(this.root)
      if (!copy) return
      const t = copy.getTransform()
      const near = i < 2
      const size = near ? 9 + rand() * 4 : 14 + rand() * 16 // cm long
      t.setWorldScale(new vec3(size, size, size))
      const r = near ? 120 + rand() * 120 : 300 + rand() * 700
      this.bees.push({
        t,
        cx: head.x + (rand() - 0.5) * 100,
        cz: head.z + (rand() - 0.5) * 100,
        rx: r * (0.8 + rand() * 0.4),
        rz: r * (0.8 + rand() * 0.4),
        y: this.ground + (near ? 120 + rand() * 60 : 150 + rand() * 300),
        speed: ((rand() < 0.5 ? -1 : 1) * (40 + rand() * 50)) / r,
        phase: rand() * 6.28,
      })
    }
  }
}

function setVert(b: MeshBuilder, index: number, p: vec3, u: number, v: number): void {
  b.setVertexInterleaved(index, [p.x, p.y, p.z, u, v])
}

/**
 * Part of a unit sphere from panorama u0 to u1: equirectangular, u = 0.5 straight ahead (+Z)
 * and rising to the right as seen from inside (`mirror` for seeing it from outside), v from
 * the bottom (0) to the top (1). Its own texture covers just that part. Also the direction
 * of each cell's middle, to open it as an orb round any direction.
 */
function sphereBuilder(latSteps: number, lonSteps: number, u0: number, u1: number, mirror: boolean): SkyHalf {
  const verts: number[] = []
  const indices: number[] = []
  const cellDirs = new Float32Array(latSteps * lonSteps * 3)
  for (let i = 0; i <= latSteps; i++) {
    const v = i / latSteps
    const theta = (v - 0.5) * Math.PI // -90 at the bottom, +90 at the top
    const y = Math.sin(theta)
    const ring = Math.cos(theta)
    for (let j = 0; j <= lonSteps; j++) {
      const t = j / lonSteps
      const u = u0 + (u1 - u0) * t
      const phi = (u - 0.5) * 2 * Math.PI // 0 straight ahead (+Z after the sphere's turn)
      // Looking along +Z from inside, +X is on the left: -sin keeps the picture unmirrored.
      verts.push((mirror ? 1 : -1) * Math.sin(phi) * ring, y, Math.cos(phi) * ring, t, v)
    }
  }
  const row = lonSteps + 1
  for (let i = 0; i < latSteps; i++) {
    const theta = ((i + 0.5) / latSteps - 0.5) * Math.PI
    for (let j = 0; j < lonSteps; j++) {
      const phi = (u0 + (u1 - u0) * ((j + 0.5) / lonSteps) - 0.5) * 2 * Math.PI
      const c = (i * lonSteps + j) * 3
      cellDirs[c] = (mirror ? 1 : -1) * Math.sin(phi) * Math.cos(theta)
      cellDirs[c + 1] = Math.sin(theta)
      cellDirs[c + 2] = Math.cos(phi) * Math.cos(theta)
      const a = i * row + j
      indices.push(a, a + 1, a + row, a + 1, a + row + 1, a + row)
    }
  }
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16
  builder.appendVerticesInterleaved(verts)
  builder.appendIndices(indices)
  builder.updateMesh()
  return {builder, cellDirs}
}

/** A wing: root at the origin, tip at +X (1 long), lying in the XZ plane. */
function wingQuad(): RenderMesh {
  const w = WING_ASPECT * 0.5
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  b.appendVerticesInterleaved([0, 0, -w, 0, 0, 1, 0, -w, 1, 0, 1, 0, w, 1, 1, 0, 0, w, 0, 1])
  b.appendIndices([0, 1, 2, 0, 2, 3])
  b.updateMesh()
  return b.getMesh()
}

/** A unit square centred on the origin, facing +Z. */
function centredQuad(): RenderMesh {
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  b.appendVerticesInterleaved([-0.5, -0.5, 0, 0, 0, 0.5, -0.5, 0, 1, 0, 0.5, 0.5, 0, 1, 1, -0.5, 0.5, 0, 0, 1])
  b.appendIndices([0, 1, 2, 0, 2, 3])
  b.updateMesh()
  return b.getMesh()
}

function tryAsset(load: () => Asset, name: string): Asset | null {
  try {
    return load()
  } catch (e) {
    print(`${LOG_TAG} Missing ${name}`)
    return null
  }
}

function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

function findByName(root: SceneObject, name: string): SceneObject | null {
  for (let i = 0; i < root.getChildrenCount(); i++) {
    const child = root.getChild(i)
    if (child.name === name) return child
    const deeper = findByName(child, name)
    if (deeper) return deeper
  }
  return null
}

function findInsideTheTrack(): InsideTheTrackInteraction | null {
  const type = InsideTheTrackInteraction.getTypeName()
  const search = (o: SceneObject): InsideTheTrackInteraction | null => {
    const c = o.getComponent(type) as InsideTheTrackInteraction
    if (c) return c
    for (let i = 0; i < o.getChildrenCount(); i++) {
      const found = search(o.getChild(i))
      if (found) return found
    }
    return null
  }
  for (let i = 0; i < global.scene.getRootObjectsCount(); i++) {
    const found = search(global.scene.getRootObject(i))
    if (found) return found
  }
  return null
}

/**
 * Height and bottom (below the origin) of the first mesh under `root`, in world cm at its
 * current scale.
 */
function meshBox(root: SceneObject): {height: number; bottom: number} {
  const visual = root.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
  if (visual && visual.mesh) {
    const m = visual.mesh
    const sy = root.getTransform().getWorldScale().y
    return {height: (m.aabbMax.y - m.aabbMin.y) * sy, bottom: m.aabbMin.y * sy}
  }
  for (let i = 0; i < root.getChildrenCount(); i++) {
    const b = meshBox(root.getChild(i))
    if (b.height > 0) return b
  }
  return {height: 0, bottom: 0}
}

function flat(v: vec3): vec3 {
  return new vec3(v.x, 0, v.z)
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x))
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/** 0 to 1 with a little spring past 1 near the end, as a pop-up settles. */
function popUp(t: number): number {
  if (t <= 0) {
    return 0 // exactly: the sum below leaves a hair, and that hair would count as begun
  }
  const back = 1.3
  const u = t - 1
  return 1 + (back + 1) * u * u * u + back * u * u
}

/** When a sunflower starts to come up, in seconds into the way in: `far` is how far out from the middle of the patch it is, 0 to 1. */
function startsUp(far: number): number {
  return FLOWERS_AT_S + FLOWERS_SPREAD_S * far
}

function fmt(v: vec3): string {
  return `(${v.x.toFixed(0)}, ${v.y.toFixed(0)}, ${v.z.toFixed(0)})`
}
