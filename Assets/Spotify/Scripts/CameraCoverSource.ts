/**
 * CameraCoverSource — the real phone as the cover to take in, for Jorge's Inside the Track.
 *
 * It is a StandInCover, so it goes in InsideTheTrackInteraction's "Stand In Cover" input and
 * nothing in Jorge's scripts changes. On Specs the glasses' camera names the album on the phone
 * screen (AlbumRecognizer, Gemini through the Remote Service Gateway) and Spotify finds it
 * (the bridge). Once it is found, a fist at the phone takes that cover in: the spot is straight
 * ahead at the phone's distance, the pieces show the real album art, and Jorge's flow plays the
 * song when they land in the glasses.
 *
 * Once the album's cover has come from Spotify, the glasses also track that picture on the phone
 * itself (PhoneCover). While it is in view, Jorge's card rides on the phone, at the size of the
 * phone's picture, so the cover is pinched and pulled off the phone. Out of view, the card waits
 * before the wearer as before.
 *
 * With loadIntoSpotify on, a recognized album is also loaded, paused, into the bridge account's
 * Spotify: the card then shows the phone's album, and opening the room plays it instead of what
 * was already playing. (Spotify can't load a track without playing it, so it starts and is
 * paused right away: there may be a split second of sound.)
 *
 * In the Lens Studio editor it behaves exactly like the StandInCover it extends (the cover across
 * the room and its song), so Preview and the LEAF scenarios work as before.
 *
 * Wire `material` and `cover` in the Inspector: StandInCover loads them by relative path when
 * they are empty, and that path does not resolve from this folder.
 */
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {StandInCover} from "../../InsideTheTrack/Scripts/StandInCover"
import {CardSpot, CoverSpot, Named} from "../../InsideTheTrack/Scripts/SongSource"
import {PhoneCover} from "../../InsideTheTrack/Scripts/PhoneCover"
import {AlbumRecognizer, Recognition} from "./AlbumRecognizer"
import {SpotifyTrack} from "./SpotifyClient"
import {SpotifyController} from "./SpotifyController"
import {FlowStep, reportFlow} from "./FlowReport"
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"

const LOG_TAG = "[CameraCover]"

@component
export class CameraCoverSource extends StandInCover {
  @input
  @hint("Names the album on the phone screen and finds it on Spotify")
  recognizer: AlbumRecognizer

  @input
  @hint("How far in front of the eyes the phone is held, in cm")
  phoneDistance: number = 40

  @input
  @hint("How far below eye height the phone is held, in cm")
  phoneBelow: number = 8

  @input
  @hint("Width of the phone's cover, in cm")
  phoneSize: number = 10

  @input
  @hint("In the Lens Studio editor, act as the plain stand-in cover across the room")
  standInInEditor: boolean = true

  @input
  @allowUndefined
  @hint("Plays through the bridge; used to load the recognized album, paused")
  spotify: SpotifyController

  @input
  @hint("Load the recognized album into Spotify, paused, so the card shows it and opening plays it")
  loadIntoSpotify: boolean = true

  @input
  @allowUndefined
  @hint("Jorge's Inside the Track; its card is hidden until the phone's album is recognized")
  insideTheTrack: InsideTheTrackInteraction

  @input
  @hint("Start with nothing in view: the card appears once the phone's album is recognized")
  hideUntilFound: boolean = true

  @input
  @hint("Seconds after Spotify has the album before the card appears, so it already shows the new cover")
  revealDelay: number = 1.5

  @input
  @hint("Height of the album's picture on the phone's screen, in cm. The phone's distance is measured from it: too big a guess puts the card behind the phone")
  coverOnPhone: number = 6.5

  private useCamera = false
  private track: SpotifyTrack | null = null
  private seen: Recognition | null = null
  private picture: Texture | null = null
  private internetModule: InternetModule = require("LensStudio:InternetModule")
  private remoteMediaModule: RemoteMediaModule = require("LensStudio:RemoteMediaModule")
  private deck: SceneObject | null = null
  private loadedUri = "" // the song on the card (or on its way): seeing it again changes nothing
  private roomWasOpen = false // the room has opened since the scanner was paused
  private loading = false // an album is on its way to Spotify and the card
  private resting = false // the card is up: answers still in flight from the scanner are ignored
  private phone: PhoneCover | null = null // tracks the album's picture on the phone

