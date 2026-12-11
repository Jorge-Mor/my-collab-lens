/**
 * FlowStatus: a small panel near the top of the view that says which step of the phone-album
 * flow the Lens is on and what it is waiting for, so a test (or the demo) needs no log.
 *
 *   2/5  MATCH                         <- step, coloured: blue working, green done, amber/red trouble
 *   Seeing DAMN. - Kendrick Lamar (1/2)  <- what is happening / what to do
 *   Audio on | Spotify paused: DNA.      <- plumbing (Show Details)
 *
 * Steps 1-3 (Scan, Match, Spotify) come from AlbumRecognizer and CameraCoverSource through
 * reportFlow(); steps 4-5 (Card, Room) from InsideTheTrackInteraction's stage, read every frame.
 * Everything it needs is found in the scene when the inputs are empty.
 */
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"
import {cardShown, FlowNews, FlowStep, FlowTone, latestFlow} from "./FlowReport"
import {SpotifyAudioStream} from "./SpotifyAudioStream"
import {NowPlaying, SpotifyClient, SpotifyFailure} from "./SpotifyClient"
import {isTogetherGuest} from "../../Together/Scripts/TogetherRole"

const STEP_NAMES = ["SCAN", "MATCH", "SPOTIFY", "CARD", "ROOM"]

const TONE_COLORS: Record<FlowTone, vec4> = {
  info: new vec4(0.55, 0.8, 1, 1),
  good: new vec4(0.45, 1, 0.55, 1),
  warn: new vec4(1, 0.8, 0.3, 1),
  error: new vec4(1, 0.42, 0.36, 1),
}
const WHITE = new vec4(1, 1, 1, 1)
const GREY = new vec4(0.62, 0.62, 0.62, 1)

type View = {step: FlowStep; words: string; tone: FlowTone}

const CARD_READY: View = {step: FlowStep.Card, words: "Card ready: pinch it and pull it out", tone: "good"}

/** What each of Jorge's stages means for the wearer. */
const ROOM_VIEWS: Record<string, View> = {
  Carrying: {step: FlowStep.Card, words: "Open your fingers to open the room", tone: "info"},
  Returning: {step: FlowStep.Card, words: "The card went back: pinch it again", tone: "warn"},
  Opening: {step: FlowStep.Room, words: "Opening the room...", tone: "info"},
  Inside: {step: FlowStep.Room, words: "Inside the track: pinch the cover to leave", tone: "good"},
  Closing: {step: FlowStep.Room, words: "Closing the room...", tone: "info"},
  TakingIn: {step: FlowStep.Card, words: "Bring it all the way to your eyes", tone: "info"},
  IntoGlasses: {step: FlowStep.Room, words: "In the glasses: starting the song", tone: "good"},
  LettingOut: {step: FlowStep.Room, words: "Push it out, then open your hand", tone: "info"},
}

const HOLD_TROUBLE_S = 3 // a warning or error stays up at least this long
const SPOTIFY_NEWS_S = 4 // a new album loading shows over the card this long
const MAX_CHARS = 52

