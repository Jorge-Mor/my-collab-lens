/**
 * CoverParticleTransition — plays the cover-to-depth particle burst the moment a Spatial Image
 * finishes spatializing. The flat cover is replaced by a 48 x 48 mosaic of particles colored from
 * the cover; they lift toward the viewer (bright areas further) and dissolve while the depth mesh
 * eases in behind them.
 *
 * Wiring: `spatializer` is the SpatialImage package's "Spatial Image" component, `flatImage` the
 * flat placeholder Image it swaps away from, `vfx` the CoverToDepthParticles VFX on a child object.
 * Call play() to fire it by hand. With `immersion` set, the image then flies in around the wearer.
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

  private hideEvent: DelayedCallbackEvent
  private enterEvent: DelayedCallbackEvent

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
    this.createEvent("OnStartEvent").bind(() => this.onStart())
  }

  private onStart(): void {
    if (this.spatializer) {
      this.spatializer.onLoaded.add((status: number) => {
        if (status === 1) {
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
    const imageT = this.flatImage.getSceneObject().getTransform()
    const vfxT = this.vfx.getSceneObject().getTransform()
    vfxT.setWorldPosition(imageT.getWorldPosition())
    vfxT.setWorldRotation(imageT.getWorldRotation())
    vfxT.setWorldScale(vec3.one())

    // The flat Image quad is 1 unit, scaled to the cover's size.
    const size = imageT.getWorldScale()
    const props = this.vfx.asset.properties as any
    props.coverTex = texture
    props.imageWidth = Math.abs(size.x)
    props.imageHeight = Math.abs(size.y)
    props.lift = this.lift
    props.duration = this.duration

    this.vfx.getSceneObject().enabled = true
    this.vfx.restart()
    this.hideEvent.reset(this.duration + 0.2)
    if (this.immersion) {
      this.enterEvent.reset(this.immersionDelay)
    }
    print(`[CoverParticles] Burst over a ${size.x.toFixed(1)} x ${size.y.toFixed(1)} cm cover`)
  }
}
