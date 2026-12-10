/**
 * SpatialImageImmersion — brings a spatialized image toward the wearer until they are inside it.
 * The image flies to just in front of the eyes, turns to face them, grows until it fills the view
 * and deepens, then stays world-locked so the wearer can look around inside it. exit() sends it
 * back to where it was.
 *
 * Wiring: `target` is the object holding the spatial image (moved, turned and scaled as one),
 * `flatImage` the flat placeholder used to find the image's center and size. The depth animator
 * and angle validator are optional; with them the depth deepens and does not flatten while inside.
 *
 * Leaving: a pinch (or click in Preview) that is not aimed at any interactive object, or stepping
 * back `exitStepBack` cm, sends the image back. exit() does the same from code.
 */
import {Interactor, InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {IK} from "InteractionKit.lspkg/IK"
import {SpatialImageAngleValidator} from "SpatialImage.lspkg/Scripts/SpatialImageAngleValidator"
import {SpatialImageDepthAnimator} from "SpatialImage.lspkg/Scripts/SpatialImageDepthAnimator"

enum ImmersionState {
  Outside = "Outside",
  Entering = "Entering",
  Inside = "Inside",
  Exiting = "Exiting",
}

const LOG_TAG = "[Immersion]"
// While inside, any head direction counts as a valid viewing angle.
const INSIDE_VALID_ANGLE = 89
// A pinch still held from before the image arrived must not count as the exit pinch.
const EXIT_PINCH_GRACE_S = 0.5

@component
export class SpatialImageImmersion extends BaseScriptComponent {
  @typename
  SpatialImage: keyof ComponentNameMap

  @input
  @hint("The object holding the spatial image; moved, turned and scaled as one")
  target: SceneObject

  @input
  @hint("The flat placeholder Image; gives the image's center and size")
  flatImage: Image

  @input("SpatialImage")
  @allowUndefined
  @hint("The Spatial Image component; its depth scale is the base for the depth boost")
  spatializer: any

  @input
  @allowUndefined
  depthAnimator: SpatialImageDepthAnimator

  @input
  @allowUndefined
  angleValidator: SpatialImageAngleValidator

  @input
  @hint("Distance from the eyes to the image when inside (cm)")
  distance: number = 80

  @input
  @hint("How much of the horizontal view the image spans when inside (degrees)")
  fillAngle: number = 140

  @input
  @hint("Extra depth while inside, on top of the growth (1 = none)")
  depthBoost: number = 1.3

  @input
  @hint("Seconds to fly in, and to fly back out")
  duration: number = 2.5

  @input
  @hint("Leave with a pinch that is not aimed at any interactive object")
  exitOnPinch: boolean = true

  @input
  @hint("Leave by stepping back this far from where you were when inside (cm, 0 = off)")
  exitStepBack: number = 40

  /**
   * Called when the image starts flying back: where the flat image will land (center, rotation,
   * width, height in cm) and how many seconds until it gets there.
   */
  onExiting: ((position: vec3, rotation: quat, width: number, height: number, seconds: number) => void) | null =
    null

  private state = ImmersionState.Outside
  private imageOutsidePos = vec3.zero()
  private imageOutsideRot = quat.quatIdentity()
  private imageOutsideSize = vec3.one()
  private insideTime = 0
  private insideEye = vec3.zero()
  private insideForward = new vec3(0, 0, -1)
  private interactors: Interactor[] = []
  private wasTriggering: boolean[] = []
  private progress = 0
  private camera: Camera | null = null
  private baseDepth = 0
  private savedValidAngle = 25

  private fromPos = vec3.zero()
  private fromRot = quat.quatIdentity()
  private fromScale = vec3.one()
  private toPos = vec3.zero()
  private toRot = quat.quatIdentity()
  private toScale = vec3.one()
  private outsidePos = vec3.zero()
  private outsideRot = quat.quatIdentity()
  private outsideScale = vec3.one()

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      this.camera = findWorldCamera()
      this.baseDepth = this.spatializer ? this.spatializer.depthScale : 0
    })
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  isInside(): boolean {
    return this.state === ImmersionState.Inside
  }

  /** Flies the image in around the wearer. Ignored unless it is outside. */
  enter(): void {
    if (this.state !== ImmersionState.Outside) {
      return
    }
    if (!this.camera || !this.target || !this.flatImage) {
      print(`${LOG_TAG} Missing camera, target or flat image; cannot enter`)
      return
    }
    const camT = this.camera.getSceneObject().getTransform()
    const eye = camT.getWorldPosition()
    const back = camT.back // a camera looks down its local -Z
    const flatFwd = new vec3(back.x, 0, back.z)
    const forward = flatFwd.length > 0.001 ? flatFwd.normalize() : new vec3(0, 0, -1)

    const t = this.target.getTransform()
    this.outsidePos = t.getWorldPosition()
    this.outsideRot = t.getWorldRotation()
    this.outsideScale = t.getWorldScale()

    const imageT = this.flatImage.getSceneObject().getTransform()
    const center = imageT.getWorldPosition()
    const width = Math.abs(imageT.getWorldScale().x)
    this.imageOutsidePos = center
    this.imageOutsideRot = imageT.getWorldRotation()
    this.imageOutsideSize = imageT.getWorldScale()
    const fillWidth = 2 * this.distance * Math.tan((this.fillAngle / 2) * MathUtils.DegToRad)
    const grow = width > 0.001 ? fillWidth / width : 1

    // Turn about the vertical so the image keeps facing the wearer, now from straight ahead.
    const toEyeNow = eye.sub(center)
    const flatToEye = new vec3(toEyeNow.x, 0, toEyeNow.z)
    const turn =
      flatToEye.length > 0.001 ? quat.rotationFromTo(flatToEye.normalize(), forward.uniformScale(-1)) : quat.quatIdentity()
    this.toRot = turn.multiply(this.outsideRot)
    this.toScale = this.outsideScale.uniformScale(grow)

    // Keep the image center's offset from the target origin, turned and grown with it.
    const centerOffset = this.outsideRot.invert().multiplyVec3(center.sub(this.outsidePos))
    const insideCenter = eye.add(forward.uniformScale(this.distance))
    this.toPos = insideCenter.sub(this.toRot.multiplyVec3(centerOffset.uniformScale(grow)))
    this.insideForward = forward

    this.fromPos = this.outsidePos
    this.fromRot = this.outsideRot
    this.fromScale = this.outsideScale
    if (this.angleValidator) {
      this.savedValidAngle = this.angleValidator.validZoneAngle
      this.angleValidator.setValidZoneAngle(INSIDE_VALID_ANGLE)
    }
    this.progress = 0
    this.state = ImmersionState.Entering
    print(`${LOG_TAG} Entering: ${width.toFixed(0)} cm image grows x${grow.toFixed(1)} to surround the wearer`)
  }

  /** Sends the image back to where it was before enter(). Ignored unless inside. */
  exit(reason: string = "exit()"): void {
    if (this.state !== ImmersionState.Inside) {
      return
    }
    const t = this.target.getTransform()
    this.fromPos = t.getWorldPosition()
    this.fromRot = t.getWorldRotation()
    this.fromScale = t.getWorldScale()
    this.toPos = this.outsidePos
    this.toRot = this.outsideRot
    this.toScale = this.outsideScale
    this.progress = 0
    this.state = ImmersionState.Exiting
    print(`${LOG_TAG} Exiting (${reason})`)
    if (this.onExiting) {
      const size = this.imageOutsideSize
      this.onExiting(this.imageOutsidePos, this.imageOutsideRot, Math.abs(size.x), Math.abs(size.y), this.duration)
    }
  }

  private onUpdate(): void {
    if (this.state === ImmersionState.Inside) {
      this.checkExitTriggers()
      return
    }
    if (this.state !== ImmersionState.Entering && this.state !== ImmersionState.Exiting) {
      return
    }
    this.progress = Math.min(1, this.progress + getDeltaTime() / Math.max(this.duration, 0.01))
    const e = easeInOutCubic(this.progress)
    const t = this.target.getTransform()
    t.setWorldPosition(vec3.lerp(this.fromPos, this.toPos, e))
    t.setWorldRotation(quat.slerp(this.fromRot, this.toRot, e))
    t.setWorldScale(vec3.lerp(this.fromScale, this.toScale, e))

    const entering = this.state === ImmersionState.Entering
    if (this.depthAnimator && this.baseDepth > 0) {
      const boost = entering ? 1 + (this.depthBoost - 1) * e : this.depthBoost + (1 - this.depthBoost) * e
      this.depthAnimator.setBaseDepthScale(this.baseDepth * boost)
    }

    if (this.progress >= 1) {
      if (entering) {
        this.state = ImmersionState.Inside
        this.startWatchingExits()
        print(`${LOG_TAG} Inside`)
      } else {
        if (this.angleValidator) {
          this.angleValidator.setValidZoneAngle(this.savedValidAngle)
        }
        this.state = ImmersionState.Outside
        print(`${LOG_TAG} Outside`)
      }
    }
  }

  private startWatchingExits(): void {
    this.insideTime = 0
    this.insideEye = this.camera ? this.camera.getSceneObject().getTransform().getWorldPosition() : vec3.zero()
    // Re-read the interactors each time: hands can register after the Lens starts.
    this.interactors = IK.InteractionManager.getInteractorsByType(InteractorInputType.All)
    this.wasTriggering = this.interactors.map((interactor) => interactor.isTriggering)
  }

  private checkExitTriggers(): void {
    this.insideTime += getDeltaTime()

    if (this.exitStepBack > 0 && this.camera) {
      const moved = this.camera.getSceneObject().getTransform().getWorldPosition().sub(this.insideEye)
      // Away from the image is against the direction the wearer faced when the image arrived.
      if (moved.dot(this.insideForward) < -this.exitStepBack) {
        this.exit("stepped back")
        return
      }
    }

    if (!this.exitOnPinch) {
      return
    }
    for (let i = 0; i < this.interactors.length; i++) {
      const interactor = this.interactors[i]
      const triggering = interactor.isTriggering
      const pinchStarted = triggering && !this.wasTriggering[i]
      this.wasTriggering[i] = triggering
      // Only a new pinch aimed at nothing interactive, so UI pinches (like the Spotify panel) still work.
      if (pinchStarted && this.insideTime > EXIT_PINCH_GRACE_S && !interactor.currentInteractable) {
        this.exit("pinch")
        return
      }
    }
  }
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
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
