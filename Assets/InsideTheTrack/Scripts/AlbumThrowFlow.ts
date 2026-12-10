/**
 * AlbumThrowFlow — the album-to-glasses demo, end to end:
 *
 *   Waiting    glasses scan for an album on someone's phone (AlbumRecognizer, camera + Gemini)
 *   CoverReady the album was found on Spotify (OT's Mac bridge); its real cover appears as the
 *              pinchable card. Nothing plays yet.
 *   Held       pinch the card: it pixelates (particle burst) into a pixel cloud in your hand
 *   Playing    throw it at your glasses: the song starts on the "Specs" speaker (streamed into the
 *              glasses by SpotifyAudioStream) and the cover bursts into the 3D spatial image that
 *              flies in around you (CoverParticleTransition -> SpatialImageImmersion)
 *
 * A release that isn't a throw puts the card back. The reset button (after a throw) pauses the
 * music, sends the image back and starts scanning again.
 *
 * It switches the other scripts into this mode at start: AlbumRecognizer.autoPlay off,
 * AlbumArtSpatializer.followNowPlaying off, CoverParticleTransition.playOnSpatialized off, and the
 * spatial image is hidden until the throw.
 *
 * Preview: the camera can't see a phone, so set previewTestAlbum ("Album | Artist") to fake a
 * recognition; a mouse release always counts as a throw.
 */
import {AlbumRecognizer, Recognition} from "../../Spotify/Scripts/AlbumRecognizer"
import {AlbumArtSpatializer} from "../../Spotify/Scripts/AlbumArtSpatializer"
import {SpotifyController} from "../../Spotify/Scripts/SpotifyController"
import {SpotifyTrack} from "../../Spotify/Scripts/SpotifyClient"
import {CoverParticleTransition} from "./CoverParticleTransition"
import {InsideTheTrackInteraction} from "./InsideTheTrackInteraction"
import {SpatialImageImmersion} from "./SpatialImageImmersion"

enum FlowState {
  Waiting = "Waiting",
  CoverReady = "CoverReady",
  Held = "Held",
  Playing = "Playing",
}

const LOG_TAG = "[AlbumThrow]"
const CARD_ART_SIZE = 13.5 // cm, on the 14 cm card
const CARD_ART_OFFSET = 0.8 // cm in front of the card face
const HIDDEN_SCALE = 0.0001

@component
export class AlbumThrowFlow extends BaseScriptComponent {
  @input
  @hint("Finds the album on the phone screen and on Spotify")
  recognizer: AlbumRecognizer

  @input
  @hint("The pinch / carry / release interaction (gives grab, release and throw)")
  interaction: InsideTheTrackInteraction

  @input
  @hint("Downloads the cover and makes the 3D spatial image")
  artSpatializer: AlbumArtSpatializer

  @input
  @hint("The particle burst that brings the 3D image in around the wearer")
  particles: CoverParticleTransition

  @input
  @hint("Moves the spatial image around the wearer; its target is hidden until the throw")
  immersion: SpatialImageImmersion

  @input
  @hint("Plays the track (through the bridge on OT's Mac)")
  spotify: SpotifyController

  @input
  @hint("The spatial image's flat Image; its material is reused for the card art")
  flatImage: Image

  @input
  @hint("The CoverToDepthParticles VFX; a copy of its effect pixelates the card on grab")
  burstVfxSource: VFXComponent

  @input
  @hint("The CoverAmbientParticles VFX; a copy of its effect is the pixel cloud in the hand")
  cloudVfxSource: VFXComponent

  @input
  @allowUndefined
  @hint("Optional: a Text for short instructions")
  statusText: Text

  @input
  @hint("Width of the spatial image when the throw lands, before it flies in (cm)")
  landingWidth: number = 30

  @input
  @hint("Distance from the eyes where the thrown cover lands (cm)")
  landingDistance: number = 90

  @input
  @hint("Size of the pixel cloud held in the hand (cm)")
  handCloudSize: number = 9