@component
export class FlowStatus extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("Jorge's Inside the Track, for the Card and Room steps. Not set: the one in the scene.")
  insideTheTrack: InsideTheTrackInteraction

  @input
  @allowUndefined
  @hint("For the Audio on/off detail. Not set: the one in the scene.")
  audioStream: SpotifyAudioStream

  @input
  @allowUndefined
  @hint("Bridge client, to show whether Spotify is playing. Not set: the one in the scene.")
  bridge: SpotifyClient

  @input
  @hint("Show the small line with the audio stream and what Spotify is doing.")
  showDetails: boolean = true

  @input
  @hint("Keep the panel up inside the room. Off: it hides while the room is open.")
  showInRoom: boolean = true

  @input
  @hint(
    "Step back once the cover is up: the label over the cover then says what to do, and this panel shows only trouble. Off: it always shows.",
  )
  quietOnceCovered: boolean = true

  @input
  @hint("Distance in front of the eyes, in cm.")
  distance: number = 55

  @input
  @hint("Height above the eyes, in cm (the phone and card sit below).")
  height: number = 9

  @input
  @hint("Seconds between Spotify checks for the detail line.")
  spotifyPollSeconds: number = 3

  private camT: Transform | null = null
  private header: Text
  private main: Text
  private details: Text
  private placed = false
  private held: FlowNews | null = null
  private heldUntil = 0
  private scannerNote = ""
  private spotifyWords = "Spotify ..."
  private pollIn = 0
  private polling = false

  onAwake(): void {
    this.header = this.text("FlowHeader", 18, 2.6)
    this.main = this.text("FlowMain", 26, 0)
    this.details = this.text("FlowDetails", 15, -2.6)
    this.createEvent("OnStartEvent").bind(() => {
      // The camera and the other scripts are ready from OnStartEvent on.
      this.camT = WorldCameraFinderProvider.getInstance().getTransform()
      if (!this.insideTheTrack) this.insideTheTrack = findInScene(InsideTheTrackInteraction.getTypeName())
      if (!this.audioStream) this.audioStream = findInScene(SpotifyAudioStream.getTypeName())
      if (!this.bridge) this.bridge = findInScene(SpotifyClient.getTypeName())
    })
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onUpdate(): void {
    if (!this.camT) return
    const dt = Math.min(getDeltaTime(), 0.05)
    const stage = this.insideTheTrack ? this.insideTheTrack.stageName : "Ready"
    const view = this.currentView(stage)
    // With the cover up, the cover's label speaks; two lines of instructions over it were noise.
    const covered = cardShown() || stage !== "Ready"
    const trouble = view.tone === "warn" || view.tone === "error"
    const quiet = this.quietOnceCovered && covered && !trouble
    const visible = (this.showInRoom || stage === "Ready") && !quiet
    this.getSceneObject().getChild(0).enabled = visible
    if (!visible) return
    this.follow(dt)
    this.show(view)
    this.pollSpotify(dt)
  }

  private currentView(stage: string): View {
    if (stage !== "Ready") return ROOM_VIEWS[stage] || {step: FlowStep.Room, words: stage, tone: "info"}
    const news = latestFlow()
    const now = getTime()
    if (cardShown()) {
      // A new album loading is news; the scanner's own chatter goes to the small line.
      if (news && news.step === FlowStep.Spotify && now - news.at < SPOTIFY_NEWS_S) return news
      if (news && news.step < FlowStep.Spotify) this.scannerNote = news.words
      return CARD_READY
    }
    if (!news) return {step: FlowStep.Scan, words: "Starting...", tone: "info"}
    if (news.tone === "warn" || news.tone === "error") {
      if (news !== this.held) {
        this.held = news
        this.heldUntil = now + HOLD_TROUBLE_S
      }
    } else if (this.held && now < this.heldUntil && news.step <= this.held.step) {
      return this.held // let the trouble be read before routine news replaces it
    }
    return news
  }

  private show(view: View): void {
    const color = TONE_COLORS[view.tone]
    setText(this.header, `${view.step + 1}/5   ${STEP_NAMES[view.step]}`, color)
    setText(this.main, clip(view.words), view.tone === "warn" || view.tone === "error" ? color : WHITE)
    if (!this.showDetails) {
      setText(this.details, "", GREY)
      return
    }
    const audio = !this.audioStream ? "Audio ?" : this.audioStream.connected ? "Audio on" : "Audio off"
    let line = `${audio}  |  ${this.spotifyWords}`
    if (cardShown() && view.step === FlowStep.Card && this.scannerNote) line += `\nScanner: ${clip(this.scannerNote)}`
    setText(this.details, line, GREY)
  }

  /** Stays ahead of the eyes, a little above, catching up smoothly when the head turns. */
  private follow(dt: number): void {
    const cam = this.camT
    const t = this.getSceneObject().getChild(0).getTransform()
    const target = cam
      .getWorldPosition()
      .add(cam.back.uniformScale(this.distance)) // a camera looks down its local -Z
      .add(cam.up.uniformScale(this.height))
    const rot = cam.getWorldRotation()
    if (!this.placed) {
      t.setWorldPosition(target)
      t.setWorldRotation(rot)
      this.placed = true
      return
    }
    const k = 1 - Math.exp(-dt * 5)
    t.setWorldPosition(vec3.lerp(t.getWorldPosition(), target, k))
    t.setWorldRotation(quat.slerp(t.getWorldRotation(), rot, k))
  }

  private pollSpotify(dt: number): void {
    if (!this.showDetails || !this.bridge || this.polling) return
    if (isTogetherGuest()) {
      this.spotifyWords = "Spotify: the host's" // a Together guest never asks the bridge
      return
    }
    this.pollIn -= dt
    if (this.pollIn > 0) return
    this.pollIn = this.spotifyPollSeconds
    this.polling = true
    this.bridge
      .nowPlaying()
      .then((res) => {
        if (!res.ok) {
          this.spotifyWords = `Spotify: ${clip((res as SpotifyFailure).message, 30)}`
          return
        }
        const r = res as NowPlaying
        this.spotifyWords = !r.track
          ? "Spotify: nothing loaded"
          : `Spotify ${r.playing ? "PLAYING" : "paused"}: ${clip(r.track.name, 28)}`
      })
      .catch(() => (this.spotifyWords = "Spotify: no answer"))
      .then(() => (this.polling = false))
  }

  /** A centred Text under the panel's one child, which is what moves. */
  private text(name: string, size: number, y: number): Text {
    const me = this.getSceneObject()
    let panel = me.getChildrenCount() > 0 ? me.getChild(0) : null
    if (!panel) {
      panel = global.scene.createSceneObject("FlowPanel")
      panel.setParent(me)
      panel.layer = me.layer
    }
    const obj = global.scene.createSceneObject(name)
    obj.setParent(panel)
    obj.layer = me.layer
    obj.getTransform().setLocalPosition(new vec3(0, y, 0))
    const text = obj.createComponent("Component.Text")
    text.size = size
    text.horizontalAlignment = HorizontalAlignment.Center
    text.verticalAlignment = VerticalAlignment.Center
    text.depthTest = false // readable over the room's walls
    text.setRenderOrder(1000)
    return text
  }
}

function setText(text: Text, words: string, color: vec4): void {
  if (text.text !== words) text.text = words
  text.textFill.color = color
}

function clip(words: string, max: number = MAX_CHARS): string {
  return words.length > max ? words.slice(0, max - 3) + "..." : words
}

function findInScene<T>(typeName: string): T | null {
  const count = global.scene.getRootObjectsCount()
  for (let i = 0; i < count; i++) {
    const found = searchFor(global.scene.getRootObject(i), typeName)
    if (found) return found as unknown as T
  }
  return null
}

function searchFor(obj: SceneObject, typeName: string): Component | null {
  const c = obj.getComponent(typeName as keyof ComponentNameMap) as Component
  if (c) return c
  for (let i = 0; i < obj.getChildrenCount(); i++) {
    const found = searchFor(obj.getChild(i), typeName)
    if (found) return found
  }
  return null
}
