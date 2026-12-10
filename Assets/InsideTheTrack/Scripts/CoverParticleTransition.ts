/**
 * CoverParticleTransition — plays the cover-to-depth particle burst the moment a Spatial Image
 * finishes spatializing. The flat cover is replaced by a 48 x 48 mosaic of particles colored from
 * the cover; they lift toward the viewer (bright areas further) and dissolve while the depth mesh
 * eases in behind them.
 *
 * Wiring: `spatializer` is the SpatialImage package's "Spatial Image" component, `flatImage` the
 * flat placeholder Image it swaps away from, `vfx` the CoverToDepthParticles VFX on a child object.
 * Call play() to fire it by hand. With `immersion` set, the image then flies in around the wearer,
 * and when it flies back out the burst plays in reverse, gathering onto the image as it lands.
 */
import {SpatialImageImmersion} from "./SpatialImageImmersion"

@component
export class CoverParticleTransition extends BaseScriptComponent {
  @typename
  SpatialImage: keyof ComponentNameMap

  @input("SpatialImage")
  @allowUndefined
  @hint("The Spatial Image component whose successful load fires the effect")
  spatializer: any

  @input
  @allowUndefined
  @hint("The flat placeholder Image; its texture and size seed the particles")
  flatImage: Image

  @input
  @hint("The CoverToDepthParticles VFX")
  vfx: VFXComponent

  @input
  @hint("How far toward the viewer the brightest particles travel (cm)")
  lift: number = 20

  @input
  @hint("Seconds until the last particle has faded")
  duration: number = 1.6

  @input
  @allowUndefined
  @hint("Optional: brings the image in around the wearer after the particles")
  immersion: SpatialImageImmersion

  @input
  @hint("Seconds after the burst starts before the image flies in")
  immersionDelay: number = 1.0

  @input
  @hint("Fire once at Lens start, for testing without a spatialization")
  playOnStart: boolean = false

  @input
  @hint("Fire as soon as the spatial image finishes loading. Off: only when play() is called (e.g. by AlbumThrowFlow).")
  playOnSpatialized: boolean = true

  @input
  @allowUndefined
  @hint("Optional: the CoverAmbientParticles VFX; keeps dust peeling off the 3D cover after the burst")
  ambientVfx: VFXComponent

  @input
  @hint("Seconds after the burst starts before the ambient dust begins (overlaps the burst fade)")
  ambientDelay: number = 1.0

  @input
  @hint("How far the ambient dust drifts toward the viewer over its life (cm, at cover size)")
  ambientLift: number = 30

  @input
  @hint("Seconds each ambient mote lives")
  ambientLifetime: number = 6

  private hideEvent: DelayedCallbackEvent
  private ambientEvent: DelayedCallbackEvent
  private enterEvent: DelayedCallbackEvent
  private reverseEvent: DelayedCallbackEvent
  private landingPos = vec3.zero()
  private landingRot = quat.quatIdentity()
  private landingWidth = 0
  private landingHeight = 0

  onAwake(): void {
    // The VFX component can lose its asset link when the scene reloads; load the graph directly then.
    if (!this.vfx.asset) {
      this.vfx.asset = requireAsset("../VFX/CoverToDepthParticles.graphVfx") as VFXAsset
    }
    // Each instance gets its own copy so properties set here never leak into another one.
    this.vfx.asset = this.vfx.asset.clone()
    this.vfx.getSceneObject().enabled = false
    this.hideEvent = this.createEvent("DelayedCallbackEvent")
    this.hideEvent.bind(() => {
      this.vfx.getSceneObject().enabled = false
    })
    this.enterEvent = this.createEvent("DelayedCallbackEvent")
    this.enterEvent.bind(() => {
      if (this.immersion) {
        this.immersion.enter()
      }
    })
    this.reverseEvent = this.createEvent("DelayedCallbackEvent")
    this.reverseEvent.bind(() => {
      const texture = this.flatImage ? this.flatImage.mainMaterial.mainPass.baseTex : null
      if (texture) {
        this.burst(texture, this.landingPos, this.landingRot, this.landingWidth, this.landingHeight, true)
      }
    })
    if (this.ambientVfx) {
      if (!this.ambientVfx.asset) {
        this.ambientVfx.asset = requireAsset("../VFX/CoverAmbientParticles.graphVfx") as VFXAsset
      }
      this.ambientVfx.asset = this.ambientVfx.asset.clone()
      this.ambientVfx.getSceneObject().enabled = false
    }
    this.ambientEvent = this.createEvent("DelayedCallbackEvent")
    this.ambientEvent.bind(() => this.startAmbient())
    this.createEvent("OnStartEvent").bind(() => this.onStart())
  }

