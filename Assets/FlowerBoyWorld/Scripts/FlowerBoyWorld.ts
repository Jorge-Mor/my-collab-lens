/**
 * The Flower Boy world around Jorge's Inside the Track room: an add-on, his scripts unchanged.
 *
 * When his room opens (stage Opening or Inside), a sphere with a 360-degree panorama of the
 * album's world grows around the wearer, and Tyler (a rigged, animated 3D model) stands in the
 * sunflowers in front of them with his back turned, as on the cover; after a moment he turns
 * round to face them. A bee hovers at his face, as on the cover, and a field of 3D sunflowers
 * sways around the wearer in front of the painted one. Once he has turned, Tyler keeps facing
 * the wearer. Specs track the wearer's walking, so they can walk in among the sunflowers and up
 * to Tyler; the painted sky moves with their head, so it always reads as far away. When the
 * room closes, it all goes away.
 *
 * Panorama and model were made with Higgsfield (Art/FlowerBoyWorld has the full-size sources).
 */
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"

const LOG_TAG = "[FlowerBoyWorld]"
const LAT_STEPS = 32
const LON_STEPS = 64

@component
export class FlowerBoyWorld extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("Jorge's Inside the Track: the world shows while its room is open. Not set: the InsideTheTrack object's.")
  insideTheTrack: InsideTheTrackInteraction

  @input
  @allowUndefined
  @hint("Unlit material with a base texture; a copy shows the panorama. Not set: Jorge's CoverUnlit.")
  material: Material

  @input
  @allowUndefined
  @hint("Equirectangular (2:1) panorama of the album's world. Not set: FlowerBoyWorld360, from this folder.")
  panorama: Texture

  @input
  @hint("Radius of the world sphere, in cm")
  radius: number = 1200

  @input
  @hint("Seconds for the world to grow around the wearer")
  growSeconds: number = 1.6

  @input
  @allowUndefined
  @hint("Tyler: the imported, animated 3D model. Not set: the child of this object named TylerFlowerBoy.")
  tyler: SceneObject

  @input
  @hint("How far in front of the wearer Tyler stands, in cm")
  tylerDistance: number = 220

  @input
  @hint("Eye height above the ground, in cm: Tyler's feet go this far below the eyes")
  eyeHeight: number = 160

  @input
  @hint("Seconds before Tyler turns round to face the wearer")
  turnAfter: number = 2.5

  @input
  @hint("Seconds the turn takes")
  turnSeconds: number = 2.0

  @input
  @allowUndefined
  @hint("A bee that hovers at Tyler's face. Not set: the child of this object named HandBee.")
  bee: SceneObject

  @input
  @allowUndefined
  @hint("One sunflower, copied into a field. Not set: the child of this object named Sunflower.")
  sunflower: SceneObject

  @input
  @hint("How many sunflowers stand around the wearer")
  sunflowerCount: number = 40

  @input
  @hint("Sunflower height, in cm (each varies a little)")
  sunflowerHeight: number = 140

  @input
  @hint("Nearest and furthest a sunflower stands from the wearer, in cm")
  fieldNear: number = 90

  @input
  fieldFar: number = 650

  private camT: Transform
  private sphere: SceneObject
  private sphereT: Transform
  private shown = false
  private time = 0
  private awayRot = quat.quatIdentity()
  private facingRot = quat.quatIdentity()
  private head: SceneObject | null = null
  private flowers: {t: Transform; rot: quat; phase: number}[] = []

  onAwake(): void {
    // Inputs a scene sync cleared, or that were never wired, are found here.
    this.material = this.material ?? (requireAsset("../../InsideTheTrack/Materials/CoverUnlit.mat") as Material)
    this.panorama = this.panorama ?? (requireAsset("../Textures/FlowerBoyWorld360.jpg") as Texture)
    this.tyler = this.tyler ?? findByName(this.getSceneObject(), "TylerFlowerBoy")

    const mat = this.material.clone()
    mat.mainPass.baseTex = this.panorama
    mat.mainPass.twoSided = true

    this.sphere = global.scene.createSceneObject("FlowerBoySphere")
    this.sphere.setParent(this.getSceneObject())
    const visual = this.sphere.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    visual.mesh = insideSphere(LAT_STEPS, LON_STEPS)
    visual.mainMaterial = mat
    this.sphereT = this.sphere.getTransform()
    this.sphere.enabled = false
    if (this.tyler) this.tyler.enabled = false
    this.bee = this.bee ?? findByName(this.getSceneObject(), "HandBee")
    this.sunflower = this.sunflower ?? findByName(this.getSceneObject(), "Sunflower")
    if (this.bee) this.bee.enabled = false
    if (this.sunflower) this.sunflower.enabled = false
    if (this.tyler) this.head = findByName(this.tyler, "Head")

    this.createEvent("OnStartEvent").bind(() => {
      this.camT = WorldCameraFinderProvider.getInstance().getTransform()
      if (!this.insideTheTrack) this.insideTheTrack = findInsideTheTrack()
      if (!this.insideTheTrack) print(`${LOG_TAG} No InsideTheTrackInteraction found; the world never opens`)
      if (!this.tyler) print(`${LOG_TAG} No TylerFlowerBoy model found; the world opens without him`)
    })
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onUpdate(): void {
    if (!this.camT || !this.insideTheTrack) return
    const stage = this.insideTheTrack.stageName
    const open = stage === "Opening" || stage === "Inside"
    if (open && !this.shown) this.show()
    else if (!open && this.shown) this.hide()
    if (!this.shown) return

    const dt = getDeltaTime()
    this.time += dt
    // The sky is far away: it stays centred on the head while the wearer walks.
    this.sphereT.setWorldPosition(this.camT.getWorldPosition())
    const grow = easeInOutCubic(Math.min(1, this.time / Math.max(0.01, this.growSeconds)))
    const r = this.radius * Math.max(0.02, grow)
    this.sphereT.setLocalScale(new vec3(r, r, r))

    if (this.tyler) {
      const k = easeInOutCubic(clamp01((this.time - this.turnAfter) / Math.max(0.01, this.turnSeconds)))
      if (k >= 1) {
        // Turned: from now on he keeps facing the wearer, wherever they walk.
        const toWearer = flat(this.camT.getWorldPosition().sub(this.tyler.getTransform().getWorldPosition()))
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
    for (const f of this.flowers) {
      const sway = Math.sin(this.time * 0.9 + f.phase) * 0.05
      f.t.setWorldRotation(f.rot.multiply(quat.angleAxis(sway, vec3.forward())))
    }
  }

  private show(): void {
    const head = this.camT.getWorldPosition()
    let out = flat(this.camT.back) // a camera looks down its local -Z
    out = out.length > 0.001 ? out.normalize() : new vec3(0, 0, -1)

    // The panorama's middle (u = 0.5) lands straight ahead.
    this.sphereT.setWorldPosition(head)
    this.sphereT.setWorldRotation(quat.lookAt(out, vec3.up()))
    this.sphere.enabled = true

    if (this.tyler) {
      const t = this.tyler.getTransform()
      const feet = head.add(out.uniformScale(this.tylerDistance))
      t.setWorldPosition(new vec3(feet.x, head.y - this.eyeHeight, feet.z))
      // A model faces its +Z: away from the wearer first, as on the cover, then back at them.
      this.awayRot = quat.lookAt(out, vec3.up())
      this.facingRot = quat.lookAt(out.uniformScale(-1), vec3.up())
      t.setWorldRotation(this.awayRot)
      this.tyler.enabled = true
    }
    if (this.bee && this.head) this.bee.enabled = true
    this.plantField(head, out)
    this.time = 0
    this.shown = true
    print(`${LOG_TAG} World open around ${fmt(head)}`)
  }

  /**
   * Copies the sunflower round the wearer on the ground, turned toward them, leaving the way
   * to Tyler clear. Its height comes from the mesh's own bounds, so any model scale works.
   */
  private plantField(head: vec3, out: vec3): void {
    if (!this.sunflower) return
    const box = meshBox(this.sunflower)
    const unit = box.height
    if (unit <= 0) {
      print(`${LOG_TAG} Sunflower has no mesh; no field`)
      return
    }
    const ground = head.y - this.eyeHeight
    const parent = this.getSceneObject()
    let seed = 7
    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    for (let i = 0; i < this.sunflowerCount; i++) {
      const angle = rand() * 2 * Math.PI
      // More flowers near than far, the way the cover's field reads.
      const dist = this.fieldNear + Math.pow(rand(), 0.7) * (this.fieldFar - this.fieldNear)
      const dir = quat.angleAxis(angle, vec3.up()).multiplyVec3(out)
      if (dir.angleTo(out) < 0.35 && dist < this.tylerDistance + 60) continue // the way to Tyler
      const copy = parent.copyWholeHierarchy(this.sunflower)
      copy.enabled = true
      const t = copy.getTransform()
      const h = this.sunflowerHeight * (0.8 + rand() * 0.45)
      // Scaling the copy's root scales the whole flower: from its template height to h.
      t.setWorldScale(this.sunflower.getTransform().getWorldScale().uniformScale(h / unit))
      const at = head.add(dir.uniformScale(dist))
      // Models can have their origin mid-stem: lift each so its lowest point is on the ground.
      t.setWorldPosition(new vec3(at.x, ground - box.bottom * (h / unit), at.z))
      // Faces turned roughly toward the wearer, each a little off.
      const rot = quat.lookAt(dir.uniformScale(-1), vec3.up()).multiply(quat.angleAxis((rand() - 0.5) * 0.8, vec3.up()))
      t.setWorldRotation(rot)
      this.flowers.push({t, rot, phase: rand() * 6.28})
    }
    print(`${LOG_TAG} Planted ${this.flowers.length} sunflowers`)
  }

  private hide(): void {
    this.sphere.enabled = false
    if (this.tyler) this.tyler.enabled = false
    if (this.bee) this.bee.enabled = false
    for (const f of this.flowers) f.t.getSceneObject().destroy()
    this.flowers = []
    this.shown = false
    print(`${LOG_TAG} World closed`)
  }
}

/**
 * A unit sphere seen from inside: equirectangular UVs, u = 0.5 straight ahead (+Z) and rising
 * to the right, v from the bottom (0) to the top (1). The material is two-sided.
 */
function insideSphere(latSteps: number, lonSteps: number): RenderMesh {
  const verts: number[] = []
  const indices: number[] = []
  for (let i = 0; i <= latSteps; i++) {
    const v = i / latSteps
    const theta = (v - 0.5) * Math.PI // -90 at the bottom, +90 at the top
    const y = Math.sin(theta)
    const ring = Math.cos(theta)
    for (let j = 0; j <= lonSteps; j++) {
      const u = j / lonSteps
      const phi = (u - 0.5) * 2 * Math.PI // 0 straight ahead (+Z after the sphere's turn)
      // Looking along +Z from inside, +X is on the left: -sin keeps the picture unmirrored.
      verts.push(-Math.sin(phi) * ring, y, Math.cos(phi) * ring, u, v)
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
