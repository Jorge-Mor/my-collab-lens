/**
 * InsideTheTrackInteraction — playbook step 1: interaction skeleton and world lock.
 *
 * Builds everything it needs at runtime (no @input wiring):
 *  - CoverCard:   a virtual album cover with one Interactable, placed at hand height
 *                 40° to the wearer's left when the Lens starts.
 *  - CarryCloud:  the hold object. Appears at the cover on grab and follows the
 *                 grabbing hand's pinch point (or the mouse / ray interactor at the
 *                 grab distance) until release.
 *  - ReleaseBase: the drop marker, an independent world root frozen at the release
 *                 point. Never parented to the hand, the camera or the cover.
 *  - ResetButton: shown after a release; restores Ready.
 *
 * State machine: Ready -> Carrying -> Released -> (reset) -> Ready.
 * Cancel (IK canceled event, lost hand, lost trigger) takes Carrying back to Ready
 * and is never treated as a release. Only one release per grab is accepted, whether
 * the pinch ends inside or outside the cover. Only state transitions are logged.
 *
 * Hooks for other scripts (e.g. AlbumThrowFlow): onGrabbed / onReleased / onCanceled / onReset,
 * coverObject / carryObject, showDropMarker and reset(). onReleased reports whether the release
 * was a throw at the wearer's glasses: a flick toward the head, or opening the fingers right at
 * the face. A mouse or ray release (Preview) always counts as a throw, since it can't be flicked.
 */
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {Interactor, InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import type {InteractorEvent} from "InteractionKit.lspkg/Core/Interactor/InteractorEvent"
import {IK} from "InteractionKit.lspkg/IK"

type Vec3Tuple = [number, number, number]

enum CarryState {
  Ready = "Ready",
  Carrying = "Carrying",
  Released = "Released",
}

const LOG_TAG = "[InsideTheTrack]"

// Layout, in cm, relative to the wearer's head at Lens start.
const COVER_DISTANCE = 45
const COVER_BELOW_EYE = 15
const COVER_SIZE = 14
const COVER_THICKNESS = 1
// Turned to the wearer's left so the cover's collider never sits in front of the
// Spotify panel straight ahead; the reset button goes on the outer (left) side.
const GROUP_YAW_LEFT_DEG = 40
const RESET_OFFSET_SIDE = 22
const RESET_SIZE = 6

const CARRY_DIAMETER = 8
const CARRY_FOLLOW_RATE = 20 // 1/s, exponential catch-up toward the pinch point
const DROP_DISC_DIAMETER = 16
const DROP_DISC_THICKNESS = 1.5
const DROP_POST_HEIGHT = 10

// A trigger or hand that stays lost this long while carrying is a cancel, not a release.
const LOST_TRIGGER_GRACE_S = 0.3
const LOST_HAND_GRACE_S = 0.5

const HOVER_SCALE = 1.06

// Throw at the glasses: speed toward the head at release, or a release close to the face.
const THROW_MIN_SPEED = 50 // cm/s along the direction to the head
const THROW_MAX_ANGLE_DEG = 50 // between the hand's motion and the direction to the head
const THROW_NEAR_HEAD = 22 // cm: opening the fingers this close to the eyes also counts
const VELOCITY_SMOOTH_RATE = 25 // 1/s, smoothing of the hand velocity

const COVER_COLOR = new vec4(1.0, 0.55, 0.1, 1)
const COVER_ART_COLOR = new vec4(1.0, 0.85, 0.2, 1)
const CARRY_COLOR = new vec4(1.0, 0.65, 0.15, 1)
const DROP_COLOR = new vec4(1.0, 0.8, 0.25, 1)
const RESET_COLOR = new vec4(0.95, 0.25, 0.3, 1)

@component
export class InsideTheTrackInteraction extends BaseScriptComponent {
  private material: Material | null = null

  private cover: SceneObject
  private coverInteractable: Interactable
  private carryCloud: SceneObject
  private releaseBase: SceneObject
  private resetButton: SceneObject
  private resetInteractable: Interactable

  private state = CarryState.Ready
  private grabId = 0
  private grabInteractor: Interactor | null = null
  private grabDistance = COVER_DISTANCE
  private carryPos = vec3.zero()
  private lostTriggerTime = 0
  private lostHandTime = 0
  private camera: Camera | null = null
  private lastRawTarget: vec3 | null = null
  private velocity = vec3.zero()

  /** Fired when the cover is pinched (Ready -> Carrying). */
  public onGrabbed: (() => void) | null = null
  /** Fired once per grab on release, with the drop point, hand velocity (cm/s) and whether it was a throw at the glasses. */
  public onReleased: ((position: vec3, velocity: vec3, thrownAtWearer: boolean) => void) | null = null
  /** Fired when a carry is canceled (Carrying -> Ready). */
  public onCanceled: (() => void) | null = null
  /** Fired when reset() runs (the reset button, or from code). */
  public onReset: (() => void) | null = null
  /** Show the drop disc where the cover was released. */
  public showDropMarker = true

  /** The pinchable cover card (its colliders stay active even if its visuals are hidden). */
  get coverObject(): SceneObject {
    return this.cover
  }

  /** The object that follows the pinch while carrying. */
  get carryObject(): SceneObject {
    return this.carryCloud
  }

  onAwake(): void {
    this.material = loadSharedMaterial()
    this.cover = this.buildCover()
    this.coverInteractable = this.addInteractable(this.cover, new vec3(COVER_SIZE, COVER_SIZE, 3))
    this.carryCloud = this.createShape("CarryCloud", this.sceneObject, buildSphere, CARRY_DIAMETER, CARRY_COLOR)
    this.releaseBase = this.buildReleaseBase()
    this.resetButton = this.createShape("ResetButton", this.sceneObject, buildBox, RESET_SIZE, RESET_COLOR)
    this.resetInteractable = this.addInteractable(this.resetButton, new vec3(RESET_SIZE, RESET_SIZE, RESET_SIZE))

    this.carryCloud.enabled = false
    this.releaseBase.enabled = false
    this.resetButton.enabled = false

    // IK subscriptions must bind in OnStartEvent, not onAwake.
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart(): void {
    this.placeInFrontOfWearer()

    this.coverInteractable.onHoverEnter.add(() => this.setCoverHover(true))
    this.coverInteractable.onHoverExit.add(() => this.setCoverHover(false))
    this.coverInteractable.onTriggerStart.add((e) => this.onGrab(e))
    this.coverInteractable.onTriggerEnd.add((e) => this.onRelease(e, true))
    this.coverInteractable.onTriggerEndOutside.add((e) => this.onRelease(e, false))
    this.coverInteractable.onTriggerCanceled.add((e) => this.onIkCancel(e))
    this.resetInteractable.onTriggerEnd.add(() => this.reset())

    const p = this.cover.getTransform().getWorldPosition()
    print(`${LOG_TAG} Ready: cover at ${fmt(p)}. Pinch the cover, carry, open fingers to drop.`)
  }

  // ---------------------------------------------------------------- state machine

  private onGrab(e: InteractorEvent): void {
    if (this.state !== CarryState.Ready) {
      print(`${LOG_TAG} Ignored grab: state is ${this.state}`)
      return
    }
    const interactor = e.interactor
    const coverPos = this.cover.getTransform().getWorldPosition()
    this.grabId++
    this.grabInteractor = interactor
    this.grabDistance = interactor.startPoint ? interactor.startPoint.distance(coverPos) : COVER_DISTANCE
    this.carryPos = coverPos
    this.lostTriggerTime = 0
    this.lostHandTime = 0
    this.lastRawTarget = null
    this.velocity = vec3.zero()
    this.setCoverHover(false)

    this.carryCloud.getTransform().setWorldPosition(this.carryPos)
    this.carryCloud.enabled = true
    this.state = CarryState.Carrying
    print(`${LOG_TAG} Grab #${this.grabId} by ${inputName(interactor)}: Carrying`)
    if (this.onGrabbed) {
      this.onGrabbed()
    }
  }

  private onRelease(e: InteractorEvent, endedInside: boolean): void {
    if (this.state !== CarryState.Carrying || e.interactor !== this.grabInteractor) {
      print(`${LOG_TAG} Ignored release: state is ${this.state}`)
      return
    }
    // Freeze the last valid world pose into the independent ReleaseBase root.
    const dropPos = this.carryPos
    const thrown = this.isThrowAtWearer(e.interactor, dropPos)
    const baseT = this.releaseBase.getTransform()
    baseT.setWorldPosition(dropPos)
    baseT.setWorldRotation(this.yawFacingWearer(dropPos))
    this.releaseBase.enabled = this.showDropMarker
    this.carryCloud.enabled = false
    this.resetButton.enabled = true
    this.grabInteractor = null
    this.state = CarryState.Released
    const where = endedInside ? "on the cover" : "outside the cover"
    const kind = thrown ? "thrown at the glasses" : "dropped"
    print(`${LOG_TAG} Release #${this.grabId} (${where}, ${kind}, ${this.velocity.length.toFixed(0)} cm/s) at ${fmt(dropPos)}: Released`)
    if (this.onReleased) {
      this.onReleased(dropPos, this.velocity, thrown)
    }
  }

  /** A flick toward the head, or opening the fingers right at the face. Mouse / ray: always. */
  private isThrowAtWearer(interactor: Interactor, dropPos: vec3): boolean {
    if (!handFor(interactor)) {
      return true
    }
    if (!this.camera) {
      return false
    }
    const toHead = this.camera.getSceneObject().getTransform().getWorldPosition().sub(dropPos)
    if (toHead.length < THROW_NEAR_HEAD) {
      return true
    }
    const dir = toHead.normalize()
    const speedToHead = this.velocity.dot(dir)
    const speed = this.velocity.length
    if (speed < 0.001) {
      return false
    }
    const angle = Math.acos(Math.min(1, Math.max(-1, speedToHead / speed))) * MathUtils.RadToDeg
    return speedToHead >= THROW_MIN_SPEED && angle <= THROW_MAX_ANGLE_DEG
  }

  private onIkCancel(e: InteractorEvent): void {
    if (this.state === CarryState.Carrying && e.interactor === this.grabInteractor) {
      this.cancelCarry("IK canceled")
    }
  }

  private cancelCarry(reason: string): void {
    this.carryCloud.enabled = false
    this.grabInteractor = null
    this.state = CarryState.Ready
    print(`${LOG_TAG} Canceled #${this.grabId} (${reason}): back to Ready, try again`)
    if (this.onCanceled) {
      this.onCanceled()
    }
  }

  /** Back to Ready: hides the drop marker and reset button. Also fires onReset. */
  reset(): void {
    this.carryCloud.enabled = false
    this.releaseBase.enabled = false
    this.resetButton.enabled = false
    this.grabInteractor = null
    this.setCoverHover(false)
    this.state = CarryState.Ready
    print(`${LOG_TAG} Reset: Ready`)
    if (this.onReset) {
      this.onReset()
    }
  }

  // ---------------------------------------------------------------- carry

  private onUpdate(): void {
    if (this.state !== CarryState.Carrying || this.grabInteractor === null) {
      return
    }
    const dt = getDeltaTime()
    const interactor = this.grabInteractor

    // Watchdogs: a lost trigger or hand never becomes a release.
    this.lostTriggerTime = interactor.isTriggering ? 0 : this.lostTriggerTime + dt
    if (this.lostTriggerTime > LOST_TRIGGER_GRACE_S) {
      this.cancelCarry("trigger lost")
      return
    }
    const hand = handFor(interactor)
    this.lostHandTime = hand && !hand.isTracked() ? this.lostHandTime + dt : 0
    if (this.lostHandTime > LOST_HAND_GRACE_S) {
      this.cancelCarry("hand lost")
      return
    }

    const target = this.carryTarget(interactor)
    if (target === null) {
      return // hold still for this frame; never drop on missing data
    }
    // Hand velocity from the raw pinch point, smoothed, for throw detection on release.
    if (this.lastRawTarget !== null && dt > 0) {
      const raw = target.sub(this.lastRawTarget).uniformScale(1 / dt)
      this.velocity = vec3.lerp(this.velocity, raw, 1 - Math.exp(-VELOCITY_SMOOTH_RATE * dt))
    }
    this.lastRawTarget = target
    const t = 1 - Math.exp(-CARRY_FOLLOW_RATE * dt)
    this.carryPos = vec3.lerp(this.carryPos, target, t)
    this.carryCloud.getTransform().setWorldPosition(this.carryPos)
  }

  /** Pinch midpoint for a hand; the interactor ray at the grab distance otherwise (mouse). */
  private carryTarget(interactor: Interactor): vec3 | null {
    const hand = handFor(interactor)
    if (hand) {
      if (!hand.isTracked()) {
        return null
      }
      return hand.thumbTip.position.add(hand.indexTip.position).uniformScale(0.5)
    }
    const start = interactor.startPoint
    const dir = interactor.direction
    if (start === null || dir === null) {
      return null
    }
    return start.add(dir.normalize().uniformScale(this.grabDistance))
  }

  // ---------------------------------------------------------------- layout

  private placeInFrontOfWearer(): void {
    this.camera = findWorldCamera()
    let eye = new vec3(0, 0, 0)
    let forward = new vec3(0, 0, -1)
    if (this.camera) {
      const camT = this.camera.getSceneObject().getTransform()
      eye = camT.getWorldPosition()
      const back = camT.back // a camera looks down its local -Z
      const flat = new vec3(back.x, 0, back.z)
      if (flat.length > 0.001) {
        forward = flat.normalize()
      }
    } else {
      print(`${LOG_TAG} No tracked camera found; placing the cover at the origin view`)
    }
    forward = quat.angleAxis(GROUP_YAW_LEFT_DEG * MathUtils.DegToRad, vec3.up()).multiplyVec3(forward)
    const right = forward.cross(vec3.up()).normalize()
    const coverPos = eye.add(forward.uniformScale(COVER_DISTANCE)).add(new vec3(0, -COVER_BELOW_EYE, 0))
    const facing = quat.lookAt(forward.uniformScale(-1), vec3.up()) // +Z toward the wearer

    const coverT = this.cover.getTransform()
    coverT.setWorldPosition(coverPos)
    coverT.setWorldRotation(facing)

    const resetT = this.resetButton.getTransform()
    resetT.setWorldPosition(coverPos.add(right.uniformScale(-RESET_OFFSET_SIDE)))
    resetT.setWorldRotation(facing)
  }

  private yawFacingWearer(pos: vec3): quat {
    if (!this.camera) {
      return quat.quatIdentity()
    }
    const toEye = this.camera.getSceneObject().getTransform().getWorldPosition().sub(pos)
    const flat = new vec3(toEye.x, 0, toEye.z)
    return flat.length > 0.001 ? quat.lookAt(flat.normalize(), vec3.up()) : quat.quatIdentity()
  }

  private setCoverHover(hovered: boolean): void {
    const s = hovered && this.state === CarryState.Ready ? HOVER_SCALE : 1
    this.cover.getTransform().setLocalScale(new vec3(s, s, s))
  }

  // ---------------------------------------------------------------- construction

  private buildCover(): SceneObject {
    const cover = this.createMesh("CoverCard", this.sceneObject, (d) =>
      buildBox(d, [COVER_SIZE, COVER_SIZE, COVER_THICKNESS]),
    COVER_COLOR)
    // Asymmetric art detail on the wearer-facing (+Z) side.
    const art = this.createMesh("CoverArt", cover, (d) => buildBox(d, [6, 6, 0.4]), COVER_ART_COLOR)
    art.getTransform().setLocalPosition(new vec3(2.5, 2.5, COVER_THICKNESS / 2 + 0.2))
    return cover
  }

  private buildReleaseBase(): SceneObject {
    const base = this.createMesh("ReleaseBase", this.sceneObject, (d) =>
      buildDisc(d, DROP_DISC_DIAMETER, DROP_DISC_THICKNESS),
    DROP_COLOR)
    const post = this.createMesh("DropPost", base, (d) => buildBox(d, [1.5, DROP_POST_HEIGHT, 1.5]), DROP_COLOR)
    post.getTransform().setLocalPosition(new vec3(0, DROP_POST_HEIGHT / 2, 0))
    return base
  }

  private createShape(
    name: string,
    parent: SceneObject,
    build: (d: MeshData, size: number) => void,
    size: number,
    color: vec4,
  ): SceneObject {
    return this.createMesh(name, parent, (d) => build(d, size), color)
  }

  private createMesh(name: string, parent: SceneObject, build: (d: MeshData) => void, color: vec4): SceneObject {
    const obj = global.scene.createSceneObject(name)
    obj.setParent(parent)
    const data = new MeshData(color)
    build(data)
    const builder = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3, normalized: true},
      {name: "color", components: 4},
    ])
    builder.topology = MeshTopology.Triangles
    builder.indexType = MeshIndexType.UInt16
    builder.appendVerticesInterleaved(data.vertices)
    builder.appendIndices(data.indices)
    builder.updateMesh()
    const rmv = obj.createComponent("Component.RenderMeshVisual")
    rmv.mesh = builder.getMesh()
    if (this.material) {
      rmv.mainMaterial = this.material
    }
    return obj
  }

  /** Collider first, then the Interactable, so IK registers the collider with it. */
  private addInteractable(obj: SceneObject, colliderSize: vec3): Interactable {
    const collider = obj.createComponent("Physics.ColliderComponent")
    const shape = Shape.createBoxShape()
    shape.size = colliderSize
    collider.shape = shape
    collider.fitVisual = false
    const interactable = obj.createComponent(Interactable.getTypeName())
    interactable.targetingMode = 3 // Direct + Indirect
    interactable.allowMultipleInteractors = false
    return interactable
  }
}

