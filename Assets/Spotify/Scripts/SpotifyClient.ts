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
/** How long a GET waits for the bridge before giving up (slow answers on the glasses take ~10 s). */
const GET_TIMEOUT_SECONDS = 15;
/** How long a POST (play, pause) waits: on the glasses its answer has come back over 2 minutes late. */
const POST_TIMEOUT_SECONDS = 10;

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

/** Now-playing requests this device has sent to the bridge since the Lens started (Together's one-poller check). */
export const bridgeCalls = { nowPlaying: 0 };

@component
export class SpotifyClient extends BaseScriptComponent {
  @input
  @hint("HTTPS address of the Spotify bridge (its tunnel), no trailing slash")
  baseUrl: string = "";
  @input
  @hint("The bridge key the bridge prints when it starts")
  bridgeKey: string = "";

  private internet: InternetModule = require("LensStudio:InternetModule");

  /** The promise's value, or null if it hasn't settled within `seconds`. */
  private within<V>(promise: Promise<V>, seconds: number): Promise<V | null> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = this.createEvent("DelayedCallbackEvent");
      timer.bind(() => {
        if (settled) return;
        settled = true;
        resolve(null);
      });
      timer.reset(seconds);
      const finish = () => {
        settled = true;
        this.removeEvent(timer);
      };
      promise.then(
        (value) => {
          if (settled) return;
          finish();
          resolve(value);
        },
        (e) => {
          if (settled) return;
          finish();
          reject(e);
        },
      );
    });
  }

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
    bridgeCalls.nowPlaying++;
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
      const answer = this.internet
        .fetch(`${this.baseUrl}${path}`, body ? { method, headers, body: JSON.stringify(body) } : { method, headers })
        .then(async (response) => ({ status: response.status, text: await response.text() }));
      // On the glasses' network an answer can be lost, or held up for minutes, and whoever waits on
      // it waits that long. So every request gives up after a while. A GET (search, now playing)
      // can simply be asked again. A POST (play, pause) may still have reached Spotify: whoever
      // sent it checks what Spotify holds rather than assuming it failed.
      const seconds = method === "GET" ? GET_TIMEOUT_SECONDS : POST_TIMEOUT_SECONDS;
      const got = await this.within(answer, seconds);
      if (!got) {
        print(`SpotifyClient: ${method} ${path.split("?")[0]} got no answer in ${seconds} s`);
        return { ok: false, code: "timeout", message: "The Spotify bridge didn't answer in time." };
      }
      try {
        return JSON.parse(got.text) as SpotifyResult<T>;
      } catch {
        return { ok: false, code: "bridge_error", message: `The bridge answered HTTP ${got.status}.` };
      }
    } catch (e) {
      print(`SpotifyClient: ${method} ${path} failed: ${e}`);
      return { ok: false, code: "offline", message: "Can't reach the Spotify bridge." };
    }
  }
}
