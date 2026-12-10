/**
 * The Flower Boy world, in place of Jorge's Inside the Track room for this album: an add-on.
 *
 * It offers itself to his script (offerWorld). For this album his script then builds no room:
 * the cover's picture grows over the view, this world starts behind it (worldOpen), and the
 * picture thins away to show it. The world is in layers, so it has depth rather than being
 * one flat picture:
 *  - Far: the painted sky, hills and distant field, a high-resolution 360 panorama in two
 *    halves on a sphere that stays centred on the head (it reads as far away).
 *  - Middle and near: a field of hundreds of painted sunflowers, cut-outs in the cover's style
 *    standing in real space out to 20 m. Each turns to face the wearer, sways in the wind and
 *    bends out of the way when they walk into it. A few 3D sunflowers stand close by and do
 *    the same.
 *  - Bees, Jorge's 3D bee, fly round at different distances; one hovers at Tyler's face.
 *  - Tyler, rigged and animated, stands in the sunflowers with his back turned, as on the
 *    cover, then turns round and keeps facing the wearer wherever they walk.
 * Specs track the wearer's walking, so they can walk into the field and up to Tyler.
 * When the room closes, it all goes away.
 *
 * Art made with Higgsfield (Art/FlowerBoyWorld has the full-size sources).
 */
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"

const LOG_TAG = "[FlowerBoyWorld]"
const LAT_STEPS = 32
const LON_STEPS = 32 // per half

/** Where each cut-out sits in SunflowerAtlas.png (v from the bottom), and how often it is used. */
const SPRITES = [
  {u0: 0.00098, u1: 0.24902, vTop: 0.99121, vBottom: 0.25195, aspect: 0.6711, weight: 3, scale: 1.0}, // clump
  {u0: 0.2832, u1: 0.4668, vTop: 0.99805, vBottom: 0.25195, aspect: 0.4921, weight: 2, scale: 1.1}, // turned
  {u0: 0.5459, u1: 0.7041, vTop: 0.99805, vBottom: 0.25195, aspect: 0.4241, weight: 1, scale: 1.1}, // profile
  {u0: 0.78174, u1: 0.96826, vTop: 0.99805, vBottom: 0.25195, aspect: 0.5, weight: 3, scale: 1.1}, // front
  {u0: 0.1416, u1: 0.3584, vTop: 0.24805, vBottom: 0.00195, aspect: 1.7619, weight: 3, scale: 0.55}, // bush
]
const WIND = new vec3(0.8, 0, 0.6)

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
}
type Flower = {t: Transform; base: vec3; rot: quat; phase: number; h: number; push: vec3}
type Bee = {t: Transform; cx: number; cz: number; rx: number; rz: number; y: number; speed: number; phase: number}