  private onStart(): void {
    if (this.immersion) {
      // Time the reverse burst so the particles finish gathering just as the image lands.
      this.immersion.onExiting = (position, rotation, width, height, seconds) => {
        this.landingPos = position
        this.landingRot = rotation
        this.landingWidth = width
        this.landingHeight = height
        this.reverseEvent.reset(Math.max(0, seconds - this.duration))
      }
    }
    if (this.spatializer) {
      this.spatializer.onLoaded.add((status: number) => {
        if (status === 1 && this.playOnSpatialized) {
          this.play()
        }
      })
    }
    if (this.playOnStart) {
      this.play()
    }
  }

  /** Breaks the current flat cover into particles at its exact place and size. */
  play(): void {
    if (!this.flatImage) {
      print("[CoverParticles] No flat image wired; skipped")
      return
    }
    const texture = this.flatImage.mainMaterial.mainPass.baseTex
    if (!texture) {
      print("[CoverParticles] No cover texture on the flat image; skipped")
      return
    }
    // The flat Image quad is 1 unit, scaled to the cover's size.
    const imageT = this.flatImage.getSceneObject().getTransform()
    const size = imageT.getWorldScale()
    this.burst(texture, imageT.getWorldPosition(), imageT.getWorldRotation(), Math.abs(size.x), Math.abs(size.y), false)
    if (this.immersion) {
      this.enterEvent.reset(this.immersionDelay)
    }
    if (this.ambientVfx) {
      this.ambientEvent.reset(this.ambientDelay)
    }
  }

  /**
   * Starts the long-running dust that keeps peeling off the whole cover. It sits next to the flat
   * image under the same parent (the immersion target), so it follows the image when it flies in
   * around the wearer and scales up with it.
   */
  private startAmbient(): void {
    const texture = this.flatImage ? this.flatImage.mainMaterial.mainPass.baseTex : null
    if (!this.ambientVfx || !texture) {
      return
    }
    const imageObj = this.flatImage.getSceneObject()
    const ambientObj = this.ambientVfx.getSceneObject()
    const parent = imageObj.getParent()
    if (parent && !(ambientObj.getParent() && ambientObj.getParent().isSame(parent))) {
      ambientObj.setParent(parent)
    }
    const imageT = imageObj.getTransform()
    const ambientT = ambientObj.getTransform()
    ambientT.setLocalPosition(imageT.getLocalPosition())
    ambientT.setLocalRotation(imageT.getLocalRotation())
    ambientT.setLocalScale(vec3.one())
    // The flat Image quad is 1 unit, scaled to the cover's size in its parent's space.
    const size = imageT.getLocalScale()

    const props = this.ambientVfx.asset.properties as any
    props.coverTex = texture
    props.imageWidth = Math.abs(size.x)
    props.imageHeight = Math.abs(size.y)
    props.lift = this.ambientLift
    props.duration = this.ambientLifetime
    props.reverse = 0

    ambientObj.enabled = true
    this.ambientVfx.restart()
    print(`[CoverParticles] Ambient dust started over a ${Math.abs(size.x).toFixed(1)} x ${Math.abs(size.y).toFixed(1)} cover`)
  }

  /** Plays the burst over an image at this pose; reverse gathers the particles onto it instead. */
  private burst(texture: Texture, position: vec3, rotation: quat, width: number, height: number, reverse: boolean): void {
    const vfxT = this.vfx.getSceneObject().getTransform()
    vfxT.setWorldPosition(position)
    vfxT.setWorldRotation(rotation)
    vfxT.setWorldScale(vec3.one())

    const props = this.vfx.asset.properties as any
    props.coverTex = texture
    props.imageWidth = width
    props.imageHeight = height
    props.lift = this.lift
    props.duration = this.duration
    props.reverse = reverse ? 1 : 0

    this.vfx.getSceneObject().enabled = true
    this.vfx.restart()
    this.hideEvent.reset(this.duration + 0.2)
    const kind = reverse ? "Gather" : "Burst"
    print(`[CoverParticles] ${kind} over a ${width.toFixed(1)} x ${height.toFixed(1)} cm cover`)
  }
}
