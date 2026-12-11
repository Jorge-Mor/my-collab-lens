/**
 * Music Drop, the Lens: put this one component on a SceneObject in a scene that has the
 * Interaction Kit (as Base Template's does). It builds everything else from code.
 *
 *   SongScene + PixelOrb   album-art pixels around the wearer; the same pixels as the orb
 *   HandInput              pinches from the tracked hands (and the mouse in the Preview)
 *   PhoneAnchor            the wearer's own iPhone, at the palm of the hand holding it
 *   GazeTargeter           the receiver's iPhone (marker on its screen), locked by head gaze
 *   BridgeClient           the Mac bridge: Spotify on the sender's phone, real AirDrop
 *   OrbGestureController   the state machine that ties them together
 *   DebugOverlay           toasts and the debug panel
 *
 * Leave Base Url empty to simulate the bridge (the Lens Studio Preview works on its own).
 */
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {BridgeClient, NowPlaying} from "./BridgeClient"
import {Config, Receiver, TAG} from "./Config"
import {DebugOverlay} from "./DebugOverlay"
import {forwardOf, HeadGazeProvider} from "./GazeProvider"
import {GazeTargeter} from "./GazeTargeter"
import {HandInput} from "./HandInput"
import {OrbGestureController} from "./OrbGestureController"
import {PhoneAnchor} from "./PhoneAnchor"
import {PixelOrb} from "./PixelOrb"
import {SongScene} from "./SongScene"
import {Billboard, paletteTexture, tryTexture} from "./Visuals"

@component
export class MusicDrop extends BaseScriptComponent {
  @input
  @hint("HTTPS address of the Music Drop bridge (its tunnel), no trailing slash. Empty = simulate the bridge.")
  baseUrl: string = ""

  @input
  @hint("The Bridge Key the bridge prints when it starts")
  bridgeKey: string = ""

  @input
  @hint("Shown on the lock ring and in 'AirDropped to <name>'")
  receiverName: string = "Receiver's iPhone"

  @input
  @hint("The receiver exactly as the Mac's AirDrop window shows it (the bridge clicks this). Empty = Receiver Name.")
  airdropName: string = ""

  @input
  @hint("Show the debug panel (state, collapse, phone, target, last command, round trip)")
  showDebug: boolean = true

  @input
  @allowUndefined
  @hint("Optional: the receiver's marker image. Empty = MusicDrop/Textures/ReceiverMarker.png")
  receiverMarker: Texture

  private controller: OrbGestureController | null = null
  private bridge: BridgeClient | null = null
  private scene: SongScene | null = null
  private overlay: DebugOverlay | null = null
  private input: HandInput | null = null
  private phone: PhoneAnchor | null = null
  private editor = false
  private orb: PixelOrb | null = null
  private targeter: GazeTargeter | null = null
  private gaze: HeadGazeProvider | null = null
  private camT: Transform | null = null
  private readonly internet: InternetModule = require("LensStudio:InternetModule")
  private readonly remoteMedia: RemoteMediaModule = require("LensStudio:RemoteMediaModule")
  private readonly arts = new Map<string, Texture>()
  private localArts: Texture[] = []
  private palette: Texture | null = null
  private artWanted = ""

  onAwake(): void {
    // The Interaction Kit finishes setting up in its own awake: build once everything has started.
    this.createEvent("OnStartEvent").bind(() => this.build())
    this.createEvent("UpdateEvent").bind(() => this.tick())
  }