  activate(): void {
    this.useCamera = !(this.standInInEditor && global.deviceInfoSystem.isEditor())
    if (!this.useCamera || !this.recognizer) {
      if (!this.recognizer) print(`${LOG_TAG} No recognizer wired; using the stand-in cover`)
      this.useCamera = false
      super.activate()
      return
    }
    this.recognizer.autoPlay = false
    this.recognizer.onRecognized = (seen, track) => this.onFound(seen, track)
    if (this.hideUntilFound && this.insideTheTrack) {
      // Jorge's card (and the controls under it) lives on "CoverDeck"; his script never toggles it.
      this.deck = findChild(this.insideTheTrack.getSceneObject(), "CoverDeck")
      if (this.deck) this.deck.enabled = false
      else print(`${LOG_TAG} No CoverDeck found; the card shows from the start`)
    }
    this.phone = new PhoneCover(WorldCameraFinderProvider.getInstance().getComponent().getSceneObject())
    this.phone.onSeen = (seen) => {
      if (seen && this.resting) reportFlow(FlowStep.Card, "Pinch the cover on your phone and pull it off", "good")
    }
    this.startSilent()
    this.createEvent("UpdateEvent").bind(() => this.watchRoom())
    print(`${LOG_TAG} Show an album on a phone to the glasses`)
  }

  /**
   * Every session starts silent: only opening the room plays music. Closing the Lens can't pause
   * Spotify (it is gone before a request gets out), so a song left playing is paused here. The
   * bridge may move playback to the laptop, playing, when the glasses connect: pause once more after.
   */
  private startSilent(): void {
    if (!this.spotify || !this.spotify.isLoggedIn()) return
    this.spotify.pause().catch(() => {})
    const later = this.createEvent("DelayedCallbackEvent")
    later.bind(() => {
      if (!this.roomOpen()) this.spotify.pause().catch(() => {})
    })
    later.reset(4)
  }

  /** The scanner rests while the card is up; once the room has opened and closed, it looks again. */
  private watchRoom(): void {
    if (!this.insideTheTrack) return
    const stage = this.insideTheTrack.stageName
    if (stage === "Opening" || stage === "Inside" || stage === "IntoGlasses") {
      this.roomWasOpen = true
    } else if (stage === "Ready" && this.roomWasOpen) {
      this.roomWasOpen = false
      this.resting = false
      print(`${LOG_TAG} Room closed: looking for albums again`)
      this.recognizer.start()
    }
  }

  spotAt(camera: Transform): CoverSpot | null {
    if (!this.useCamera) return super.spotAt(camera)
    if (!this.track || !this.picture) return null
    const position = camera
      .getWorldPosition()
      .add(camera.back.uniformScale(this.phoneDistance)) // a camera looks down its local -Z
      .add(new vec3(0, -this.phoneBelow, 0))
    return {position, right: camera.right, up: camera.up, size: this.phoneSize, picture: this.picture}
  }

  identify(): Promise<Named> {
    if (!this.useCamera) return super.identify()
    const track = this.track
    if (!track) return Promise.resolve({ok: false, message: "Show me an album on your phone first"})
    const artist = track.artists.split(",")[0].trim()
    return Promise.resolve({
      ok: true,
      name: {
        query: `track:${track.name} artist:${artist}`,
        label: `${track.name} - ${track.artists}`,
        album: track.album,
        picture: this.picture,
      },
    })
  }

  setTaken(taken: boolean): void {
    if (!this.useCamera) super.setTaken(taken)
  }

  cardAt(): CardSpot | null {
    return this.useCamera && this.phone ? this.phone.spot() : super.cardAt()
  }

  /**
   * Starts the track and pauses it at once, so Spotify (and the card) show it without it playing,
   * then calls done(true); done(false) if Spotify didn't take it. Requests can take seconds on a
   * slow network, so the pause is skipped if the wearer has opened the room meanwhile: the music
   * is theirs then.
   */
  private loadPaused(track: SpotifyTrack, done: (ok: boolean) => void): void {
    if (!this.loadIntoSpotify || !this.spotify || !this.spotify.isLoggedIn()) {
      done(true)
      return
    }
    this.spotify
      .playUri(track.uri)
      .then((ok) => {
        if (!ok) {
          done(false)
          return
        }
        const later = this.createEvent("DelayedCallbackEvent")
        later.bind(() => {
          if (this.roomOpen()) {
            print(`${LOG_TAG} Room opened while loading ${track.name}; not pausing it`)
            done(true)
            return
          }
          this.spotify
            .pause()
            .then(() => this.spotify.refreshNowPlaying())
            .catch((e) => print(`${LOG_TAG} pause failed: ${e}`))
            .then(() => done(true))
        })
        later.reset(0.4)
      })
      .catch((e) => {
        print(`${LOG_TAG} Couldn't load it into Spotify: ${e}`)
        done(false)
      })
  }

