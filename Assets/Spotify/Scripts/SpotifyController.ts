// Spotify Web API controller for Specs.
// Controls playback on the user's active Spotify Connect device (e.g. the paired iPhone).
// It does NOT stream audio into the Lens. Requires a user access token (see accessToken).
// Scopes needed: user-read-playback-state, user-modify-playback-state, user-read-currently-playing.
// When `bridge` is set, every call goes through the laptop's Spotify bridge
// (tools/spotify-bridge) instead, which holds the sign-in, so no access token is needed.

import { NowPlaying, SpotifyClient, SpotifyFailure, SpotifyTrack } from "./SpotifyClient";

export interface SearchHit {
  name: string;
  artist: string;
  album: string;
  imageUrl: string;
  uri: string;
}

/** What Spotify reported playing, with its URI: Together's host shares it with the guests. */
export interface SharedNowPlaying {
  title: string;
  artist: string;
  album: string;
  imageUrl: string;
  uri: string;
  playing: boolean;
}

/** A playback request a Together guest hands to the host instead of the bridge. */
export type SpotifyCommand = "play" | "pause" | "next" | "previous" | "playUri";

/** Set on a Together guest only: its playback requests go to the host, and it never asks Spotify itself. */
export interface SpotifyRelay {
  ask(what: SpotifyCommand, uri?: string): void;
  /** The track the host's Spotify holds, as last shared; null if unknown. */
  currentUri(): string | null;
}

@component
export class SpotifyController extends BaseScriptComponent {
  // Filled at runtime by the login step. Leave empty in the Inspector; never commit a real token.
  @input
  @hint("Spotify user access token from the login step. Leave empty here.")
  accessToken: string = "";

  @input
  @allowUndefined
  @hint("Optional: SpotifyClient for the laptop bridge. When set, playback goes through it and no login is needed.")
  bridge: SpotifyClient;

  private internetModule: InternetModule = require("LensStudio:InternetModule");
  private readonly baseUrl = "https://api.spotify.com/v1";

  // albumArtUrl is the largest album image Spotify returns ("" if none); album is the album's name.
  public onNowPlaying:
    | ((title: string, artist: string, isPlaying: boolean, albumArtUrl: string, album: string) => void)
    | null = null;
  public onStatus: ((message: string) => void) | null = null;

  // Together (multiplayer). All null when solo, so solo behaves exactly as before.
  /** Guest only: requests go to the host through this, and now-playing comes from the host. */
  public relay: SpotifyRelay | null = null;
  /** Host only: every now-playing Spotify reports, to share with the guests. */
  public onShared: ((now: SharedNowPlaying) => void) | null = null;
  /** Host only: a playback request is going to Spotify now (logged, and the new state shared soon after). */
  public onCommand: ((what: SpotifyCommand) => void) | null = null;

  onAwake(): void {
    // Scene syncs sometimes clear this input: fall back to any SpotifyClient in the scene.
    if (!this.bridge) this.bridge = findSpotifyClient();
    this.createEvent("OnStartEvent").bind(() => {
      if (this.bridge) {
        this.status("Spotify: using laptop bridge");
      } else if (!this.accessToken) {
        this.status("Spotify: not logged in");
      }
    });
  }

  public setAccessToken(token: string): void {
    this.accessToken = token;
    this.status("Spotify: token set");
  }

  public isLoggedIn(): boolean {
    return !!this.bridge || this.accessToken.length > 0;
  }

  /** The URI of the track Spotify holds now, playing or paused; null if unknown (no bridge, no answer). */
  public async currentUri(): Promise<string | null> {
    if (this.relay) return this.relay.currentUri();
    if (!this.bridge) return null;
    const res = await this.bridge.nowPlaying();
    if (!res.ok) return null;
    const r = res as NowPlaying;
    return r.track ? r.track.uri : null;
  }

  public async refreshNowPlaying(): Promise<void> {
    if (this.relay) return; // a guest: the host asks Spotify and shares the answer
    if (this.bridge) {
      const res = await this.bridge.nowPlaying();
      if (!res.ok) return this.status("Spotify: " + (res as SpotifyFailure).message);
      const r = res as NowPlaying;
      if (!r.track) return this.status("Spotify: nothing playing (open Spotify on your phone and play a song)");
      if (this.onNowPlaying) this.onNowPlaying(r.track.name, r.track.artists, r.playing, r.track.imageUrl, r.track.album);
      if (this.onShared) {
        const t = r.track;
        this.onShared({ title: t.name, artist: t.artists, album: t.album, imageUrl: t.imageUrl, uri: t.uri, playing: r.playing });
      }
      return;
    }
    const res = await this.call("GET", "/me/player/currently-playing");
    if (!res) return;
    if (res.status === 204) {
      this.status("Spotify: nothing playing (open Spotify on your phone and play a song)");
      return;
    }
    if (res.status !== 200) return;
    const json = await res.json();
    const item = json && json.item;
    if (!item) return;
    const artist = item.artists && item.artists.length > 0 ? item.artists[0].name : "";
    const images = item.album && item.album.images ? item.album.images : [];
    const albumArtUrl = images.length > 0 ? images[0].url : "";
    const album = item.album && item.album.name ? item.album.name : "";
    if (this.onNowPlaying) this.onNowPlaying(item.name, artist, !!json.is_playing, albumArtUrl, album);
    if (this.onShared) this.onShared({ title: item.name, artist, album, imageUrl: albumArtUrl, uri: item.uri || "", playing: !!json.is_playing });
  }

