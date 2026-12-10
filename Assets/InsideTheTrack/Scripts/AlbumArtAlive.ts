/**
 * AlbumArtAlive — makes the spatialized album cover feel alive once it is 3D.
 *
 * Three slow, layered motions, all applied on top of whatever else drives the image:
 *  - Breathing depth: the relief swells and settles (multiplies the material depth scale).
 *  - Parallax drift: the focal point wanders, so the scene inside the frame shifts like a window.
 *  - Sway: the 3D mesh itself bobs and tilts slightly (the mesh child only, never the root,
 *    so SpatialImageImmersion keeps full control of where the image is).
 *
 * Runs in LateUpdate, after SpatialImageDepthAnimator has written its depth for the frame, so
 * angle flattening and the immersion depth boost still work. While the wearer is inside the
 * image (immersion set), motion is scaled down to `insideAmount` to stay comfortable.
 */
import {SpatialImageImmersion} from "./SpatialImageImmersion"

const LOG_TAG = "[AlbumArtAlive]"
const TWO_PI = Math.PI * 2

@component
export class AlbumArtAlive extends BaseScriptComponent {
  @typename
  SpatialImage: keyof ComponentNameMap

  @input("SpatialImage")
  @hint("The Spatial Image component to bring to life")
  spatializer: any

  @input
  @allowUndefined
  @hint("Optional: motion is calmed while the wearer is inside the image")
  immersion: SpatialImageImmersion

  @input
  @hint("Depth breathing: fraction the relief swells by (0.15 = +/-15%)")
  breatheAmount: number = 0.15

  @input
  @hint("Seconds per breath")
  breathePeriod: number = 4.5

  @input
  @hint("Parallax drift of the focal point (cm)")
  parallaxAmount: number = 35

  @input
  @hint("Seconds per parallax cycle")
  parallaxPeriod: number = 9

  @input
  @hint("Sway tilt of the 3D mesh (degrees)")
  swayDegrees: number = 2.5

  @input
  @hint("Bob of the 3D mesh (cm)")
  bobAmount: number = 0.8

  @input
  @hint("Seconds per sway cycle")
  swayPeriod: number = 7

  @input
  @hint("Seconds to fade the motion in after the image becomes 3D")
  fadeInSeconds: number = 1.5

  @input
  @hint("Motion multiplier while the wearer is inside the image (0-1)")
  insideAmount: number = 0.3

  private time = 0
  private strength = 0 // 0..1, eased in once the mesh exists
  private calm = 1 // eased toward insideAmount while immersed

  // Values we wrote last frame, so we never compound onto our own output.
  private lastDepthWritten = NaN
  private depthBase = 0
  private lastOffsetWritten = NaN
  private offsetBase = 0

  private mesh: SceneObject | null = null
  private meshBasePos = vec3.zero()
  private meshBaseRot = quat.quatIdentity()

  onAwake(): void {
    if (!this.spatializer) {
      print(`${LOG_TAG} No Spatial Image assigned; disabled`)
      return
    }
    this.createEvent("LateUpdateEvent").bind(() => this.onLateUpdate())
  }

  private onLateUpdate(): void {
    const material: Material = this.spatializer.material
    const rmv: RenderMeshVisual | null = this.spatializer.renderMeshVisual
    if (!material || !rmv) {
      // Not 3D yet (or a new image is loading): restart the fade-in.
      this.strength = 0
      this.mesh = null
      return
    }

    const dt = getDeltaTime()
    this.time += dt
    this.trackMesh(rmv.getSceneObject())

    const fadeRate = this.fadeInSeconds > 0 ? dt / this.fadeInSeconds : 1
    this.strength = Math.min(1, this.strength + fadeRate)
    const inside = this.immersion ? this.immersion.isInside() : false
    const calmTarget = inside ? this.insideAmount : 1
    this.calm += (calmTarget - this.calm) * Math.min(1, dt * 2)
    const k = easeInOut(this.strength) * this.calm

    this.applyDepth(material, k)
    this.applyParallax(material, k)
    this.applySway(k)
  }

  private applyDepth(material: Material, k: number): void {
    const current = material.mainPass.depthScale as number
    // If someone else wrote depth this frame (the depth animator does, every Update), that is
    // the new base; otherwise keep the base we multiplied last frame.
    if (current !== this.lastDepthWritten) this.depthBase = current
    const breath = Math.sin((this.time / this.breathePeriod) * TWO_PI)
    const value = this.depthBase * (1 + this.breatheAmount * breath * k)
    material.mainPass.depthScale = value
    this.lastDepthWritten = material.mainPass.depthScale as number
  }

  private applyParallax(material: Material, k: number): void {
    const current = material.mainPass.frameOffset as number
    if (current !== this.lastOffsetWritten) this.offsetBase = current
    // Two incommensurate sines so the drift never visibly loops.
    const t = (this.time / this.parallaxPeriod) * TWO_PI
    const drift = 0.7 * Math.sin(t) + 0.3 * Math.sin(t * 2.37 + 1.1)
    material.mainPass.frameOffset = this.offsetBase + this.parallaxAmount * drift * k
    this.lastOffsetWritten = material.mainPass.frameOffset as number
  }

  private applySway(k: number): void {
    if (!this.mesh) return
    const t = (this.time / this.swayPeriod) * TWO_PI
    const tiltX = this.swayDegrees * Math.sin(t * 0.83 + 0.4) * k
    const tiltY = this.swayDegrees * Math.sin(t) * k
    const bob = this.bobAmount * Math.sin(t * 1.31) * k
    const rot = quat.fromEulerAngles(tiltX * MathUtils.DegToRad, tiltY * MathUtils.DegToRad, 0)
    const tr = this.mesh.getTransform()
    tr.setLocalRotation(this.meshBaseRot.multiply(rot))
    tr.setLocalPosition(this.meshBasePos.add(new vec3(0, bob, 0)))
  }

  /** Captures the mesh's resting pose the first time we see it (and after each new image). */
  private trackMesh(obj: SceneObject): void {
    if (this.mesh && this.mesh.isSame(obj)) return
    this.mesh = obj
    const tr = obj.getTransform()
    this.meshBasePos = tr.getLocalPosition()
    this.meshBaseRot = tr.getLocalRotation()
    this.lastDepthWritten = NaN
    this.lastOffsetWritten = NaN
    print(`${LOG_TAG} Cover is 3D: breathing, parallax and sway fading in`)
  }
}

function easeInOut(x: number): number {
  return -(Math.cos(Math.PI * x) - 1) / 2
}
