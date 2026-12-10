/**
 * The Flower Boy world, opening out of Jorge's Inside the Track cover: an add-on, his
 * scripts unchanged. It only takes over when the cover showing is Flower Boy.
 *
 * Opening    the cover is let go and grows toward its place in front of the wearer, as Jorge
 *            made it, but the square picture (and his portal window round it) is never seen:
 *            in its place is an orb of the album's world with a soft glowing edge, a little
 *            bigger than the picture would be, with the 3D Tyler standing exactly where the
 *            painted one stands in it. Once it has grown, the orb widens until it surrounds
 *            the wearer: painted sky and hills far away, a field of sunflowers in real space.
 * Inside     Tyler settles to life size on the ground, turns round, and keeps facing the
 *            wearer as they walk. Sunflowers sway and bend away from the wearer. Bees, a
 *            realistic 3D model with beating wings, fly round. The cover card is a small
 *            glowing orb of the world.
 * Capture    the capture protocol (CaptureProtocol), one plain hand action per step:
 *            PINCH toward the world and HOLD: the world locks and the pinched part is taken
 *            up as a picture. PULL the pinch toward you: the world collapses toward it and
 *            the picture comes in with the hand, parting into fragments and losing detail.
 *            At the body, COMPRESS (part the fingers and pinch once more): the picture drops
 *            to pixels, coarse blocks, then a few luminous pixels; the world is closed and
 *            the music stops. RELEASE (open the hand): the encoded pixels hang where they
 *            were made, then go into the card. Letting go during the pull cancels it.
 * Closing    pinching the small orb (Jorge's card) still closes it too.
 *
 * Art made with Higgsfield (Art/FlowerBoyWorld has the full-size sources).
 */
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"
import {CaptureProtocol, CaptureStep} from "./CaptureProtocol"
import {PixelField} from "./PixelField"

const LOG_TAG = "[FlowerBoyWorld]"
const LAT_STEPS = 48
const LON_STEPS = 48 // per half

// Jorge's sizes (InsideTheTrackInteraction): his card is 14 cm, his picture 100 cm tall at scale 1.
const CARD_SIZE = 14
const HERO_UNIT = 100
// The orb round the growing picture reaches this far past it (as a part of its height).
const ORB_OVER_PICTURE = 0.62
// The longest Jorge's picture takes to grow, in case his stage is missed.
const GROW_MAX_S = 3.2

// Where the painted Tyler stands in the cover, as fractions of its height from the top,
// and of its width from the left.
const PAINTED_CAP_TOP = 0.195
const PAINTED_HIPS = 0.727
const PAINTED_CENTRE_X = 0.515
// The 3D Tyler at scale 1: cap top and hips above his feet, in cm.
const MODEL_CAP_TOP = 178
const MODEL_HIPS = 97

const REVEAL_S = 2.2 // the orb opening round the wearer
const SETTLE_S = 1.6 // Tyler from painted size and place to life size on the ground
const COLLAPSE_S = 0.8
// The capture protocol (CaptureProtocol): what each step shows.
const CAPTURE_DISTANCE = 220 // cm: the captured picture first stands this far out, where it was pinched
const CAPTURE_SIZE = 160 // cm across, there
const PULLED_SIZE = 26 // cm across, pulled in
const PIXELS_NEAR = 45 // cm from the eyes: where the pulled picture, and the encoded pixels, hang
const ENCODED_SIZE = 13 // cm across, encoded
const COMPRESS_S = 0.9
const HOVER_S = 2.5 // the encoded pixels hang this long after the release
const HOME_S = 0.9 // then go into the card
const SAY_CAPTURE = "Pinch the world and hold"
const SAY_PULL = "Keep pinching, pull it toward you"
const SAY_COMPRESS = "Pinch once more to compress"
const SAY_RELEASE = "Open your hand"
const EDGE_WIDTH = 0.09 // radians: the misty edge of the orb
const MINI_ORB_RADIUS = 6.5 // cm, in place of the card