  /** True once the wearer has taken the card (or the cover) past Ready. */
  private roomOpen(): boolean {
    return !!this.insideTheTrack && this.insideTheTrack.stageName !== "Ready"
  }

  /** Forgets a sighting that didn't get loaded, so the next scan of it tries again. */
  private retryLater(): void {
    this.loading = false
    this.loadedUri = ""
    this.recognizer.forgetLastMatch()
  }

  /** Shows Jorge's card, a moment after Spotify has the album, so the card shows its cover. */
  private reveal(delay: number): void {
    if (!this.deck || this.deck.enabled) return
    const later = this.createEvent("DelayedCallbackEvent")
    later.bind(() => {
      if (this.deck) this.deck.enabled = true
      print(`${LOG_TAG} Card shown: pinch it`)
      reportFlow(FlowStep.Card, "Card ready: pinch it and pull it out", "good")
    })
    later.reset(delay)
  }

  private onFound(seen: Recognition, track: SpotifyTrack): void {
    const stage = this.insideTheTrack ? this.insideTheTrack.stageName : "Ready"
    if (stage !== "Ready") {
      print(`${LOG_TAG} Saw ${track.name}, but the cover is busy (${stage}); ignoring it`)
      return
    }
    // The scanner keeps looking and may name the same cover again, by album or by song: loading
    // it again would restart it, with a burst of sound before the pause.
    if (track.uri === this.loadedUri) return
    // The first album confirmed wins: a search that comes back while it loads, or after the card
    // is up, would otherwise swap the card.
    if (this.loading || this.resting) {
      print(`${LOG_TAG} Saw ${track.name}, but ${this.loading ? "an album is loading" : "the card is up"}; ignoring it`)
      return
    }
    this.loading = true
    this.loadedUri = track.uri
    this.seen = seen
    reportFlow(FlowStep.Spotify, `Found ${track.name}: getting the cover...`)
    const resource = this.internetModule.makeResourceFromUrl(track.imageUrl)
    this.remoteMediaModule.loadResourceAsImageTexture(
      resource,
      (texture) => {
        this.track = track
        this.picture = texture
        if (this.phone) this.phone.look(texture, this.coverOnPhone)
        print(`${LOG_TAG} Ready to take in: ${track.name} - ${track.artists} (seen as ${seen.album || seen.track})`)
        if (this.loadIntoSpotify) reportFlow(FlowStep.Spotify, `Loading ${track.name} into Spotify...`)
        // The card waits for Spotify: opening it before the album is there would play the old one.
        this.loadPaused(track, (ok) => {
          if (!ok) {
            print(`${LOG_TAG} Couldn't load ${track.name} into Spotify; trying again when it is seen`)
            reportFlow(FlowStep.Spotify, "Couldn't load it into Spotify: show it again", "error")
            this.retryLater()
            return
          }
          // A single sure answer confirms on its own, so a stray one could swap the card: the
          // scanner rests until the room has been opened and closed.
          this.recognizer.stop()
          this.loading = false
          this.resting = true
          if (this.loadIntoSpotify) {
            print(`${LOG_TAG} Loaded into Spotify, paused: ${track.name}`)
            reportFlow(FlowStep.Spotify, `Loaded ${track.name}: card coming up`, "good")
          }
          this.reveal(this.loadIntoSpotify ? this.revealDelay : 0)
        })
      },
      (err) => {
        print(`${LOG_TAG} Cover download failed: ${err}`)
        reportFlow(FlowStep.Spotify, "Couldn't download the cover: show it again", "error")
        this.retryLater()
      },
    )
  }
}

function findChild(root: SceneObject, name: string): SceneObject | null {
  for (let i = 0; i < root.getChildrenCount(); i++) {
    const child = root.getChild(i)
    if (child.name === name) return child
    const deeper = findChild(child, name)
    if (deeper) return deeper
  }
  return null
}