// ------------------------------------------------------------------ helpers

function loadSharedMaterial(): Material | null {
  try {
    return requireAsset("../Materials/VertexColorUnlit.mat") as Material
  } catch (e) {
    print(`${LOG_TAG} Could not load ../Materials/VertexColorUnlit.mat: ${e}`)
    return null
  }
}

function handFor(interactor: Interactor) {
  if (interactor.inputType === InteractorInputType.LeftHand) {
    return IK.HandInputData.getHand("left")
  }
  if (interactor.inputType === InteractorInputType.RightHand) {
    return IK.HandInputData.getHand("right")
  }
  return null
}

function inputName(interactor: Interactor): string {
  return InteractorInputType[interactor.inputType] ?? `input ${interactor.inputType}`
}

function findWorldCamera(): Camera | null {
  let fallback: Camera | null = null
  const visit = (obj: SceneObject): Camera | null => {
    const cam = obj.getComponent("Component.Camera")
    if (cam) {
      if (obj.getComponent("Component.DeviceTracking")) {
        return cam
      }
      fallback = fallback ?? cam
    }
    for (let i = 0; i < obj.getChildrenCount(); i++) {
      const found = visit(obj.getChild(i))
      if (found) {
        return found
      }
    }
    return null
  }
  for (let i = 0; i < global.scene.getRootObjectsCount(); i++) {
    const found = visit(global.scene.getRootObject(i))
    if (found) {
      return found
    }
  }
  return fallback
}

