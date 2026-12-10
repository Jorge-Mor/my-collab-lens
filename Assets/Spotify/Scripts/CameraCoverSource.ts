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
import {StandInCover} from "../../InsideTheTrack/Scripts/StandInCover"
import {CoverSpot, Named} from "../../InsideTheTrack/Scripts/SongSource"
import {AlbumRecognizer, Recognition} from "./AlbumRecognizer"
import {SpotifyTrack} from "./SpotifyClient"
import {SpotifyController} from "./SpotifyController"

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

  private useCamera = false
  private track: SpotifyTrack | null = null
  private seen: Recognition | null = null
  private picture: Texture | null = null
  private internetModule: InternetModule = require("LensStudio:InternetModule")
  private remoteMediaModule: RemoteMediaModule = require("LensStudio:RemoteMediaModule")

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
    print(`${LOG_TAG} Show an album on a phone to the glasses`)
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

  /** Starts the track and pauses it at once, so Spotify (and the card) show it without it playing. */
  private loadPaused(track: SpotifyTrack): void {
    if (!this.loadIntoSpotify || !this.spotify || !this.spotify.isLoggedIn()) return
    this.spotify
      .playUri(track.uri)
      .then(() => {
        const later = this.createEvent("DelayedCallbackEvent")
        later.bind(() => {
          this.spotify
            .pause()
            .then(() => this.spotify.refreshNowPlaying())
            .catch((e) => print(`${LOG_TAG} pause failed: ${e}`))
        })
        later.reset(0.4)
        print(`${LOG_TAG} Loaded into Spotify, paused: ${track.name}`)
      })
      .catch((e) => print(`${LOG_TAG} Couldn't load it into Spotify: ${e}`))
  }

  private onFound(seen: Recognition, track: SpotifyTrack): void {
    this.seen = seen
    const resource = this.internetModule.makeResourceFromUrl(track.imageUrl)
    this.remoteMediaModule.loadResourceAsImageTexture(
      resource,
      (texture) => {
        this.track = track
        this.picture = texture
        print(`${LOG_TAG} Ready to take in: ${track.name} - ${track.artists} (seen as ${seen.album || seen.track})`)
        this.loadPaused(track)
      },
      (err) => print(`${LOG_TAG} Cover download failed: ${err}`),
    )
  }
}