/** Where each cut-out sits in SunflowerAtlas.png (v from the bottom), and how often it is used. */
const SPRITES = [
  {u0: 0.00098, u1: 0.24902, vTop: 0.99121, vBottom: 0.25195, aspect: 0.6711, weight: 3, scale: 1.0}, // clump
  {u0: 0.2832, u1: 0.4668, vTop: 0.99805, vBottom: 0.25195, aspect: 0.4921, weight: 2, scale: 1.1}, // turned
  {u0: 0.5459, u1: 0.7041, vTop: 0.99805, vBottom: 0.25195, aspect: 0.4241, weight: 1, scale: 1.1}, // profile
  {u0: 0.78174, u1: 0.96826, vTop: 0.99805, vBottom: 0.25195, aspect: 0.5, weight: 3, scale: 1.1}, // front
  {u0: 0.1416, u1: 0.3584, vTop: 0.24805, vBottom: 0.00195, aspect: 1.7619, weight: 3, scale: 0.55}, // bush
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
  ang: number // angle from straight ahead, seen from where the world opened
}
type Flower = {t: Transform; base: vec3; rot: quat; phase: number; h: number; push: vec3; ang: number; scale: vec3}
type Bee = {t: Transform; cx: number; cz: number; rx: number; rz: number; y: number; speed: number; phase: number}
type Wing = {t: Transform; side: number; phase: number; ghost: boolean}
// Per cell, the direction of its middle in the sky's own space (x, y, z).
type SkyHalf = {builder: MeshBuilder; cellDirs: Float32Array}

enum Phase {
  Off,
  Growing, // Jorge's picture is growing, unseen: the orb grows in its place
  Open,
  Capturing, // pinched and held: being pulled in
  Compressing, // the pulled-in picture losing resolution down to pixels; the world closed
  Encoded, // the pixels hang where they were made, then go into the card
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
  @hint("How many painted sunflowers fill the field")
  cardCount: number = 260

  @input
  @hint("Furthest a painted sunflower stands, in cm")
  fieldFar: number = 2000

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
  private angle = 0 // how far the orb has opened, radians from its centre
  private openAngle = 0 // how far it has opened, before any gathering
  private openFrom = 0 // where the reveal started
  private collapseFrom = 0
  private gather = 0 // 0 the world is out, 1 it is all in the captured picture
  private centre = new vec3(0, 0, 1) // the orb's centre, as a direction in the sky's own space

  private head0 = vec3.zero()
  private out = new vec3(0, 0, -1)
  private ground = 0
  private tylerBaseScale = vec3.one()
  private tylerFrom = vec3.zero()
  private tylerTo = vec3.zero()
  private tylerFromScale = 1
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
  private pixelHolder: SceneObject

  // The capture protocol, and the picture it captures.
  private protocol: CaptureProtocol | null = null
  private pixels: PixelField | null = null
  private pixelMat: Material | null = null
  private captureDir = new vec3(0, 0, -1)
  private capturePoint = vec3.zero()
  private encodedAt = vec3.zero()
  private pull = 0
  private released = false
  private said = false