@component
export class FlowerBoyWorld extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("Jorge's Inside the Track: the world shows while its room is open. Not set: the InsideTheTrack object's.")
  insideTheTrack: InsideTheTrackInteraction

  @input
  @allowUndefined
  @hint("Unlit material with a base texture; copies show the sky and the field. Not set: Jorge's CoverUnlit.")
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
  @hint("Seconds for the world to grow around the wearer")
  growSeconds: number = 1.6

  @input
  @allowUndefined
  @hint("Tyler: the imported, animated 3D model. Not set: the child of this object named TylerFlowerBoy.")
  tyler: SceneObject

  @input
  @hint("How far in front of the wearer Tyler stands, in cm")
  tylerDistance: number = 260

  @input
  @hint("Eye height above the ground, in cm: the ground is this far below the eyes")
  eyeHeight: number = 160

  @input
  @hint("Seconds before Tyler turns round to face the wearer")
  turnAfter: number = 2.5

  @input
  @hint("Seconds the turn takes")
  turnSeconds: number = 2.0

  @input
  @allowUndefined
  @hint("A bee: one hovers at Tyler's face, copies fly round. Not set: the child of this object named HandBee.")
  bee: SceneObject

  @input
  @hint("How many bees fly round the wearer")
  beeCount: number = 9

  @input
  @allowUndefined
  @hint("Painted sunflower cut-outs (alpha). Not set: SunflowerAtlas, from this folder.")
  atlas: Texture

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
  private skyT: Transform
  private shown = false
  private time = 0
  private frame = 0
  private awayRot = quat.quatIdentity()
  private facingRot = quat.quatIdentity()
  private head: SceneObject | null = null
  private flowers: Flower[] = []
  private bees: Bee[] = []
  private cards: Card[] = []
  private cardBuilder: MeshBuilder | null = null
  private cardObj: SceneObject | null = null
  private cardMat: Material | null = null

  onAwake(): void {
    // Inputs a scene sync cleared, or that were never wired, are found here.
    this.material = this.material ?? (requireAsset("../../InsideTheTrack/Materials/CoverUnlit.mat") as Material)
    // requireAsset finds a file only when its path is written out in the call itself.
    this.skyLeft = this.skyLeft ?? (tryAsset(() => requireAsset("../Textures/FlowerBoyWorld360_L.jpg"), "FlowerBoyWorld360_L.jpg") as Texture)
    this.skyRight = this.skyRight ?? (tryAsset(() => requireAsset("../Textures/FlowerBoyWorld360_R.jpg"), "FlowerBoyWorld360_R.jpg") as Texture)
    this.atlas = this.atlas ?? (tryAsset(() => requireAsset("../Textures/SunflowerAtlas.png"), "SunflowerAtlas.png") as Texture)
    this.tyler = this.tyler ?? findByName(this.getSceneObject(), "TylerFlowerBoy")
    this.bee = this.bee ?? findByName(this.getSceneObject(), "HandBee")
    this.sunflower = this.sunflower ?? findByName(this.getSceneObject(), "Sunflower")

    // A root-level holder: everything in it is placed in world space, and it renders last,
    // after Jorge's room, which the see-through sunflowers need.
    this.root = global.scene.createSceneObject("FlowerBoyWorldRuntime")
    const sky = global.scene.createSceneObject("FlowerBoySky")
    sky.setParent(this.root)
    this.skyT = sky.getTransform()
    const halves: [Texture, number][] = [
      [this.skyLeft, 0],
      [this.skyRight, 0.5],
    ]
    for (const [tex, u0] of halves) {
      if (!tex) continue
      const mat = this.material.clone()
      mat.mainPass.baseTex = tex
      mat.mainPass.twoSided = true
      const half = global.scene.createSceneObject("SkyHalf")
      half.setParent(sky)
      const visual = half.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      visual.mesh = insideSphere(LAT_STEPS, LON_STEPS, u0, u0 + 0.5)
      visual.mainMaterial = mat
    }
    if (!this.skyLeft || !this.skyRight) print(`${LOG_TAG} A sky half is missing; the sky has a gap`)

    if (this.atlas) {
      const mat = this.material.clone()
      mat.mainPass.baseTex = this.atlas
      mat.mainPass.twoSided = true
      mat.mainPass.blendMode = BlendMode.Normal
      mat.mainPass.depthWrite = false
      this.cardMat = mat
    }

    this.root.enabled = false
    if (this.tyler) {
      this.tyler.enabled = false
      this.head = findByName(this.tyler, "Head")
    }
    if (this.bee) this.bee.enabled = false
    if (this.sunflower) this.sunflower.enabled = false

    this.createEvent("OnStartEvent").bind(() => {
      this.camT = WorldCameraFinderProvider.getInstance().getTransform()
      if (!this.insideTheTrack) this.insideTheTrack = findInsideTheTrack()
      if (!this.insideTheTrack) print(`${LOG_TAG} No InsideTheTrackInteraction found; the world never opens`)
      // For this album Jorge's script builds no room: its picture grows over the view and thins
      // away, and this world shows behind it for as long as worldOpen is true.
      else this.insideTheTrack.offerWorld("Flower Boy")
      if (!this.tyler) print(`${LOG_TAG} No TylerFlowerBoy model found; the world opens without him`)
    })
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onUpdate(): void {
    if (!this.camT || !this.insideTheTrack) return
    const open = this.insideTheTrack.worldOpen
    if (open && !this.shown) this.show()
    else if (!open && this.shown) this.hide()
    if (!this.shown) return

    const dt = Math.min(0.1, getDeltaTime())
    this.time += dt
    this.frame++
    const cam = this.camT.getWorldPosition()

    // The sky is far away: it stays centred on the head while the wearer walks.
    this.skyT.setWorldPosition(cam)
    const grow = easeInOutCubic(Math.min(1, this.time / Math.max(0.01, this.growSeconds)))
    // The world starts hidden behind Jorge's picture, which thins away to show it. So the sky is
    // there at its full size from the start: a small one, growing, would pass in front of the picture.
    this.skyT.setLocalScale(new vec3(this.radius, this.radius, this.radius))

    this.updateTyler(cam, dt)
    this.updateFlowers(cam, dt, grow)
    this.updateCards(cam, dt, grow)
    this.updateBees()
  }

  private updateTyler(cam: vec3, dt: number): void {
    if (!this.tyler) return
    const k = easeInOutCubic(clamp01((this.time - this.turnAfter) / Math.max(0.01, this.turnSeconds)))
    if (k >= 1) {
      // Turned: from now on he keeps facing the wearer, wherever they walk.
      const toWearer = flat(cam.sub(this.tyler.getTransform().getWorldPosition()))
      if (toWearer.length > 1) {
        const want = quat.lookAt(toWearer.normalize(), vec3.up())
        this.facingRot = quat.slerp(this.facingRot, want, Math.min(1, dt * 2.5))
      }
    }
    const rot = quat.slerp(this.awayRot, this.facingRot, k)
    this.tyler.getTransform().setWorldRotation(rot)
    if (this.bee && this.head) {
      // Just in front of his face and a little to his right, bobbing, as on the cover.
      const fwd = rot.multiplyVec3(vec3.forward())
      const right = rot.multiplyVec3(vec3.right())
      const bob = Math.sin(this.time * 2.1) * 1.2
      const at = this.head
        .getTransform()
        .getWorldPosition()
        .add(fwd.uniformScale(13))
        .add(right.uniformScale(-5))
        .add(new vec3(0, bob - 4, 0))
      const bt = this.bee.getTransform()
      bt.setWorldPosition(at)
      bt.setWorldRotation(quat.lookAt(fwd.uniformScale(-1), vec3.up()))
    }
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

  private updateFlowers(cam: vec3, dt: number, grow: number): void {
    for (const f of this.flowers) {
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

  private updateCards(cam: vec3, dt: number, grow: number): void {
    const b = this.cardBuilder
    if (!b) return
    // Rise out of the ground as the world grows.
    const rise = grow
    for (let i = 0; i < this.cards.length; i++) {
      const c = this.cards[i]
      let to = flat(cam.sub(c.base))
      to = to.length > 0.01 ? to.normalize() : new vec3(0, 0, 1)
      // Turned to face the wearer, upright (round the vertical only).
      const right = new vec3(to.z, 0, -to.x).uniformScale(c.w * 0.5)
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
    if (this.frame % 4 === 0) {
      const order = this.cards.map((c, i) => ({i, d: c.base.distanceSquared(cam)}))
      order.sort((a, z) => z.d - a.d)
      const idx: number[] = []
      for (const {i} of order) {
        const n = i * 6
        idx.push(n, n + 1, n + 3, n, n + 3, n + 2, n + 2, n + 3, n + 5, n + 2, n + 5, n + 4)
      }
      // The first time there is nothing to erase, and erasing nothing throws.
      if (b.getIndicesCount() > 0) b.eraseIndices(0, b.getIndicesCount())
      b.appendIndices(idx)
    }
    b.updateMesh()
  }

  private updateBees(): void {
    for (const bee of this.bees) {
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

  private show(): void {
    const head = this.camT.getWorldPosition()
    const out = this.insideTheTrack.roomAhead // where the cover's picture grew: Tyler stands that way
    const ground = head.y - this.eyeHeight

    // The panorama's middle (u = 0.5) lands straight ahead.
    this.skyT.setWorldPosition(head)
    this.skyT.setWorldRotation(quat.lookAt(out, vec3.up()))
    this.root.enabled = true

    if (this.tyler) {
      const t = this.tyler.getTransform()
      const feet = head.add(out.uniformScale(this.tylerDistance))
      t.setWorldPosition(new vec3(feet.x, ground, feet.z))
      // A model faces its +Z: away from the wearer first, as on the cover, then back at them.
      this.awayRot = quat.lookAt(out, vec3.up())
      this.facingRot = quat.lookAt(out.uniformScale(-1), vec3.up())
      t.setWorldRotation(this.awayRot)
      this.tyler.enabled = true
    }
    if (this.bee && this.head) this.bee.enabled = true

    const rand = seeded(7)
    const tylerAt = head.add(out.uniformScale(this.tylerDistance))
    const clear = (p: vec3, room: number) =>
      !this.insideTheTrack.beyondPortal(p, room) || // nothing on the wearer's side of the portal: only the bees come out
      distToSegment(flat(p), flat(head), flat(tylerAt)) < 45 + room // the way to Tyler
    this.plantFlowers(head, ground, rand, clear)
    this.plantCards(head, ground, rand, clear)
    this.releaseBees(head, ground, rand)
    this.time = 0
    this.shown = true
    // All of it is seen only through Jorge's portal, the window standing in front of the wearer.
    this.insideTheTrack.confineToPortal(this.root)
    this.insideTheTrack.confineToPortal(this.getSceneObject())
    print(
      `${LOG_TAG} World open around ${fmt(head)}: ${this.cards.length} painted sunflowers, ` +
        `${this.flowers.length} 3D, ${this.bees.length} bees`,
    )
  }

  /** A few 3D sunflowers close round the wearer, turned toward them. */
  private plantFlowers(head: vec3, ground: number, rand: () => number, clear: (p: vec3, r: number) => boolean): void {
    if (!this.sunflower) return
    const box = meshBox(this.sunflower)
    if (box.height <= 0) {
      print(`${LOG_TAG} Sunflower has no mesh; no 3D sunflowers`)
      return
    }
    for (let tries = 0; this.flowers.length < this.sunflowerCount && tries < this.sunflowerCount * 6; tries++) {
      const angle = rand() * 2 * Math.PI
      const dist = 110 + rand() * 340
      const at = head.add(new vec3(Math.sin(angle) * dist, 0, Math.cos(angle) * dist))
      if (clear(at, 15)) continue
      const copy = this.root.copyWholeHierarchy(this.sunflower)
      copy.setParent(this.root)
      copy.enabled = true
      const t = copy.getTransform()
      const h = this.sunflowerHeight * (0.8 + rand() * 0.45)
      const k = h / box.height
      t.setWorldScale(this.sunflower.getTransform().getWorldScale().uniformScale(k))
      // Models can have their origin mid-stem: lift each so its lowest point is on the ground.
      const base = new vec3(at.x, ground - box.bottom * k, at.z)
      t.setWorldPosition(base)
      const toWearer = flat(head.sub(at)).normalize()
      const rot = quat.lookAt(toWearer, vec3.up()).multiply(quat.angleAxis((rand() - 0.5) * 0.8, vec3.up()))
      t.setWorldRotation(rot)
      this.flowers.push({t, base: new vec3(at.x, ground, at.z), rot, phase: rand() * 6.28, h, push: vec3.zero()})
    }
  }

  /** Hundreds of painted sunflowers in one mesh, denser near the wearer, out to fieldFar. */
  private plantCards(head: vec3, ground: number, rand: () => number, clear: (p: vec3, r: number) => boolean): void {
    if (!this.cardMat) return
    const totalWeight = SPRITES.reduce((s, x) => s + x.weight, 0)
    for (let tries = 0; this.cards.length < this.cardCount && tries < this.cardCount * 6; tries++) {
      const angle = rand() * 2 * Math.PI
      // Spread so each ring of the field gets a fair share: denser near, sparser far.
      const dist = 90 + Math.pow(rand(), 1.6) * (this.fieldFar - 90)
      const at = new vec3(head.x + Math.sin(angle) * dist, ground, head.z + Math.cos(angle) * dist)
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
    this.updateCards(head, 0, 0) // builds the first index order and shape
    this.cardObj = global.scene.createSceneObject("PaintedSunflowers")
    this.cardObj.setParent(this.root)
    const visual = this.cardObj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    visual.mesh = b.getMesh()
    visual.mainMaterial = this.cardMat
  }

  /** Bees circling the wearer at different distances and heights, big as on the cover. */
  private releaseBees(head: vec3, ground: number, rand: () => number): void {
    if (!this.bee) return
    const scale = this.bee.getTransform().getWorldScale()
    for (let i = 0; i < this.beeCount; i++) {
      const copy = this.root.copyWholeHierarchy(this.bee)
      copy.setParent(this.root)
      copy.enabled = true
      const t = copy.getTransform()
      const near = i < 3
      t.setWorldScale(scale.uniformScale(near ? 1.2 + rand() * 0.6 : 2 + rand() * 2.5))
      const r = near ? 120 + rand() * 120 : 300 + rand() * 900
      this.bees.push({
        t,
        cx: head.x + (rand() - 0.5) * 100,
        cz: head.z + (rand() - 0.5) * 100,
        rx: r * (0.8 + rand() * 0.4),
        rz: r * (0.8 + rand() * 0.4),
        y: ground + (near ? 120 + rand() * 60 : 150 + rand() * 350),
        speed: ((rand() < 0.5 ? -1 : 1) * (40 + rand() * 50)) / r,
        phase: rand() * 6.28,
      })
    }
  }

  private hide(): void {
    this.root.enabled = false
    if (this.tyler) this.tyler.enabled = false
    if (this.bee) this.bee.enabled = false
    for (const f of this.flowers) f.t.getSceneObject().destroy()
    for (const bee of this.bees) bee.t.getSceneObject().destroy()
    if (this.cardObj) this.cardObj.destroy()
    this.flowers = []
    this.bees = []
    this.cards = []
    this.cardObj = null
    this.cardBuilder = null
    this.shown = false
    print(`${LOG_TAG} World closed`)
  }
}

function setVert(b: MeshBuilder, index: number, p: vec3, u: number, v: number): void {
  b.setVertexInterleaved(index, [p.x, p.y, p.z, u, v])
}

/**
 * Part of a unit sphere seen from inside, from panorama u0 to u1: equirectangular, u = 0.5
 * straight ahead (+Z) and rising to the right, v from the bottom (0) to the top (1). Its own
 * texture covers just that part. The material is two-sided.
 */
function insideSphere(latSteps: number, lonSteps: number, u0: number, u1: number): RenderMesh {
  const verts: number[] = []
  const indices: number[] = []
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
      verts.push(-Math.sin(phi) * ring, y, Math.cos(phi) * ring, t, v)
    }
  }
  const row = lonSteps + 1
  for (let i = 0; i < latSteps; i++) {
    for (let j = 0; j < lonSteps; j++) {
      const a = i * row + j
      const b = a + row
      indices.push(a, a + 1, b, a + 1, b + 1, b)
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
  return builder.getMesh()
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
