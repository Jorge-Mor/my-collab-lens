/**
 * The Flower Boy world around Jorge's Inside the Track room: an add-on, his scripts unchanged.
 *
 * When his room opens (stage Opening or Inside), a sphere with a 360-degree panorama of the
 * album's world grows around the wearer, and Tyler (a rigged, animated 3D model) stands in the
 * sunflowers in front of them with his back turned, as on the cover; after a moment he turns
 * round to face them. When the room closes, both go away.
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

  private camT: Transform
  private sphere: SceneObject
  private sphereT: Transform
  private shown = false
  private time = 0
  private awayRot = quat.quatIdentity()
  private facingRot = quat.quatIdentity()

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

    this.time += getDeltaTime()
    const grow = easeInOutCubic(Math.min(1, this.time / Math.max(0.01, this.growSeconds)))
    const r = this.radius * Math.max(0.02, grow)
    this.sphereT.setLocalScale(new vec3(r, r, r))

    if (this.tyler) {
      const k = easeInOutCubic(clamp01((this.time - this.turnAfter) / Math.max(0.01, this.turnSeconds)))
      this.tyler.getTransform().setWorldRotation(quat.slerp(this.awayRot, this.facingRot, k))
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
    this.time = 0
    this.shown = true
    print(`${LOG_TAG} World open around ${fmt(head)}`)
  }

  private hide(): void {
    this.sphere.enabled = false
    if (this.tyler) this.tyler.enabled = false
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
