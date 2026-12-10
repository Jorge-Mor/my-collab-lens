// Spotify Web API controller for Specs.
// Controls playback on the user's active Spotify Connect device (e.g. the paired iPhone).
// It does NOT stream audio into the Lens. Requires a user access token (see accessToken).
// Scopes needed: user-read-playback-state, user-modify-playback-state, user-read-currently-playing.

@component
export class SpotifyController extends BaseScriptComponent {
  // Filled at runtime by the login step. Leave empty in the Inspector; never commit a real token.
  @input
  @hint("Spotify user access token from the login step. Leave empty here.")
  accessToken: string = "";

  private internetModule: InternetModule = require("LensStudio:InternetModule");
  private readonly baseUrl = "https://api.spotify.com/v1";

  // albumArtUrl is the largest album image Spotify returns ("" if none).
  public onNowPlaying: ((title: string, artist: string, isPlaying: boolean, albumArtUrl: string) => void) | null = null;
  public onStatus: ((message: string) => void) | null = null;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      if (!this.accessToken) {
        this.status("Spotify: not logged in");
      }
    });
  }

  public setAccessToken(token: string): void {
    this.accessToken = token;
    this.status("Spotify: token set");
  }

  public isLoggedIn(): boolean {
    return this.accessToken.length > 0;
  }

  public async refreshNowPlaying(): Promise<void> {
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
    if (this.onNowPlaying) this.onNowPlaying(item.name, artist, !!json.is_playing, albumArtUrl);
  }

  public async play(): Promise<void> {
    await this.call("PUT", "/me/player/play");
  }

  public async playUri(trackUri: string): Promise<void> {
    await this.call("PUT", "/me/player/play", JSON.stringify({ uris: [trackUri] }));
  }

  public async pause(): Promise<void> {
    await this.call("PUT", "/me/player/pause");
  }

  public async next(): Promise<void> {
    await this.call("POST", "/me/player/next");
  }

  public async previous(): Promise<void> {
    await this.call("POST", "/me/player/previous");
  }

  public async searchTrack(query: string): Promise<{ name: string; artist: string; uri: string }[]> {
    const res = await this.call("GET", "/search?type=track&limit=5&q=" + encodeURIComponent(query));
    if (!res || res.status !== 200) return [];
    const json = await res.json();
    const items = (json && json.tracks && json.tracks.items) || [];
    return items.map((t: any) => ({
      name: t.name,
      artist: t.artists && t.artists.length > 0 ? t.artists[0].name : "",
      uri: t.uri,
    }));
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

  private status(message: string): void {
    print("[Spotify] " + message);
    if (this.onStatus) this.onStatus(message);
  }
}