  onAwake(): void {
    // Inputs a scene sync cleared, or that were never wired, are found here.
    this.material = this.material ?? (requireAsset("../../InsideTheTrack/Materials/CoverUnlit.mat") as Material)
    // requireAsset finds a file only when its path is written out in the call itself.
    this.skyLeft = this.skyLeft ?? (tryAsset(() => requireAsset("../Textures/FlowerBoyWorld360_L.jpg"), "FlowerBoyWorld360_L.jpg") as Texture)
    this.skyRight = this.skyRight ?? (tryAsset(() => requireAsset("../Textures/FlowerBoyWorld360_R.jpg"), "FlowerBoyWorld360_R.jpg") as Texture)
    this.tyler = this.tyler ?? findByName(this.getSceneObject(), "TylerFlowerBoy")
    this.sunflower = this.sunflower ?? findByName(this.getSceneObject(), "Sunflower")
    this.beeModel = tryAsset(() => requireAsset("../Models/RealBee.glb"), "RealBee.glb") as ObjectPrefab

    // A root-level holder: everything in it is placed in world space, and it renders after
    // Jorge's objects, which the see-through sunflowers and the glow need.
    this.root = global.scene.createSceneObject("FlowerBoyWorldRuntime")
    this.pixelHolder = global.scene.createSceneObject("FlowerBoyWorldPixels")
    this.buildSky()
    this.buildFieldMaterial()
    this.buildBeeTemplate()
    this.root.enabled = false

    if (this.tyler) {
      this.tyler.enabled = false
      this.tylerBaseScale = this.tyler.getTransform().getWorldScale()
      this.head = findByName(this.tyler, "Head")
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
    this.jorgeFace = this.jorgeCard ? findByName(this.jorgeCard, "CoverFace") : null
    if (this.jorgeCard) this.buildMiniOrb(this.jorgeCard)
    if (this.dressJorgesBees) this.dressBees(jorge)
    this.protocol = new CaptureProtocol()
    print(
      `${LOG_TAG} Ready: cover ${this.jorgeHero ? "found" : "MISSING"}, ` +
        `card ${this.jorgeCard ? "found" : "MISSING"}, Tyler ${this.tyler ? "found" : "MISSING"}`,
    )
  }

  // ------------------------------------------------------------------ building

  private buildSky(): void {
    this.skyObj = global.scene.createSceneObject("FlowerBoySky")
    this.skyObj.setParent(this.root)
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
    const atlas = tryAsset(() => requireAsset("../Textures/SunflowerAtlas.png"), "SunflowerAtlas.png") as Texture
    if (!atlas) return
    const mat = this.material.clone()
    mat.mainPass.baseTex = atlas
    mat.mainPass.twoSided = true
    mat.mainPass.blendMode = BlendMode.Normal
    mat.mainPass.depthWrite = false
    this.cardMat = mat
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
    if (this.phase !== Phase.Capturing) this.time += dt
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
      case Phase.Capturing:
        // Growing gives way to Open after GROW_MAX_S even if the card is still Opening: that is
        // no reason to close, or the world shuts and reopens before the wearer is let in.
        if ((stage !== "Inside" && stage !== "Opening") || !ours) this.startCollapse()
        else if (this.phase === Phase.Open && !this.said && this.revealTime > 4) {
          // Shown in Jorge's line above the card, as his own news is.
          this.said = true
          this.tell(SAY_CAPTURE)
        }
        break
      case Phase.Compressing:
        if (this.phaseTime >= COMPRESS_S) {
          this.clearWorld()
          this.setPhase(Phase.Encoded)
        }
        break
      case Phase.Encoded:
        if (this.released && this.phaseTime >= HOVER_S + HOME_S) {
          if (this.pixels) this.pixels.visible = false
          this.setPhase(Phase.Off)
        } else if (!this.released && this.phaseTime > 6) {
          this.released = true // never left hanging
          this.phaseTime = 0
        }
        break
      case Phase.Collapsing:
        if (this.phaseTime >= COLLAPSE_S) this.close()
        break
    }
    if (this.phase !== Phase.Off && this.phase !== Phase.Encoded) this.updateWorld(dt)
    this.updateMiniOrb()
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
    const target =
      this.phase === Phase.Capturing ? 0.9 * (this.protocol ? this.protocol.progress : 0) : this.phase === Phase.Compressing ? 1 : 0
    this.gather += (target - this.gather) * Math.min(1, dt * 6)
    const g = easeInOutCubic(this.gather)

    if (this.phase === Phase.Growing) {
      // Round Jorge's picture, as big as it has grown, wherever it is: the picture itself unseen.
      const pic = this.picture()
      const to = pic.pos.sub(cam)
      const d = Math.max(10, to.length)
      this.centre = this.skyT.getWorldRotation().invert().multiplyVec3(to.uniformScale(1 / d))
      this.openAngle = Math.atan2(pic.height * ORB_OVER_PICTURE, d)
    } else if (this.phase === Phase.Collapsing) {
      const k = easeInOutCubic(clamp01(this.phaseTime / COLLAPSE_S))
      this.openAngle = this.collapseFrom * (1 - k)
    } else {
      const k = easeInOutCubic(clamp01(this.phaseTime / REVEAL_S))
      if (this.phase === Phase.Open) this.openAngle = this.openFrom + (Math.PI + 0.01 - this.openFrom) * k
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

  /** Jorge's picture (hidden) where his script has it: its middle, axes and height. */
  private picture(): {pos: vec3; right: vec3; up: vec3; height: number} {
    if (!this.jorgeHero) {
      const ahead = this.head0.add(this.out.uniformScale(180))
      return {pos: ahead, right: new vec3(-this.out.z, 0, this.out.x), up: vec3.up(), height: 100}
    }
    const t = this.jorgeHero.getTransform()
    return {pos: t.getWorldPosition(), right: t.right, up: t.up, height: HERO_UNIT * t.getWorldScale().y}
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
    const glow = clamp01((2.8 - angle) / 0.6) * clamp01(angle / 0.03)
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

  /** 0 outside the orb, rising to 1 just inside its edge. */
  private inside(ang: number): number {
    return clamp01((this.angle - ang) / 0.18)
  }

  private updateTyler(cam: vec3, dt: number, gathered: number): void {
    if (!this.tyler) return
    const t = this.tyler.getTransform()
    this.tyler.enabled = gathered < 0.98 && this.phase !== Phase.Collapsing
    if (!this.tyler.enabled) return

    let pos: vec3
    let s: number
    if (this.phase === Phase.Growing) {
      // Exactly where the painted Tyler stands in the (unseen) picture, at its size.
      const pic = this.picture()
      s = ((PAINTED_HIPS - PAINTED_CAP_TOP) * pic.height) / (MODEL_CAP_TOP - MODEL_HIPS)
      const capTop = pic.pos
        .add(pic.up.uniformScale(pic.height * (0.5 - PAINTED_CAP_TOP)))
        .add(pic.right.uniformScale((PAINTED_CENTRE_X - 0.5) * pic.height))
      pos = capTop.sub(vec3.up().uniformScale(MODEL_CAP_TOP * s))
      this.tylerFrom = pos
      this.tylerFromScale = s
      this.tylerTo = new vec3(pos.x, this.ground, pos.z)
    } else {
      // From there to life size on the ground.
      const settle = easeInOutCubic(clamp01((this.revealTime - REVEAL_S * 0.3) / SETTLE_S))
      s = this.tylerFromScale + (1 - this.tylerFromScale) * settle
      pos = vec3.lerp(this.tylerFrom, this.tylerTo, settle)
    }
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
      const shown = this.inside(f.ang)
      const obj = f.t.getSceneObject()
      obj.enabled = shown > 0.01
      if (!obj.enabled) continue
      f.t.setWorldScale(f.scale.uniformScale(Math.max(0.01, easeInOutCubic(shown))))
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
      const rise = easeInOutCubic(this.inside(c.ang))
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

  // ------------------------------------------------------------------ the capture protocol

  /** PINCH, HOLD, PULL, COMPRESS, RELEASE: see CaptureProtocol. */
  private updateCapture(dt: number): void {
    const protocol = this.protocol
    if (!protocol) return
    const eye = this.camT.getWorldPosition()
    const armed =
      this.phase === Phase.Open && this.revealTime > REVEAL_S * 0.8 && this.insideTheTrack.stageName === "Inside"
    if (this.phase !== Phase.Open && this.phase !== Phase.Capturing && protocol.step !== CaptureStep.Compressed) {
      if (protocol.step !== CaptureStep.Idle) protocol.reset()
    }
    const event = protocol.update(dt, eye, this.camT.back, armed)
    if (event !== null) {
      switch (event.type) {
        case "capture":
          this.capture(event.point, event.dir)
          break
        case "atBody":
          this.tell(SAY_COMPRESS)
          break
        case "abort":
          this.uncapture(event.why)
          break
        case "compress":
          if (this.phase === Phase.Capturing) this.compress()
          break
        case "release":
          if (this.phase === Phase.Compressing || this.phase === Phase.Encoded) this.released = true
          if (this.phase === Phase.Encoded) this.phaseTime = 0 // it hangs a while from now
          this.tell("")
          break
      }
    }
    this.updatePixels(dt, eye)
  }

  /** PINCH + HOLD: the world locks, and the pinched part of it is taken up as a picture. */
  private capture(point: vec3, dir: vec3): void {
    const eye = this.camT.getWorldPosition()
    this.captureDir = dir
    this.capturePoint = eye.add(dir.uniformScale(CAPTURE_DISTANCE))
    // The world collapses toward what was pinched.
    this.centre = this.skyT.getWorldRotation().invert().multiplyVec3(dir)
    this.pull = 0
    const field = this.makePixels()
    if (field) field.visible = true
    this.setPhase(Phase.Capturing)
    this.tell(SAY_PULL)
    print(`${LOG_TAG} Captured toward ${fmt(this.capturePoint)} (pinch at ${fmt(point)})`)
  }

  /** The pinch let go during the pull: nothing is taken, the world opens again. */
  private uncapture(why: string): void {
    if (this.phase !== Phase.Capturing) return
    if (this.pixels) this.pixels.visible = false
    this.openFrom = this.openAngle
    this.setPhase(Phase.Open)
    this.phaseTime = REVEAL_S
    this.tell(SAY_CAPTURE)
    print(`${LOG_TAG} Capture cancelled (${why}): the world opens again`)
  }

  /** COMPRESS: the world is gone into the picture, which drops in resolution to a few pixels. */
  private compress(): void {
    const eye = this.camT.getWorldPosition()
    this.encodedAt = eye.add(this.captureDir.uniformScale(PIXELS_NEAR))
    this.released = false
    this.closeJorge()
    this.setPhase(Phase.Compressing)
    this.tell(SAY_RELEASE)
    print(`${LOG_TAG} Compressed: world closed, music stopped`)
  }

  /**
   * Closes Jorge's side as a pinch on his card would (his own close, which puts the music
   * back as it was), keeps his pieces out of sight, ours being the ones that show, and
   * stops the music.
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

  private makePixels(): PixelField | null {
    if (this.pixels) return this.pixels
    const j = this.insideTheTrack as any
    const cover = (j.cover as Texture) ?? this.skyLeft
    if (!cover) return null
    this.pixelMat = this.material.clone()
    this.pixelMat.mainPass.baseTex = cover
    this.pixelMat.mainPass.twoSided = true
    this.pixels = new PixelField(this.pixelHolder, this.pixelMat)
    return this.pixels
  }

  private updatePixels(dt: number, eye: vec3): void {
    const field = this.pixels
    if (!field || !field.visible) return
    const j = this.insideTheTrack as any
    if (this.pixelMat && j.cover && this.pixelMat.mainPass.baseTex !== j.cover) this.pixelMat.mainPass.baseTex = j.cover

    let centre: vec3
    let size: number
    let gap = 0
    let depth = 0
    let flat = false
    let block = 1
    let merge = 0
    let glow = 1
    let spin = 0
    if (this.phase === Phase.Capturing) {
      // PULL: the picture comes in with the hand, parting into fragments, losing detail.
      this.pull += (this.protocol.progress - this.pull) * Math.min(1, dt * 12)
      const p = this.pull
      const near = eye.add(this.captureDir.uniformScale(PIXELS_NEAR))
      centre = vec3.lerp(this.capturePoint, near, p)
      size = CAPTURE_SIZE + (PULLED_SIZE - CAPTURE_SIZE) * p
      gap = p * 0.6
      depth = p * 6
      flat = p > 0.55
      glow = 1 + 0.8 * Math.exp(-this.phaseTime * 6) // the lock, as the pinch is held
    } else if (this.phase === Phase.Compressing) {
      // COMPRESS: fragments, then pixels, then coarse blocks, then a few luminous pixels.
      const c = clamp01(this.phaseTime / COMPRESS_S)
      centre = this.encodedAt
      size = PULLED_SIZE + (ENCODED_SIZE - PULLED_SIZE) * easeInOutCubic(c)
      flat = true
      gap = c < 0.2 ? 0.6 : 0
      block = c < 0.2 ? 1 : c < 0.45 ? 2 : 4
      merge = c < 0.7 ? 0 : easeInOutCubic((c - 0.7) / 0.3)
      depth = 6 - 4 * c
      glow = 1 + 0.5 * merge
    } else {
      // RELEASE: the encoded world hangs where it was made, then goes home to the card.
      const home = this.released ? clamp01((this.phaseTime - HOVER_S) / HOME_S) : 0
      const card = this.jorgeCard ? this.jorgeCard.getTransform().getWorldPosition() : this.encodedAt
      const bob = new vec3(0, Math.sin(this.time * 1.6) * 0.6, 0)
      centre = vec3.lerp(this.encodedAt.add(bob), card, easeInOutCubic(home))
      size = ENCODED_SIZE * (1 - 0.7 * home)
      flat = true
      block = 4
      merge = 1
      depth = 2
      glow = 1.5 + 0.15 * Math.sin(this.time * 3)
      spin = this.time * 0.5
      if (home >= 1) {
        field.visible = false
        return
      }
    }
    let normal = eye.sub(centre)
    normal = normal.length > 0.01 ? normal.normalize() : this.camT.forward
    let right = vec3.up().cross(normal)
    right = right.length > 0.01 ? right.normalize() : this.camT.right
    let up = normal.cross(right).normalize()
    if (spin !== 0) {
      const turn = quat.angleAxis(Math.sin(spin) * 0.35, normal)
      right = turn.multiplyVec3(right)
      up = turn.multiplyVec3(up)
    }
    field.brightness = glow
    field.update({centre, right, up, normal, size, gap, depth, flat, block, merge})
  }

  /** The card shows a small glowing orb of the world while it is open. */
  private updateMiniOrb(): void {
    if (!this.miniOrb || !this.miniOrbT) return
    const on = this.phase === Phase.Growing || this.phase === Phase.Open || this.phase === Phase.Capturing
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
    this.shownAngle = -1
    this.gather = 0
    this.revealTime = 0
    this.said = false
    this.root.enabled = true

    if (this.tyler) {
      // Where he stands if there is no growing picture to come out of (re-opened straight to Inside).
      const ahead = head.add(out.uniformScale(this.insideTheTrack.portalDistance ?? 180))
      this.tylerFrom = new vec3(ahead.x, this.ground, ahead.z)
      this.tylerTo = this.tylerFrom
      this.tylerFromScale = 1
      // A model faces its +Z: away from the wearer first, as on the cover, then back at them.
      this.awayRot = quat.lookAt(out, vec3.up())
      this.facingRot = quat.lookAt(out.uniformScale(-1), vec3.up())
      this.tyler.getTransform().setWorldRotation(this.awayRot)
    }

    const rand = seeded(7)
    // Tyler ends up where Jorge's picture stands, straight ahead.
    const tylerAt = flat(head.add(out.uniformScale(this.insideTheTrack.portalDistance ?? 180)))
    const clear = (p: vec3, room: number) =>
      flat(p.sub(head)).length < 70 + room || // round the wearer
      distToSegment(flat(p), flat(head), tylerAt) < 45 + room || // the way to Tyler
      flat(p).distance(tylerAt) < 60 + room // round Tyler
    this.plantFlowers(head, rand, clear)
    this.plantCards(head, rand, clear)
    this.releaseBees(head, rand)
    this.setPhase(Phase.Growing)
    this.updateWorld(0)
    print(
      `${LOG_TAG} World opening out of the cover: ${this.cards.length} painted sunflowers, ` +
        `${this.flowers.length} 3D, ${this.bees.length} bees`,
    )
  }

  /** The picture has grown: the orb widens until it is all round the wearer. */
  private startReveal(): void {
    this.openFrom = this.openAngle
    this.revealTime = 0
    this.setPhase(Phase.Open)
    print(`${LOG_TAG} World widening round the wearer; Tyler from ${fmt(this.tylerFrom)} x${this.tylerFromScale.toFixed(2)}`)
  }

  private startCollapse(): void {
    this.collapseFrom = this.angle
    this.gather = 0
    if (this.pixels) this.pixels.visible = false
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

  /** A few 3D sunflowers close round the wearer, turned toward them. */
  private plantFlowers(head: vec3, rand: () => number, clear: (p: vec3, r: number) => boolean): void {
    if (!this.sunflower) return
    const box = meshBox(this.sunflower)
    if (box.height <= 0) {
      print(`${LOG_TAG} Sunflower has no mesh; no 3D sunflowers`)
      return
    }
    for (let tries = 0; this.flowers.length < this.sunflowerCount && tries < this.sunflowerCount * 8; tries++) {
      const angle = rand() * 2 * Math.PI
      const dist = 110 + rand() * 340
      const at = head.add(new vec3(Math.sin(angle) * dist, 0, Math.cos(angle) * dist))
      if (clear(at, 15)) continue
      const copy = this.root.copyWholeHierarchy(this.sunflower)
      copy.setParent(this.root)
      copy.enabled = false
      const t = copy.getTransform()
      const h = this.sunflowerHeight * (0.8 + rand() * 0.45)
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
        ang: flat(at.sub(head)).normalize().angleTo(this.out),
        scale,
      })
    }
  }

  /** Hundreds of painted sunflowers in one mesh, denser near the wearer, out to fieldFar. */
  private plantCards(head: vec3, rand: () => number, clear: (p: vec3, r: number) => boolean): void {
    if (!this.cardMat) return
    const totalWeight = SPRITES.reduce((s, x) => s + x.weight, 0)
    for (let tries = 0; this.cards.length < this.cardCount && tries < this.cardCount * 6; tries++) {
      const angle = rand() * 2 * Math.PI
      // Denser near, sparser far.
      const dist = 90 + Math.pow(rand(), 1.6) * (this.fieldFar - 90)
      const at = new vec3(head.x + Math.sin(angle) * dist, this.ground, head.z + Math.cos(angle) * dist)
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
      // Further away, a little taller, so the field rises toward the horizon as on the cover.
      const h = (115 + rand() * 60) * s.scale * (1 + (dist / this.fieldFar) * 0.35)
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
        ang: flat(at.sub(head)).normalize().angleTo(this.out),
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

function distToSegment(p: vec3, a: vec3, b: vec3): number {
  const ab = b.sub(a)
  const len2 = ab.dot(ab)
  const t = len2 > 0 ? clamp01(p.sub(a).dot(ab) / len2) : 0
  return p.distance(a.add(ab.uniformScale(t)))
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

function fmt(v: vec3): string {
  return `(${v.x.toFixed(0)}, ${v.y.toFixed(0)}, ${v.z.toFixed(0)})`
}