  @input
  @hint("Preview only: fake a recognition, 'Album | Artist'. Ignored on Specs.")
  previewTestAlbum: string = ""

  private state = FlowState.Waiting
  private track: SpotifyTrack | null = null
  private coverTexture: Texture | null = null
  private cardArt: SceneObject | null = null
  private handCloud: VFXComponent | null = null
  private grabBurst: VFXComponent | null = null
  private galleryScale = vec3.one()
  private flatWidth = 1
  private softReset = false
  private camera: Camera | null = null
  private hideBurstEvent: DelayedCallbackEvent
  private hideGalleryEvent: DelayedCallbackEvent

  onAwake(): void {
    this.hideBurstEvent = this.createEvent("DelayedCallbackEvent")
    this.hideBurstEvent.bind(() => {
      if (this.grabBurst) this.grabBurst.getSceneObject().enabled = false
    })
    this.hideGalleryEvent = this.createEvent("DelayedCallbackEvent")
    this.hideGalleryEvent.bind(() => this.hideGallery())
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart(): void {
    this.camera = findWorldCamera()
    this.recognizer.autoPlay = false
    this.artSpatializer.followNowPlaying = false
    this.particles.playOnSpatialized = false
    this.interaction.showDropMarker = false

    const target = this.immersion.target
    this.galleryScale = target.getTransform().getWorldScale()
    this.flatWidth = Math.abs(this.flatImage.getSceneObject().getTransform().getWorldScale().x) || 1
    this.hideGallery()

    this.cardArt = this.buildCardArt()
    this.handCloud = this.buildVfx("HandPixelCloud", this.cloudVfxSource.asset, this.interaction.carryObject)
    this.grabBurst = this.buildVfx("GrabBurst", this.burstVfxSource.asset, this.sceneObject)
    this.interaction.coverObject.enabled = false

    this.recognizer.onRecognized = (_seen, track) => this.onRecognized(track)
    this.artSpatializer.onCoverTexture = (texture) => this.onCoverTexture(texture)
    this.interaction.onGrabbed = () => this.onGrabbed()
    this.interaction.onReleased = (pos, _vel, thrown) => this.onReleased(pos, thrown)
    this.interaction.onCanceled = () => this.backToCover("canceled")
    this.interaction.onReset = () => (this.softReset ? this.backToCover("not a throw") : this.fullReset())

    this.status("Show me an album on your phone")
    print(`${LOG_TAG} Waiting for an album`)

    if (this.previewTestAlbum && global.deviceInfoSystem.isEditor()) {
      const [album, artist] = this.previewTestAlbum.split("|").map((x) => x.trim())
      const seen: Recognition = {album: album || "", artist: artist || "", track: "", confidence: 1}
      const later = this.createEvent("DelayedCallbackEvent")
      later.bind(() => this.recognizer.injectRecognition(seen))
      later.reset(1.0)
    }
  }

  // ---------------------------------------------------------------- flow

  private onRecognized(track: SpotifyTrack): void {
    if (this.state !== FlowState.Waiting && this.state !== FlowState.CoverReady) {
      return
    }
    this.track = track
    print(`${LOG_TAG} Found ${track.name} - ${track.artists}; loading the cover`)
    this.artSpatializer.showCover(track.imageUrl)
  }

  private onCoverTexture(texture: Texture): void {
    if (this.state !== FlowState.Waiting && this.state !== FlowState.CoverReady) {
      return
    }
    this.coverTexture = texture
    if (this.cardArt) {
      const image = this.cardArt.getComponent("Component.Image")
      image.mainMaterial.mainPass.baseTex = texture
    }
    this.interaction.coverObject.enabled = true
    this.setCardVisible(true)
    this.state = FlowState.CoverReady
    this.status("Grab the cover, then throw it at your glasses")
    print(`${LOG_TAG} CoverReady: ${this.track ? this.track.name : "?"}`)
  }

  private onGrabbed(): void {
    if (this.state !== FlowState.CoverReady) {
      return
    }
    this.state = FlowState.Held
    this.recognizer.stop()
    this.pixelateCard()
    this.setCardVisible(false)
    this.setCarrySphereVisible(false)
    this.startHandCloud()
    this.status("Throw it at your glasses")
    print(`${LOG_TAG} Held: pixel cloud in hand`)
  }

  private onReleased(position: vec3, thrown: boolean): void {
    if (this.state !== FlowState.Held) {
      return
    }
    this.stopHandCloud()
    if (!thrown) {
      // Put the card back; the interaction's reset fires onReset, handled as a soft reset.
      this.softReset = true
      this.interaction.reset()
      this.softReset = false
      return
    }
    this.state = FlowState.Playing
    const track = this.track
    print(`${LOG_TAG} Thrown at the glasses: playing ${track ? track.name : "?"}`)
    this.status(track ? `${track.name} - ${track.artists}` : "")
    if (track) {
      this.spotify.playUri(track.uri).catch((e) => print(`${LOG_TAG} play failed: ${e}`))
    }
    this.landGallery()
    this.particles.play() // burst over the landed cover, then the immersion flies it in
  }

  private backToCover(reason: string): void {
    this.stopHandCloud()
    this.setCarrySphereVisible(true)
    if (this.state === FlowState.Held) {
      this.state = FlowState.CoverReady
      this.setCardVisible(true)
      this.status("Grab the cover, then throw it at your glasses")
      print(`${LOG_TAG} Back to CoverReady (${reason})`)
    }
    this.recognizer.start()
  }

  private fullReset(): void {
    this.stopHandCloud()
    this.setCarrySphereVisible(true)
    if (this.immersion.isInside()) {
      this.immersion.exit("reset")
      this.hideGalleryEvent.reset(this.immersion.duration + 0.3)
    } else {
      this.hideGallery()
    }
    if (this.state === FlowState.Playing) {
      this.spotify.pause().catch(() => {})
    }
    this.interaction.coverObject.enabled = false
    this.track = null
    this.coverTexture = null
    this.state = FlowState.Waiting
    this.recognizer.forgetLastMatch()
    this.recognizer.start()
    this.status("Show me an album on your phone")
    print(`${LOG_TAG} Reset: Waiting for an album`)
  }

  // ---------------------------------------------------------------- visuals

  /** The real cover on the pinchable card: an Image quad using a copy of the flat image's material. */
  private buildCardArt(): SceneObject {
    const art = global.scene.createSceneObject("CardCoverArt")
    art.setParent(this.interaction.coverObject)
    const t = art.getTransform()
    t.setLocalPosition(new vec3(0, 0, CARD_ART_OFFSET))
    t.setLocalRotation(quat.quatIdentity())
    t.setLocalScale(new vec3(CARD_ART_SIZE, CARD_ART_SIZE, 1))
    const image = art.createComponent("Component.Image")
    image.mainMaterial = this.flatImage.mainMaterial.clone()
    return art
  }

  private buildVfx(name: string, asset: VFXAsset, parent: SceneObject): VFXComponent {
    const obj = global.scene.createSceneObject(name)
    obj.setParent(parent)
    const vfx = obj.createComponent("Component.VFXComponent")
    vfx.asset = asset.clone() // own copy, so its properties never leak into the other effects
    obj.enabled = false
    return vfx
  }

  /** Shows or hides the card's meshes and art without touching its collider. */
  private setCardVisible(visible: boolean): void {
    setVisualsEnabled(this.interaction.coverObject, visible)
  }

  private setCarrySphereVisible(visible: boolean): void {
    const rmv = this.interaction.carryObject.getComponent("Component.RenderMeshVisual")
    if (rmv) rmv.enabled = visible
  }

  /** The card breaks into particles where it is. */
  private pixelateCard(): void {
    if (!this.grabBurst || !this.coverTexture) return
    const coverT = this.interaction.coverObject.getTransform()
    const t = this.grabBurst.getSceneObject().getTransform()
    t.setWorldPosition(coverT.getWorldPosition())
    t.setWorldRotation(coverT.getWorldRotation())
    t.setWorldScale(vec3.one())
    const props = this.grabBurst.asset.properties as any
    props.coverTex = this.coverTexture
    props.imageWidth = CARD_ART_SIZE
    props.imageHeight = CARD_ART_SIZE
    props.lift = 8
    props.duration = 0.9
    props.reverse = 0
    this.grabBurst.getSceneObject().enabled = true
    this.grabBurst.restart()
    this.hideBurstEvent.reset(1.1)
  }

  private startHandCloud(): void {
    if (!this.handCloud || !this.coverTexture) return
    const obj = this.handCloud.getSceneObject()
    obj.getTransform().setLocalPosition(vec3.zero())
    obj.getTransform().setLocalScale(vec3.one())
    const props = this.handCloud.asset.properties as any
    props.coverTex = this.coverTexture
    props.imageWidth = this.handCloudSize
    props.imageHeight = this.handCloudSize
    props.lift = this.handCloudSize * 0.6
    props.duration = 1.2
    props.reverse = 0
    obj.enabled = true
    this.handCloud.restart()
  }

  private stopHandCloud(): void {
    if (this.handCloud) this.handCloud.getSceneObject().enabled = false
  }

  /** Puts the spatial image, cover-sized, where the throw lands: in front of the eyes, facing them. */
  private landGallery(): void {
    const t = this.immersion.target.getTransform()
    const eye = this.eyePosition()
    const forward = this.flatForward()
    t.setWorldPosition(eye.add(forward.uniformScale(this.landingDistance)))
    t.setWorldRotation(quat.lookAt(forward.uniformScale(-1), vec3.up())) // +Z toward the wearer
    t.setWorldScale(this.galleryScale.uniformScale(this.landingWidth / this.flatWidth))
  }

  private hideGallery(): void {
    if (this.state === FlowState.Playing && this.immersion.isInside()) return
    this.immersion.target.getTransform().setWorldScale(vec3.one().uniformScale(HIDDEN_SCALE))
  }

  private onUpdate(): void {
    // Keep the hand cloud facing the wearer.
    if (this.state === FlowState.Held && this.handCloud && this.camera) {
      const t = this.handCloud.getSceneObject().getTransform()
      const toEye = this.eyePosition().sub(t.getWorldPosition())
      if (toEye.length > 0.001) t.setWorldRotation(quat.lookAt(toEye.normalize(), vec3.up()))
    }
  }

  private eyePosition(): vec3 {
    return this.camera ? this.camera.getSceneObject().getTransform().getWorldPosition() : vec3.zero()
  }

  private flatForward(): vec3 {
    if (!this.camera) return new vec3(0, 0, -1)
    const back = this.camera.getSceneObject().getTransform().back // a camera looks down its local -Z
    const flat = new vec3(back.x, 0, back.z)
    return flat.length > 0.001 ? flat.normalize() : new vec3(0, 0, -1)
  }

  private status(message: string): void {
    if (this.statusText) this.statusText.text = message
  }
}

function setVisualsEnabled(obj: SceneObject, enabled: boolean): void {
  const rmvs = obj.getComponents("Component.RenderMeshVisual")
  for (let i = 0; i < rmvs.length; i++) rmvs[i].enabled = enabled
  const images = obj.getComponents("Component.Image")
  for (let i = 0; i < images.length; i++) images[i].enabled = enabled
  for (let i = 0; i < obj.getChildrenCount(); i++) setVisualsEnabled(obj.getChild(i), enabled)
}

function findWorldCamera(): Camera | null {
  const visit = (obj: SceneObject): Camera | null => {
    const cam = obj.getComponent("Component.Camera")
    if (cam && obj.getComponent("Component.DeviceTracking")) return cam
    for (let i = 0; i < obj.getChildrenCount(); i++) {
      const found = visit(obj.getChild(i))
      if (found) return found
    }
    return null
  }
  for (let i = 0; i < global.scene.getRootObjectsCount(); i++) {
    const found = visit(global.scene.getRootObject(i))
    if (found) return found
  }
  return null
}