  private build(): void {
    const camComp = WorldCameraFinderProvider.getInstance().getComponent()
    const camObj = camComp.getSceneObject()
    const camT = camObj.getTransform()
    this.camT = camT

    const receivers: Receiver[] = Config.RECEIVERS.map((r, i) =>
      i === 0
        ? {markerId: r.markerId, displayName: this.receiverName || r.displayName, airdropName: this.airdropName || r.airdropName}
        : r,
    )
    const marker = this.receiverMarker || tryTexture(() => requireAsset("../Textures/ReceiverMarker.png"))
    this.palette = paletteTexture()
    this.localArts = [
      tryTexture(() => requireAsset("../../FlowerBoySpatialReveal/Textures/cover.jpg")),
      tryTexture(() => requireAsset("../../Spotify/Textures/AlbumCover.jpg")),
    ].filter((t): t is Texture => t !== null)

    this.input = new HandInput()
    this.scene = new SongScene(this.palette)
    this.scene.recenter(camT.getWorldPosition(), forwardOf(camT))
    this.orb = new PixelOrb(this.scene)

    const editor = global.deviceInfoSystem.isEditor()
    // Preview stand-ins: the wearer's phone (low left) and the receiver's phone (a step away, right).
    let myPhone: SceneObject | null = null
    let theirPhone: SceneObject | null = null
    if (editor) {
      // iPhone pictures (lit frame, dim screen: SPECS draws black as nothing). 71.6 x 147.6 mm.
      const myPic = tryTexture(() => requireAsset("../Textures/PreviewMyPhone.png"))
      const mine = new Billboard("PreviewMyPhone", myPic, false)
      mine.show(vec3.zero(), 14.8, myPic ? new vec4(1, 1, 1, 1) : new vec4(0.5, 0.52, 0.58, 1), camT, 0.485)
      myPhone = mine.object
      const theirPic = tryTexture(() => requireAsset("../Textures/PreviewReceiverPhone.png")) || marker
      const theirs = new Billboard("PreviewReceiverPhone", theirPic, false)
      theirs.show(vec3.zero(), 14.8, new vec4(1, 1, 1, 1), camT, 0.485)
      theirPhone = theirs.object
    }
    this.phone = new PhoneAnchor(this.input, camT, new Billboard("MusicDropPhoneGlow", tryTexture(() => requireAsset("../../FlowerBoyWorld/Textures/OrbHalo.png")), true), myPhone)
    this.targeter = new GazeTargeter(camObj, receivers.map((r, i) => ({receiver: r, marker: i === 0 ? marker : null})), theirPhone)
    this.gaze = new HeadGazeProvider(camT, this.input)
    this.bridge = new BridgeClient(this, this.baseUrl, this.bridgeKey)
    this.bridge.onNowPlaying = (np) => this.showSong(np)
    this.overlay = new DebugOverlay(this.showDebug)
    this.controller = new OrbGestureController({
      input: this.input,
      scene: this.scene,
      orb: this.orb,
      phone: this.phone,
      targeter: this.targeter,
      gaze: this.gaze,
      bridge: this.bridge,
      overlay: this.overlay,
      camera: camT,
    })
    this.editor = editor
    this.overlay.toast(editor ? "Click and hold to collapse the scene" : "Pinch and draw in to stop the music", new vec4(1, 1, 1, 1), 5)
    print(`${TAG} ready (${editor ? "Preview" : "SPECS"}), receiver "${receivers[0].displayName}" / AirDrop name "${receivers[0].airdropName || receivers[0].displayName}"`)
  }

  private showSong(np: NowPlaying): void {
    const scene = this.scene
    if (!scene) return
    if (np.localArt !== undefined && this.localArts.length > 0) {
      scene.art = this.localArts[np.localArt % this.localArts.length]
      return
    }
    const url = np.artworkUrl
    if (!url) {
      if (this.palette) scene.art = this.palette
      return
    }
    this.artWanted = url
    const known = this.arts.get(url)
    if (known) {
      scene.art = known
      return
    }
    this.remoteMedia.loadResourceAsImageTexture(
      this.internet.makeResourceFromUrl(url),
      (tex) => {
        this.arts.set(url, tex)
        if (this.artWanted === url && this.scene) this.scene.art = tex
      },
      (err) => print(`${TAG} album art failed to load (keeping the palette): ${err}`),
    )
  }

  private tick(): void {
    if (!this.controller || !this.camT) return
    const dt = Math.min(0.1, getDeltaTime())
    const camT = this.camT
    this.input.update(dt)
    this.bridge.update(dt)
    const np = this.bridge.now
    if (np) {
      this.scene.progress = np.durationMs > 0 ? Math.min(1, np.progressMs / np.durationMs) : 0
      this.scene.playing = np.isPlaying
    }
    this.controller.update(dt)
    this.phone.update(dt)
    if (this.editor) this.targeter.placeStandIns(camT.getWorldPosition(), this.scene.heading)
    const ray = this.gaze.ray()
    this.targeter.update(dt, ray, camT, Math.sin(Date.now() / 120) * 0.5 + 0.5)
    this.orb.update(dt)
    this.scene.update(dt, camT)

    const spot = this.phone.spot
    const lock = this.targeter.lock
    const b = this.bridge
    const relay = b.simulated ? "SIMULATED bridge" : b.online ? `round trip ${b.rttMs} ms` : `OFFLINE: ${b.lastError}`
    this.overlay.update(dt, camT, [
      `${this.controller.state}  collapse ${this.scene.collapse.toFixed(2)}  hand ${this.controller.holderName}`,
      `phone ${spot ? `${spot.hand} hand` : "none"}   target ${lock ? `${lock.receiver.displayName} (locked)` : `${this.targeter.visibleCount} in view`}`,
      `cmd ${b.lastCmd || "-"}  ->  ${b.lastResult || "-"}`,
      `relay ${relay}`,
      np ? `song ${np.title} - ${np.artist}  (${np.isPlaying ? "playing" : "paused"})` : "song -",
    ])
  }
}