  public async play(): Promise<void> {
    if (this.relay) return this.relay.ask("play");
    this.commanded("play");
    if (this.bridge) this.bridgeResult(await this.bridge.play());
    else await this.call("PUT", "/me/player/play");
  }

  // Resolves to whether Spotify took the request; why not goes to onStatus.
  public async playUri(trackUri: string): Promise<boolean> {
    if (this.relay) {
      this.relay.ask("playUri", trackUri);
      return true;
    }
    this.commanded("playUri");
    if (this.bridge) {
      const r = await this.bridge.play(trackUri);
      this.bridgeResult(r);
      return r.ok;
    }
    const res = await this.call("PUT", "/me/player/play", JSON.stringify({ uris: [trackUri] }));
    return !!res && res.status >= 200 && res.status < 300;
  }

  public async pause(): Promise<void> {
    if (this.relay) return this.relay.ask("pause");
    this.commanded("pause");
    if (this.bridge) this.bridgeResult(await this.bridge.pause());
    else await this.call("PUT", "/me/player/pause");
  }

  public async next(): Promise<void> {
    if (this.relay) return this.relay.ask("next");
    this.commanded("next");
    if (this.bridge) this.bridgeResult(await this.bridge.next());
    else await this.call("POST", "/me/player/next");
  }

  public async previous(): Promise<void> {
    if (this.relay) return this.relay.ask("previous");
    this.commanded("previous");
    if (this.bridge) this.bridgeResult(await this.bridge.previous());
    else await this.call("POST", "/me/player/previous");
  }

  // Up to five tracks, best match first. imageUrl is the album's largest image ("" if none).
  public async searchTrack(query: string): Promise<SearchHit[]> {
    if (this.bridge) {
      const r = await this.bridge.search(query);
      if (!r.ok) {
        this.status("Spotify: " + (r as SpotifyFailure).message);
        return [];
      }
      return (r as { ok: true; tracks: SpotifyTrack[] }).tracks.map((t) => ({
        name: t.name,
        artist: t.artists,
        album: t.album,
        imageUrl: t.imageUrl,
        uri: t.uri,
      }));
    }
    const res = await this.call("GET", "/search?type=track&limit=5&q=" + encodeURIComponent(query));
    if (!res || res.status !== 200) return [];
    const json: unknown = await res.json();
    return webSearchHits(json);
  }

  private async call(method: string, path: string, body?: string): Promise<any | null> {
    if (!this.accessToken) {
      this.status("Spotify: log in first");
      return null;
    }
    try {
      const headers: { [k: string]: string } = { Authorization: "Bearer " + this.accessToken };
      if (body) headers["Content-Type"] = "application/json";
      const res = await this.internetModule.fetch(this.baseUrl + path, { method, headers, body });
      if (res.status === 401) this.status("Spotify: token expired, log in again");
      else if (res.status === 403) this.status("Spotify: not allowed (Premium needed to control playback)");
      else if (res.status === 404) this.status("Spotify: no active device, open Spotify on your phone");
      return res;
    } catch (e) {
      this.status("Spotify: network error " + e);
      return null;
    }
  }

  private commanded(what: SpotifyCommand): void {
    if (this.onCommand) this.onCommand(what);
  }

  private bridgeResult(r: { ok: boolean; message?: string }): void {
    if (!r.ok) this.status("Spotify: " + r.message);
  }

  private status(message: string): void {
    print("[Spotify] " + message);
    if (this.onStatus) this.onStatus(message);
  }
}

// First SpotifyClient on a root object or its children, or undefined.
function findSpotifyClient(): SpotifyClient {
  const search = (o: SceneObject): SpotifyClient => {
    const c = o.getComponent(SpotifyClient.getTypeName()) as SpotifyClient;
    if (c) return c;
    for (let i = 0; i < o.getChildrenCount(); i++) {
      const found = search(o.getChild(i));
      if (found) return found;
    }
    return undefined;
  };
  for (let i = 0; i < global.scene.getRootObjectsCount(); i++) {
    const found = search(global.scene.getRootObject(i));
    if (found) return found;
  }
  return undefined;
}

// Reads the tracks out of a Web API /search answer, skipping any that lack a name or URI.
function webSearchHits(json: unknown): SearchHit[] {
  const items = field(field(json, "tracks"), "items");
  if (!Array.isArray(items)) return [];
  const hits: SearchHit[] = [];
  for (const t of items) {
    const name = field(t, "name");
    const uri = field(t, "uri");
    if (typeof name !== "string" || typeof uri !== "string") continue;
    const artists = field(t, "artists");
    const artist = Array.isArray(artists) ? field(artists[0], "name") : "";
    const album = field(t, "album");
    const albumName = field(album, "name");
    const images = field(album, "images");
    const imageUrl = Array.isArray(images) ? field(images[0], "url") : "";
    hits.push({
      name,
      uri,
      artist: typeof artist === "string" ? artist : "",
      album: typeof albumName === "string" ? albumName : "",
      imageUrl: typeof imageUrl === "string" ? imageUrl : "",
    });
  }
  return hits;
}

function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object" && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;
}