function fmt(v: vec3): string {
  return `(${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)})`
}

// ------------------------------------------------------------------ meshes
// Vertex-coloured meshes for the shared unlit material. A fixed directional shade is
// baked into the colours so shapes read as 3D. Every triangle is CCW from outside.

const LIGHT_DIR: Vec3Tuple = normalize([0.4, 0.8, 0.45])
const AMBIENT = 0.45
const DIFFUSE = 0.55

class MeshData {
  readonly vertices: number[] = []
  readonly indices: number[] = []
  private count = 0

  constructor(private readonly base: vec4) {}

  get vertexCount(): number {
    return this.count
  }

  shade(n: Vec3Tuple): number[] {
    const k = AMBIENT + DIFFUSE * Math.max(0, dot(n, LIGHT_DIR))
    return [this.base.r * k, this.base.g * k, this.base.b * k, this.base.a]
  }

  addVertex(p: Vec3Tuple, n: Vec3Tuple, c: number[]): number {
    this.vertices.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c[3])
    return this.count++
  }

  addTri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c)
  }
}

/** Box centred on the origin; `size` is one edge length or [x, y, z] edge lengths. */
function buildBox(d: MeshData, size: number | Vec3Tuple): void {
  const [x, y, z] = typeof size === "number" ? [size / 2, size / 2, size / 2] : [size[0] / 2, size[1] / 2, size[2] / 2]
  const face = (p0: Vec3Tuple, p1: Vec3Tuple, p2: Vec3Tuple, p3: Vec3Tuple, n: Vec3Tuple): void => {
    const c = d.shade(n)
    const i0 = d.addVertex(p0, n, c)
    const i1 = d.addVertex(p1, n, c)
    const i2 = d.addVertex(p2, n, c)
    const i3 = d.addVertex(p3, n, c)
    d.addTri(i0, i1, i2)
    d.addTri(i0, i2, i3)
  }
  face([x, -y, -z], [x, y, -z], [x, y, z], [x, -y, z], [1, 0, 0])
  face([-x, -y, z], [-x, y, z], [-x, y, -z], [-x, -y, -z], [-1, 0, 0])
  face([-x, y, -z], [-x, y, z], [x, y, z], [x, y, -z], [0, 1, 0])
  face([-x, -y, z], [-x, -y, -z], [x, -y, -z], [x, -y, z], [0, -1, 0])
  face([-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z], [0, 0, 1])
  face([x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z], [0, 0, -1])
}

