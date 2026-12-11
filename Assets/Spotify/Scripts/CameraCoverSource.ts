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
 * Jorge's card rides on the phone, so the cover is pinched and pulled off the phone. Where the
 * phone is comes from two places. An on-device model finds the phone itself in the camera's
 * picture from the first frames, whatever is on its screen (PhoneFinder). And once the album's
 * cover has come from Spotify, the glasses track that picture on the phone (PhoneCover), which
 * is surer and gives the cover's own place and size. With no phone in view, the card waits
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
import {PhoneCover, PhoneTracking} from "../../InsideTheTrack/Scripts/PhoneCover"
import {PhoneFinder} from "../../InsideTheTrack/Scripts/PhoneFinder"
import {AlbumRecognizer, Recognition} from "./AlbumRecognizer"
import {SpotifyTrack} from "./SpotifyClient"
import {SpotifyController} from "./SpotifyController"
import {SpotifyAudioStream} from "./SpotifyAudioStream"
import {FlowStep, reportCardHidden, reportFlow} from "./FlowReport"
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"

const LOG_TAG = "[CameraCover]"
// The tracker of the cover on the phone is started from a frame's update, and tried
// again this often, this many times, should the glasses refuse it.
const MARKER_RETRY_S = 0.5
const MARKER_TRIES = 6
// A song being loaded is kept out of the glasses this long at most (a load takes up to two
// requests of ten seconds), and this long after its pause was answered.
const LOAD_HUSH_S = 20
const HUSH_TAIL_S = 1.5
// The albums Next and Previous step through: the ones with a world of their own. With no
// song named, the recognizer asks Spotify for that world's song.
const ALBUMS: Recognition[] = [
  {artist: "Tyler, The Creator", album: "Flower Boy", track: "See You Again", confidence: 1},
  {artist: "The Beatles", album: "Abbey Road", track: "", confidence: 1},
  {artist: "Glass Animals", album: "Dreamland", track: "", confidence: 1},
]
// A picked album that has not come up after this long (Spotify did not answer) gives the card
// back to the camera.
const PICK_WAIT_S = 25
// A press on Next or Previous whose pinch also took the cover for a moment counts once the
// cover is back, if that is within this long.
const SKIP_WAIT_S = 2.5
// With Start With set, Spotify is asked for that album this often until it answers.
const START_RETRY_S = 3
// A cover handed to the card stands this long against Spotify's older answers.
const CARD_HOLD_S = 8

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
  @hint("Seconds after Spotify has the album before the card appears. The card is handed the album's cover as soon as it is found, so it has been downloading meanwhile")
  revealDelay: number = 0.3

  @input
  @hint("Height of the album's picture on the phone's screen, in cm. The phone's distance is measured from it: too big a guess puts the card behind the phone")
  coverOnPhone: number = 6.5

  @input
  @hint("Seconds between scans for another album once a card is up. Each scan costs the glasses a hitch and one call to the model. Before a card is up the recognizer's own, shorter gap is used")
  rescanSeconds: number = 4

  // How the cover keeps to the phone (PhoneCover, PoseFollower). Docs/Phone-Album-Flow.md says how to tune these.
  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Predictive: filtered, and led ahead", "predictive"), new ComboBoxItem("Adaptive: filtered, not led", "adaptive"), new ComboBoxItem("Raw: each pose as the tracker gives it", "raw"), new ComboBoxItem("Existing: the follow before this", "existing")]))
  @hint("How the cover keeps to the phone. The other three are for comparing on the glasses")
  mode: string = "predictive"

  @input
  @hint("Hz. The filter's cutoff while the phone is still. Lower: steadier, but slower to start moving")
  jitterCutoff: number = 1.5

  @input
  @hint("Hz per cm/s. How fast the filter opens as the phone moves. Higher: trails less, trembles more while moving")
  speedGain: number = 0.25

  @input
  @hint("Hz. The same cutoff, for how the phone is turned")
  turnJitterCutoff: number = 1.5

  @input
  @hint("Hz per degree/s. The same gain, for how the phone is turned")
  turnSpeedGain: number = 0.04

  @input
  @hint("ms the cover is led ahead along the phone's movement, to make up for the tracker's delay. 0: none. Too high and it runs past where the phone stops")
  leadMs: number = 30

  @input
  @hint("ms the cover's turn is led ahead, the same way")
  turnLeadMs: number = 30

  @input
  @hint("cm. The most the lead may ever move the cover")
  maxLeadCm: number = 4

  @input
  @hint("Degrees. The most the lead may ever turn the cover")
  maxLeadDeg: number = 12

  @input
  @hint("ms. A pose is placed in the room with the head's pose this long ago. Raise it if the cover swims when only the head turns")
  cameraPoseAgeMs: number = 0

  @input
  @hint("Turn the cover as the phone is turned. Off: it always faces the wearer")
  alignToPhone: boolean = true

  @input
  @hint("Start with this album on the card instead of looking for one on a phone: Flower Boy, Abbey Road or Dreamland (its song is Heat Waves). In the Preview too. Empty: show an album on a phone")
  startWith: string = ""

  @input
  @hint("Degrees about the picture's own x, y, z. Only if the cover sits turned on the phone")
  phoneTurn: vec3 = new vec3(0, 0, 0)

  @input
  @hint("Print once a second how often poses come, how fast the phone moves and how far the cover is led")
  logTracking: boolean = false

  private useCamera = false
  private track: SpotifyTrack | null = null
  private seen: Recognition | null = null
  private picture: Texture | null = null
  private internetModule: InternetModule = require("LensStudio:InternetModule")
  private remoteMediaModule: RemoteMediaModule = require("LensStudio:RemoteMediaModule")
  private covers = new Map<string, Promise<Texture>>() // album covers by address, downloaded or on their way
  private deck: SceneObject | null = null
  private loadedUri = "" // the song on the card (or on its way): seeing it again changes nothing
  private scannerPaused = false // the wearer has the card: the scanner waits until it is back in Ready
  private loading = false // an album is on its way to Spotify and the card
  private resting = false // the card is up: another album confirmed now swaps it
  private scanSeconds = 0.3 // the recognizer's own gap between scans, as the scene sets it
  private previous: {track: SpotifyTrack; picture: Texture | null; uri: string} | null = null // the card a swap replaces
  private phone: PhoneCover | null = null // tracks the album's picture on the phone
  private finder: PhoneFinder | null = null // finds the phone itself in the camera's picture
  private markerFor: {picture: Texture; tries: number; at: number} | null = null // a cover the tracker has yet to be started on
  private picked = -1 // the album last chosen with Next or Previous, in ALBUMS
  private pickHolds = false // that choice stands: the camera does not overrule it
  private pickUsed = false // its cover has been pulled since
  private pickBy = 0 // getTime() by which it must be on the card
  private waitingSkip: {step: number; until: number} | null = null // a press made while the cover was briefly out
  private startHolds = false // Start With is set: the camera never looks for another album
  private startAlbum: Recognition | null = null // the album that stands then: Start With's, or the one last picked with Next or Previous

  activate(): void {
    this.useCamera = !(this.standInInEditor && global.deviceInfoSystem.isEditor())
    const start = this.startingAlbum()
    if (!this.useCamera || !this.recognizer) {
      if (!this.recognizer) print(`${LOG_TAG} No recognizer wired; using the stand-in cover`)
      this.useCamera = false
      super.activate()
      // The stand-in's card takes the starting album too: Spotify is asked for it, the camera is not.
      if (start && this.recognizer) {
        this.recognizer.autoPlay = false
        this.recognizer.onRecognized = (seen, track) => this.onFound(seen, track)
        this.recognizer.stop()
        if (this.spotify) this.spotify.onSkip = (step) => this.skip(step)
        this.startOn(start)
      }
      return
    }
    this.recognizer.autoPlay = false
    this.scanSeconds = this.recognizer.scanIntervalSeconds
    this.recognizer.onRecognized = (seen, track) => this.onFound(seen, track)
    // A name a scan finds on Spotify gets its cover downloaded at once, before the scans confirm it.
    this.recognizer.onLookedUp = (track) => {
      if (track.imageUrl) this.coverFor(track.imageUrl).catch(() => {})
    }
    if (this.hideUntilFound && this.insideTheTrack) {
      // Jorge's card (and the controls under it) lives on "CoverDeck"; his script never toggles it.
      this.deck = findChild(this.insideTheTrack.getSceneObject(), "CoverDeck")
      if (this.deck) this.deck.enabled = false
      else print(`${LOG_TAG} No CoverDeck found; the card shows from the start`)
    }
    // The settings above are read off this component every frame: changed in the Inspector, they take hold at once.
    const tuning: PhoneTracking = this
    this.phone = new PhoneCover(WorldCameraFinderProvider.getInstance().getComponent().getSceneObject(), tuning)
    this.startSilent()
    // The Lens loads one song at a time, so Spotify has no next song of its own to go to.
    if (this.spotify) this.spotify.onSkip = (step) => this.skip(step)
    this.createEvent("UpdateEvent").bind(() => this.watchRoom())
    if (start) this.startOn(start)
    else print(`${LOG_TAG} Show an album on a phone to the glasses`)
  }

  /** The album Start With names, if it is one of those with a world of its own. */
  private startingAlbum(): Recognition | null {
    const typed = this.startWith.trim().toLowerCase()
    if (!typed) return null
    const name = typed === "heat waves" ? "dreamland" : typed
    const album = ALBUMS.find((a) => a.album.toLowerCase() === name)
    if (!album) print(`${LOG_TAG} Start With "${this.startWith}" is none of ${ALBUMS.map((a) => a.album).join(", ")}: looking for an album on a phone`)
    return album ?? null
  }

  /**
   * The card starts as `album`, as if the camera had seen it: Spotify is asked for it until it
   * answers, and the camera does not look for another.
   */
  private startOn(album: Recognition): void {
    this.startHolds = true
    this.startAlbum = album
    print(`${LOG_TAG} Starting with ${album.album}: not looking for an album on a phone`)
    const ask = this.createEvent("DelayedCallbackEvent")
    ask.bind(() => {
      const stands = this.startAlbum
      const stage = this.insideTheTrack ? this.insideTheTrack.stageName : "Ready"
      if (stands && stage === "Ready" && !this.loading) {
        // Spotify moved on (a skip on a phone, another pair of glasses): the card would follow it.
        const shown = this.insideTheTrack ? this.insideTheTrack.albumName.toLowerCase() : ""
        if (this.resting && getTime() > this.pickBy - PICK_WAIT_S + CARD_HOLD_S && shown.length > 0 && shown.indexOf(stands.album.toLowerCase()) < 0) {
          print(`${LOG_TAG} Spotify moved on to "${this.insideTheTrack.albumName}": ${stands.album} is put back`)
          this.resting = false
          this.loadedUri = ""
        }
        if (!this.resting && !this.loadedUri) this.recognizer.injectRecognition({...stands}).catch(() => {})
      }
      ask.reset(START_RETRY_S)
    })
    ask.reset(0.5)
  }

  /**
   * Every session starts silent: only opening the room plays music. Closing the Lens can't pause
   * Spotify (it is gone before a request gets out), so a song left playing is paused here. The
   * bridge may move playback to the laptop, playing, when the glasses connect: pause once more after.
   *
   * Not in Lens Studio's Preview: it shares the one Spotify player with the glasses, and each time
   * it reloads (a saved script, a reopened project) it would pause the music of whoever is in the room.
   */
  private startSilent(): void {
    if (!this.spotify || !this.spotify.isLoggedIn() || global.deviceInfoSystem.isEditor()) return
    this.spotify.pause().catch(() => {})
    const later = this.createEvent("DelayedCallbackEvent")
    later.bind(() => {
      if (!this.roomOpen()) this.spotify.pause().catch(() => {})
    })
    later.reset(4)
  }

  /**
   * The scanner keeps looking while the card waits, so a wrong card can be put right by showing the
   * album again. It pauses from the pinch until the card is back in Ready (the room has closed).
   *
   * What looks at the camera's picture costs the glasses frame time for as long as it looks. So with
   * a card up the scanner looks less often; and while the room is open, when the cover can't ride on
   * the phone anyway, the tracker of the phone's picture rests. (The phone finder's model rests by
   * itself whenever nobody asks where the phone is.)
   */
  private watchRoom(): void {
    this.startTracker()
    if (!this.insideTheTrack) return
    const stage = this.insideTheTrack.stageName
    if (stage !== "Ready") SpotifyAudioStream.hushFor(0) // the wearer has the cover: the music is theirs
    const ready = stage === "Ready"
    const held = this.startHolds || this.pickStands(ready)
    if (this.phone) this.phone.rest(stage === "Opening" || stage === "Inside" || stage === "Closing")
    this.recognizer.scanIntervalSeconds = this.resting ? Math.max(this.scanSeconds, this.rescanSeconds) : this.scanSeconds
    if ((!ready || held) && !this.scannerPaused) {
      this.scannerPaused = true
      this.recognizer.stop()
    } else if (ready && !held && this.scannerPaused) {
      this.scannerPaused = false
      print(`${LOG_TAG} Card back: looking for albums again`)
      this.recognizer.start()
    }
    if (this.waitingSkip && (ready || getTime() > this.waitingSkip.until)) {
      const waited = this.waitingSkip
      this.waitingSkip = null
      if (ready && getTime() <= waited.until) this.skip(waited.step)
    }
  }

  /**
   * Next and Previous on the controls: the card becomes the next album that has a world of its
   * own, as if the camera had just seen it. The album the card already shows is passed over.
   */
  private skip(step: number): void {
    const stage = this.insideTheTrack ? this.insideTheTrack.stageName : "Ready"
    if (stage === "Carrying" || stage === "Returning") {
      // The pinch that pressed the button can take the cover too, for a moment, and let it go.
      print(`${LOG_TAG} ${step > 0 ? "Next" : "Previous"} waits: the cover is out (${stage})`)
      this.waitingSkip = {step, until: getTime() + SKIP_WAIT_S}
      return
    }
    if (stage !== "Ready") {
      print(`${LOG_TAG} ${step > 0 ? "Next" : "Previous"} ignored: the cover is out (${stage})`)
      reportFlow(FlowStep.Card, "Put the picture back to change the album", "warn")
      return
    }
    if (this.loading) {
      print(`${LOG_TAG} ${step > 0 ? "Next" : "Previous"} ignored: an album is still loading`)
      return
    }
    const count = ALBUMS.length
    let at = this.picked < 0 ? (step > 0 ? -1 : 0) : this.picked
    for (let tries = 0; tries < count; tries++) {
      at = (at + (step > 0 ? 1 : -1) + count) % count
      if (!this.track || this.track.album.toLowerCase().indexOf(ALBUMS[at].album.toLowerCase()) < 0) break
    }
    this.picked = at
    if (this.startHolds) this.startAlbum = ALBUMS[at] // the wearer's choice stands from here on
    this.pickHolds = true
    this.pickUsed = false
    this.pickBy = getTime() + PICK_WAIT_S
    print(`${LOG_TAG} ${step > 0 ? "Next" : "Previous"}: ${ALBUMS[at].album}`)
    this.recognizer.injectRecognition({...ALBUMS[at]}).catch((e) => print(`${LOG_TAG} Couldn't get ${ALBUMS[at].album}: ${e}`))
  }

  /**
   * True while the card belongs to the album picked with Next or Previous: the camera would
   * put the phone's album back on it within seconds. The pick stands until its cover has been
   * pulled and put back, or until it has plainly not come up.
   */
  private pickStands(ready: boolean): boolean {
    if (!this.pickHolds) return false
    if (!ready) {
      this.pickUsed = true
      return true
    }
    const onCard = this.track !== null && this.track.album.toLowerCase().indexOf(ALBUMS[this.picked].album.toLowerCase()) >= 0
    if (this.pickUsed || (!onCard && !this.loading && getTime() > this.pickBy)) {
      if (!this.pickUsed) print(`${LOG_TAG} ${ALBUMS[this.picked].album} did not come up: the camera looks again`)
      this.pickHolds = false
      return false
    }
    return true
  }

  /**
   * Starts the tracker on the cover just found. Not from where the cover arrives, a
   * network answer: there the glasses have refused it ("global command buffer
   * disabled"), and the cover then went untracked for the whole run. From a frame's
   * update instead, and again a few times should it still be refused.
   */
  private startTracker(): void {
    const marker = this.markerFor
    if (!marker || !this.phone || getTime() < marker.at) return
    marker.tries++
    if (this.phone.look(marker.picture, this.coverOnPhone) || marker.tries >= MARKER_TRIES) {
      this.markerFor = null
      return
    }
    marker.at = getTime() + MARKER_RETRY_S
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

  /**
   * Where the card rides. The album's own picture, tracked on the phone, is the surest
   * place; but the glasses take a while to find it, and some covers they never do. Until
   * then the phone itself is found in the camera's picture, which is quick and needs
   * no cover: the card sits on its middle.
   */
  cardAt(): CardSpot | null {
    if (!this.useCamera) return super.cardAt()
    const tracked = this.phone ? this.phone.spot() : null
    if (tracked) return tracked
    const finder = this.phoneFinder()
    const found = finder ? finder.spot() : null
    return found ? {position: found, size: this.coverOnPhone} : null
  }

  /** The finder starts once the recognizer has the camera's picture: both look at the same frames. */
  private phoneFinder(): PhoneFinder | null {
    const frame = this.recognizer ? this.recognizer.cameraFrame : null
    if (this.finder === null && frame) {
      const camera = WorldCameraFinderProvider.getInstance().getComponent()
      this.finder = new PhoneFinder(this.getSceneObject(), camera, frame)
    }
    return this.finder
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
    // Loading a song is "play, then pause", and on a slow network the pause lands seconds late.
    // The glasses stay silent meanwhile, or the song is heard starting, stopping, and starting
    // again when the room opens. The hush ends by itself, and at once when the room opens.
    SpotifyAudioStream.hushFor(LOAD_HUSH_S)
    this.spotify
      .playUri(track.uri)
      .then((ok) => {
        if (!ok) {
          this.settleUnanswered(track, done)
          return
        }
        const later = this.createEvent("DelayedCallbackEvent")
        later.bind(() => {
          if (this.roomOpen()) {
            print(`${LOG_TAG} Room opened while loading ${track.name}; not pausing it`)
            SpotifyAudioStream.hushFor(0)
            done(true)
            return
          }
          this.spotify
            .pause()
            .catch((e) => print(`${LOG_TAG} pause failed: ${e}`))
            .then(() => {
              // What was recorded before the pause landed is still on its way to the glasses.
              SpotifyAudioStream.hushFor(this.roomOpen() ? 0 : HUSH_TAIL_S)
              // The card shows this album now. Spotify's own report follows in the background: on
              // the glasses' network it can take seconds, or never come, and the card needn't wait.
              if (!this.roomOpen()) this.showOnCard(track)
              this.spotify.refreshNowPlaying().catch(() => {})
              done(true)
            })
        })
        later.reset(0.4)
      })
      .catch((e) => {
        print(`${LOG_TAG} Couldn't load it into Spotify: ${e}`)
        SpotifyAudioStream.hushFor(0)
        done(false)
      })
  }

  /**
   * The play didn't answer, or said no. On the glasses' network the answer is often just lost while
   * Spotify did start the track, so it may be playing with no wearer action: pause it anyway
   * (unless the wearer has opened the room), then take the card only if Spotify holds this track.
   */
  private settleUnanswered(track: SpotifyTrack, done: (ok: boolean) => void): void {
    const quiet = this.roomOpen() ? Promise.resolve() : this.spotify.pause().catch(() => {})
    quiet
      .then(() => {
        SpotifyAudioStream.hushFor(this.roomOpen() ? 0 : HUSH_TAIL_S)
        return this.spotify.currentUri()
      })
      .then((uri) => {
        if (uri === track.uri) print(`${LOG_TAG} Spotify took ${track.name} though its answer was lost`)
        done(uri === track.uri)
      })
      .catch(() => {
        SpotifyAudioStream.hushFor(0)
        done(false)
      })
  }

  /** True once the wearer has taken the card (or the cover) past Ready. */
  private roomOpen(): boolean {
    return !!this.insideTheTrack && this.insideTheTrack.stageName !== "Ready"
  }

  /**
   * Forgets a sighting that didn't get loaded, so the next scan of it tries again. A swap that
   * failed puts back the card it was replacing: Spotify still has that album.
   */
  private retryLater(): void {
    this.loading = false
    this.loadedUri = ""
    this.recognizer.forgetLastMatch()
    const before = this.previous
    this.previous = null
    if (!before) return
    this.track = before.track
    this.picture = before.picture
    this.loadedUri = before.uri
    this.resting = true
    print(`${LOG_TAG} Swap failed: the card is ${before.track.name} again`)
    this.showOnCard(before.track) // it was handed the new album's cover when that was found
    this.reveal(0)
  }

  /** Shows Jorge's card, a moment after Spotify has the album, so the card shows its cover. */
  private reveal(delay: number, timing?: CardTiming): void {
    const ready = () => {
      if (!timing) return
      print(
        `${LOG_TAG} timing: card up ${(getTime() - timing.confirmedAt).toFixed(1)} s after the confirm ` +
          `(waited ${timing.search.toFixed(1)} s for Spotify's search, ${timing.cover.toFixed(1)} s for the cover, ` +
          `${timing.load.toFixed(1)} s to load it into Spotify, then ${delay.toFixed(1)} s)`,
      )
    }
    if (!this.deck || this.deck.enabled) {
      ready()
      return
    }
    const later = this.createEvent("DelayedCallbackEvent")
    later.bind(() => {
      if (this.deck) this.deck.enabled = true
      print(`${LOG_TAG} Card shown: pinch it`)
      ready()
      reportFlow(FlowStep.Card, "Pinch the cover on your phone and pull it out", "good")
    })
    later.reset(delay)
  }

  /**
   * Hands the album to Jorge's card, which shows Spotify's now-playing cover: what Spotify's own
   * report would do, without waiting for it. Only when the album is (being) loaded into Spotify,
   * so the card never shows an album the room won't play.
   */
  private showOnCard(track: SpotifyTrack): void {
    if (!this.loadIntoSpotify || !this.spotify || !this.spotify.isLoggedIn() || !this.spotify.onNowPlaying) return
    // Spotify's report can lag the load by seconds and name the song before: the card keeps this one.
    if (this.insideTheTrack) this.insideTheTrack.holdCover(0)
    this.spotify.onNowPlaying(track.name, track.artists, false, track.imageUrl, track.album)
    if (this.insideTheTrack) this.insideTheTrack.holdCover(CARD_HOLD_S)
  }

  /** The cover at `url` as a texture, downloaded once: an early request (onLookedUp) is shared. */
  private coverFor(url: string): Promise<Texture> {
    const known = this.covers.get(url)
    if (known) return known
    const loading = new Promise<Texture>((resolve, reject) => {
      this.remoteMediaModule.loadResourceAsImageTexture(this.internetModule.makeResourceFromUrl(url), resolve, reject)
    })
    this.covers.set(url, loading)
    loading.catch(() => {
      if (this.covers.get(url) === loading) this.covers.delete(url) // a failed one is asked again next time
    })
    if (this.covers.size > MAX_COVERS) this.covers.delete(this.covers.keys().next().value as string)
    return loading
  }

  private onFound(seen: Recognition, track: SpotifyTrack): void {
    const stage = this.insideTheTrack ? this.insideTheTrack.stageName : "Ready"
    if (stage !== "Ready") {
      print(`${LOG_TAG} Saw ${track.name}, but the cover is busy (${stage}); ignoring it`)
      this.recognizer.forgetLastMatch() // so it can be confirmed again once the card is back
      return
    }
    // The scanner keeps looking and may name the same cover again, by album or by song: loading
    // it again would restart it, with a burst of sound before the pause.
    if (track.uri === this.loadedUri || (this.resting && this.track && sameAlbum(track, this.track))) {
      // The recognizer said "Finding it on Spotify..."; the card it found is already up (or on its way).
      if (this.resting && this.deck && this.deck.enabled) reportFlow(FlowStep.Card, "Card ready: pinch it and pull it out", "good")
      return
    }
    if (this.loading) {
      print(`${LOG_TAG} Saw ${track.name}, but an album is loading; ignoring it`)
      this.recognizer.forgetLastMatch() // so it can be confirmed again once this one is up
      return
    }
    if (this.resting && this.track) {
      // Two scans agreed on another album while the card waited: the card was wrong, or the phone
      // shows a new album. The card hides while it loads, so it never shows one album's cover
      // with another's music.
      print(`${LOG_TAG} Swapping the card: ${this.track.name} -> ${track.name}`)
      this.previous = {track: this.track, picture: this.picture, uri: this.loadedUri}
      this.resting = false
      if (this.deck) {
        this.deck.enabled = false
        reportCardHidden()
      }
    }
    this.loading = true
    this.loadedUri = track.uri
    this.seen = seen
    // The card's cover starts downloading now, while Spotify loads the album, not after.
    this.showOnCard(track)
    const timing: CardTiming = {confirmedAt: seen.confirmedAt ?? getTime(), search: seen.searchSeconds ?? 0, cover: 0, load: 0}
    reportFlow(FlowStep.Spotify, `Found ${track.name}: getting the cover...`)
    const coverAsked = getTime()
    this.coverFor(track.imageUrl).then(
      (texture) => {
        timing.cover = getTime() - coverAsked
        this.track = track
        this.picture = texture
        this.markerFor = {picture: texture, tries: 0, at: 0}
        print(`${LOG_TAG} Ready to take in: ${track.name} - ${track.artists} (seen as ${seen.album || seen.track})`)
        if (this.loadIntoSpotify) reportFlow(FlowStep.Spotify, `Loading ${track.name} into Spotify...`)
        // The card waits for Spotify: opening it before the album is there would play the old one.
        const loadAsked = getTime()
        this.loadPaused(track, (ok) => {
          timing.load = getTime() - loadAsked
          if (!ok) {
            print(`${LOG_TAG} Couldn't load ${track.name} into Spotify; trying again when it is seen`)
            reportFlow(FlowStep.Spotify, "Couldn't load it into Spotify: show it again", "error")
            this.retryLater()
            return
          }
          this.loading = false
          this.resting = true
          this.previous = null
          if (this.loadIntoSpotify) {
            print(`${LOG_TAG} Loaded into Spotify, paused: ${track.name}`)
            reportFlow(FlowStep.Spotify, `Loaded ${track.name}: card coming up`, "good")
          }
          this.reveal(this.loadIntoSpotify ? this.revealDelay : 0, timing)
        })
      },
      (err) => {
        print(`${LOG_TAG} Cover download failed: ${err}`)
        reportFlow(FlowStep.Spotify, "Couldn't download the cover: show it again", "error")
        this.retryLater()
      },
    )
      .catch((e) => print(`${LOG_TAG} Getting the card ready failed: ${e}`))
  }
}

/** Most covers kept downloaded at once: a 640 px cover is about 1.6 MB of texture. */
const MAX_COVERS = 6

/** How long each step after a confirm took, for the timing line printed when the card shows. */
type CardTiming = {confirmedAt: number; search: number; cover: number; load: number}

/** True if both songs are from the same album (Spotify may name it with or without an edition). */
function sameAlbum(a: SpotifyTrack, b: SpotifyTrack): boolean {
  const clean = (t: SpotifyTrack) => `${t.artists.split(",")[0]}|${t.album}`.toLowerCase().replace(/[^a-z0-9|]/g, "")
  return clean(a) === clean(b)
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
