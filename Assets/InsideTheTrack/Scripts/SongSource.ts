/**
 * Where a song taken from the real world comes from.
 *
 * Here that is a small cover standing across the room (StandInCover). A source that
 * names a real cover through the glasses' camera would fit the same interface. The
 * Lens talks to its source through it, and finds the song on Spotify the same way.
 */
import type {SpotifyController} from "../../Spotify/Scripts/SpotifyController"

/** A cover out in the world, at the moment it was grabbed: where its pieces start. */
export interface CoverSpot {
  /** Its middle, in world space. */
  position: vec3
  /** The axes of its face, unit length, as the wearer sees it. */
  right: vec3
  up: vec3
  /** Its width, in cm. */
  size: number
  /** What its pieces show. */
  picture: Texture
}

/** A phone's own picture of the album, where the source sees it right now. */
export interface CardSpot {
  /** The middle of the picture, in world space. */
  position: vec3
  /** Its width, in cm. */
  size: number
  /** How it is turned in world space, its face along +Z. Not given: the card faces the wearer. */
  rotation?: quat
}

/** What a source can tell about the song on the cover. */
export interface CoverName {
  /** What to search Spotify for. */
  query: string
  /** For the wearer, until Spotify gives the real names. May be empty. */
  label: string
  /** The album, when the source knows it: the bees fly for one album. */
  album: string
  /** A picture to show when Spotify is not there to give the real one. */
  picture: Texture | null
}

export type Named = {ok: true; name: CoverName} | {ok: false; message: string}

export interface SongSource {
  /** Gets ready: the stand-in shows itself, the camera starts. Called once, from OnStart. */
  activate(): void
  /**
   * The cover the wearer is looking at, or null if there is none to grab. Called from
   * an UpdateEvent, at the moment of the grab; whatever it needs to name the song
   * later (a camera frame) it keeps from this moment.
   */
  spotAt(camera: Transform): CoverSpot | null
  /** Names the song on the cover last returned by `spotAt`. */
  identify(): Promise<Named>
  /** While true, the cover's pieces are out of it. */
  setTaken(taken: boolean): void
  /**
   * Where the phone's own picture is right now, if the source is tracking one: the
   * cover to pull rides on it, so it is pulled off the phone. Null when there is
   * none in view: the cover then waits before the wearer, as it always did.
   */
  cardAt(): CardSpot | null
}

/** The song, found. */
export interface FoundSong {
  title: string
  artist: string
  album: string
  /** Spotify track URI; empty when Spotify is not there. */
  uri: string
  /** Spotify's cover; empty when Spotify is not there. */
  imageUrl: string
  /** The source's own picture, used when there is no `imageUrl`. */
  picture: Texture | null
}

export type SongAnswer = {ok: true; song: FoundSong} | {ok: false; message: string}

/** Names the song on the grabbed cover, then finds it on Spotify. Never rejects. */
export async function findSong(source: SongSource, spotify: SpotifyController | null): Promise<SongAnswer> {
  try {
    const named = await source.identify()
    if (named.ok === false) {
      return named
    }
    const name = named.name
    if (!spotify || !spotify.isLoggedIn()) {
      return {
        ok: true,
        song: {title: name.label, artist: "", album: name.album, uri: "", imageUrl: "", picture: name.picture},
      }
    }
    const tracks = await spotify.searchTrack(name.query)
    const track = tracks[0]
    if (!track) {
      return {ok: false, message: `Spotify found nothing for ${name.label || name.query}`}
    }
    return {
      ok: true,
      song: {
        title: track.name,
        artist: track.artist,
        album: track.album,
        uri: track.uri,
        imageUrl: track.imageUrl,
        picture: name.picture,
      },
    }
  } catch (e) {
    print(`[SongSource] Finding the song failed: ${e}`)
    return {ok: false, message: "Couldn't find that song"}
  }
}