/** Flat cylinder lying in the XZ plane (axis +Y). */
function buildDisc(d: MeshData, diameter: number, thickness: number): void {
  const r = diameter / 2
  const hy = thickness / 2
  const seg = 40
  const rimStart = d.vertexCount
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2
    const n: Vec3Tuple = [Math.cos(a), 0, Math.sin(a)]
    const c = d.shade(n)
    d.addVertex([r * n[0], -hy, r * n[2]], n, c)
    d.addVertex([r * n[0], hy, r * n[2]], n, c)
  }
  for (let i = 0; i < seg; i++) {
    const b0 = rimStart + i * 2
    d.addTri(b0, b0 + 1, b0 + 2)
    d.addTri(b0 + 1, b0 + 3, b0 + 2)
  }
  for (const ny of [1, -1]) {
    const n: Vec3Tuple = [0, ny, 0]
    const c = d.shade(n)
    const y = hy * ny
    const center = d.addVertex([0, y, 0], n, c)
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2
      d.addVertex([r * Math.cos(a), y, r * Math.sin(a)], n, c)
    }
    for (let i = 0; i < seg; i++) {
      const i0 = center + 1 + i
      const i1 = center + 1 + ((i + 1) % seg)
      if (ny > 0) {
        d.addTri(center, i1, i0)
      } else {
        d.addTri(center, i0, i1)
      }
    }
  }
}

