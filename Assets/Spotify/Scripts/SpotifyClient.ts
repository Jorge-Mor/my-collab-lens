// Plays the wearer's Spotify from the Lens, through the Spotify bridge
// (tools/spotify-bridge/bridge.mjs) running on the laptop:
//   GET  /api/now-playing            -> {ok, playing, progressMs, track, device}
//   GET  /api/search?q=&limit=       -> {ok, tracks}
//   POST /api/play {uri?|contextUri?} -> {ok}   (neither: resume)
//   POST /api/pause | /api/next | /api/previous -> {ok}
// A failure is {ok:false, code, message}, the message written for the
// wearer. The music plays on the phone or laptop signed in to that Spotify
// account, not in the glasses. baseUrl must be HTTPS: plain HTTP needs
// Experimental APIs, and a Lens that uses them can't be published.
export interface SpotifyTrack {
  name: string;
  artists: string;
  album: string;
  imageUrl: string;
  uri: string;
  durationMs: number;
}

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  active: boolean;
}

export interface NowPlaying {
  ok: true;
  playing: boolean;
  progressMs: number;
  track: SpotifyTrack | null;
  device: SpotifyDevice | null;
}

export interface SpotifyFailure {
  ok: false;
  code: string;
  message: string;
}

export type SpotifyResult<T> = T | SpotifyFailure;

@component
export class SpotifyClient extends BaseScriptComponent {
  @input
  @hint("HTTPS address of the Spotify bridge (its tunnel), no trailing slash")
  baseUrl: string = "";
  @input
  @hint("The bridge key the bridge prints when it starts")
  bridgeKey: string = "";

  private internet: InternetModule = require("LensStudio:InternetModule");

  health(): Promise<SpotifyResult<{ ok: true; signedIn: boolean; user: string | null }>> {
    return this.call("GET", "/api/health");
  }

  // Sign-in from the glasses: the bridge returns a Spotify link to open on the
  // phone; loginFinish takes the code (or the whole address Spotify sent the
  // phone to) and the bridge keeps the sign-in.
  loginStart(): Promise<SpotifyResult<{ ok: true; url: string }>> {
    return this.call("POST", "/api/login/start", {});
  }

  loginFinish(input: string): Promise<SpotifyResult<{ ok: true; user: string }>> {
    return this.call("POST", "/api/login/finish", { input });
  }

  nowPlaying(): Promise<SpotifyResult<NowPlaying>> {
    return this.call<NowPlaying>("GET", "/api/now-playing");
  }

  search(query: string, limit = 5): Promise<SpotifyResult<{ ok: true; tracks: SpotifyTrack[] }>> {
    return this.call("GET", `/api/search?limit=${limit}&q=${encodeURIComponent(query)}`);
  }

  // A track URI plays that track; no URI resumes what was playing.
  play(uri?: string): Promise<SpotifyResult<{ ok: true }>> {
    return this.call("POST", "/api/play", uri ? { uri } : {});
  }

  pause(): Promise<SpotifyResult<{ ok: true }>> {
    return this.call("POST", "/api/pause", {});
  }

  next(): Promise<SpotifyResult<{ ok: true }>> {
    return this.call("POST", "/api/next", {});
  }

  previous(): Promise<SpotifyResult<{ ok: true }>> {
    return this.call("POST", "/api/previous", {});
  }

  private async call<T>(method: "GET" | "POST", path: string, body?: object): Promise<SpotifyResult<T>> {
    if (!this.baseUrl) return { ok: false, code: "no_bridge", message: "Set SpotifyClient's Base Url to the bridge's address." };
    try {
      // fetch refuses a request whose body is undefined, so a GET has none.
      const headers = { "Content-Type": "application/json", "X-Bridge-Key": this.bridgeKey };
      const response = await this.internet.fetch(
        `${this.baseUrl}${path}`,
        body ? { method, headers, body: JSON.stringify(body) } : { method, headers },
      );
      const text = await response.text();
      try {
        return JSON.parse(text) as SpotifyResult<T>;
      } catch {
        return { ok: false, code: "bridge_error", message: `The bridge answered HTTP ${response.status}.` };
      }
    } catch (e) {
      print(`SpotifyClient: ${method} ${path} failed: ${e}`);
      return { ok: false, code: "offline", message: "Can't reach the Spotify bridge." };
    }
  }
}