/** Flat-shaded latitude/longitude sphere. */
function buildSphere(d: MeshData, diameter: number): void {
  const r = diameter / 2
  const rings = 8
  const segs = 12
  const point = (i: number, j: number): Vec3Tuple => {
    const theta = (i / rings) * Math.PI
    const phi = (j / segs) * Math.PI * 2
    return [r * Math.sin(theta) * Math.cos(phi), r * Math.cos(theta), r * Math.sin(theta) * Math.sin(phi)]
  }
  const tri = (a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple): void => {
    let n = normalize(cross(sub(b, a), sub(c, a)))
    const centroid: Vec3Tuple = [a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]]
    if (dot(n, centroid) < 0) {
      const tmp = b
      b = c
      c = tmp
      n = [-n[0], -n[1], -n[2]]
    }
    const col = d.shade(n)
    d.addTri(d.addVertex(a, n, col), d.addVertex(b, n, col), d.addVertex(c, n, col))
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = point(i, j)
      const b = point(i + 1, j)
      const c = point(i, j + 1)
      const e = point(i + 1, j + 1)
      if (i > 0) {
        tri(a, c, b)
      }
      if (i < rings - 1) {
        tri(c, e, b)
      }
    }
  }
}

function normalize(v: Vec3Tuple): Vec3Tuple {
  const len = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / len, v[1] / len, v[2] / len]
}
function sub(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function cross(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
function dot(a: Vec3Tuple, b: Vec3Tuple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
