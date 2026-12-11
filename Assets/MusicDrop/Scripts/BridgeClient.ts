/**
 * Talks to the Music Drop bridge on the Mac (tools/music-drop/bridge.py) over HTTPS,
 * through the team's tunnel. Same messages as the build spec's Realtime channel:
 *   Lens -> bridge:  cmd {id, type, airdropName?, trackUrl?, sentAtMs}       POST /md/cmd
 *   bridge -> Lens:  nowPlaying {...}                                        GET  /md/nowPlaying (polled)
 *                    cmdResult {id, status, detail?}                         the POST's answer
 * Polling means either side can restart and the other picks up on its own.
 *
 * With no Base Url (as in the Lens Studio Preview) it simulates the bridge: commands
 * succeed after a short delay and three songs take turns, using covers in the project.
 */
import {Config, TAG} from "./Config"

export type CmdType = "pause" | "resume" | "next" | "airdrop"

export interface NowPlaying {
  title: string
  artist: string
  artworkUrl: string
  trackUrl: string
  progressMs: number
  durationMs: number
  isPlaying: boolean
  /** Simulation only: which built-in cover to use. */
  localArt?: number
}

export interface CmdResult {
  id: string
  status: "ok" | "sent" | "needs_click" | "error"
  detail?: string
}

const SIM_SONGS = [
  {title: "See You Again", artist: "Tyler, The Creator"},
  {title: "Lovin On Me", artist: "Jack Harlow"},
  {title: "Redbone", artist: "Childish Gambino"},
]

export class BridgeClient {
  private readonly internet: InternetModule = require("LensStudio:InternetModule")
  readonly simulated: boolean
  /** Latest nowPlaying, or null before the first answer. */
  now: NowPlaying | null = null
  /** Round trip of the last nowPlaying poll, ms. */
  rttMs = -1
  lastError = ""
  lastCmd = ""
  lastResult = ""
  /** Called when the song or its play state changes. */
  onNowPlaying: (np: NowPlaying) => void = () => {}

  private lastOkAt = -1
  private polling = false
  private pollIn = 0
  private counter = 0
  private clock = 0
  // simulation
  private simIndex = 0
  private simPlaying = true
  private simProgress = 0

  constructor(
    private readonly host: BaseScriptComponent,
    private readonly baseUrl: string,
    private readonly key: string,
  ) {
    this.baseUrl = (baseUrl || "").trim().replace(/\/+$/, "")
    this.simulated = this.baseUrl.length === 0
    print(`${TAG} bridge: ${this.simulated ? "SIMULATED (no Base Url set)" : this.baseUrl}, room ${Config.ROOM_CODE}`)
  }

  get online(): boolean {
    return this.simulated || (this.lastOkAt >= 0 && this.clock - this.lastOkAt < Config.OFFLINE_AFTER_S)
  }

  /** Call once a frame. */
  update(dt: number): void {
    this.clock += dt
    if (this.simulated) {
      if (this.simPlaying) this.simProgress += dt * 1000
      if (this.now === null) this.publishSim()
      return
    }
    this.pollIn -= dt
    if (this.pollIn <= 0 && !this.polling) {
      this.pollIn = Config.NOW_PLAYING_POLL_S
      this.poll()
    }
  }

  /** Sends a command; resolves with the bridge's cmdResult (status "error" on timeout or no connection). */
  send(type: CmdType, extra: {airdropName?: string; trackUrl?: string} = {}): Promise<CmdResult> {
    const id = `${Date.now().toString(36)}-${++this.counter}`
    const cmd = {id, type, sentAtMs: Date.now(), ...extra}
    this.lastCmd = `${type}${extra.airdropName ? " -> " + extra.airdropName : ""}`
    this.lastResult = "..."
    print(`${TAG} cmd ${type} #${id}${extra.airdropName ? " to " + extra.airdropName : ""}`)
    const done = (r: CmdResult) => {
      this.lastResult = `${r.status}${r.detail ? ": " + r.detail : ""}`
      print(`${TAG} cmdResult ${type} #${id}: ${this.lastResult}`)
      return r
    }
    if (this.simulated) return this.simulate(cmd).then(done)
    const seconds = type === "airdrop" ? Config.SEND_TIMEOUT_S : Config.CMD_TIMEOUT_S
    const t0 = this.clock
    return this.request("POST", "/md/cmd", seconds, cmd).then((got) => {
      if (got.ok && got.body && typeof got.body.status === "string") {
        this.lastOkAt = this.clock
        this.pollIn = 0.15 // the song or play state just changed: ask soon
        return done(got.body as CmdResult)
      }
      return done({id, status: "error", detail: got.error || `no answer in ${(this.clock - t0).toFixed(0)} s`})
    })
  }

  private poll(): void {
    this.polling = true
    const t0 = Date.now()
    this.request("GET", "/md/nowPlaying", Config.GET_TIMEOUT_S).then((got) => {
      this.polling = false
      if (!got.ok || !got.body) {
        this.lastError = got.error || "no answer"
        return
      }
      this.rttMs = Date.now() - t0
      this.lastOkAt = this.clock
      this.lastError = got.body.error ? String(got.body.error) : ""
      this.take(got.body as NowPlaying)
    })
  }

  private take(np: NowPlaying): void {
    const before = this.now
    this.now = np
    if (!before || before.trackUrl !== np.trackUrl || before.isPlaying !== np.isPlaying || before.artworkUrl !== np.artworkUrl) {
      print(`${TAG} nowPlaying: ${np.title} - ${np.artist} (${np.isPlaying ? "playing" : "paused"})`)
      this.onNowPlaying(np)
    }
  }

  /** Never rejects: {ok, body} or {ok:false, error}. */
  private request(method: "GET" | "POST", path: string, seconds: number, body?: object): Promise<{ok: boolean; body?: any; error?: string}> {
    return new Promise((resolve) => {
      let settled = false
      const timer = this.host.createEvent("DelayedCallbackEvent")
      const finish = (r: {ok: boolean; body?: any; error?: string}) => {
        if (settled) return
        settled = true
        this.host.removeEvent(timer)
        resolve(r)
      }
      timer.bind(() => {
        if (settled) return
        settled = true
        resolve({ok: false, error: `no answer in ${seconds} s`})
      })
      timer.reset(seconds)
      try {
        const headers = {"Content-Type": "application/json", "X-Bridge-Key": this.key}
        // fetch refuses a request whose body is undefined, so a GET has none.
        const init = body ? {method, headers, body: JSON.stringify(body)} : {method, headers}
        this.internet
          .fetch(`${this.baseUrl}${path}`, init)
          .then(async (response) => {
            const text = await response.text()
            if (response.status === 401) return finish({ok: false, error: "wrong Bridge Key"})
            try {
              finish({ok: response.status === 200, body: JSON.parse(text), error: `HTTP ${response.status}`})
            } catch {
              finish({ok: false, error: `HTTP ${response.status} (not JSON: is the Base Url the bridge?)`})
            }
          })
          .catch((e) => finish({ok: false, error: `can't reach the bridge: ${e}`}))
      } catch (e) {
        finish({ok: false, error: `can't reach the bridge: ${e}`})
      }
    })
  }

  // ---- simulation ----------------------------------------------------------

  private publishSim(): void {
    const s = SIM_SONGS[this.simIndex]
    this.take({
      title: s.title,
      artist: s.artist,
      artworkUrl: "",
      trackUrl: `https://open.spotify.com/track/simulated${this.simIndex}`,
      progressMs: Math.floor(this.simProgress),
      durationMs: 200000,
      isPlaying: this.simPlaying,
      localArt: this.simIndex,
    })
  }

  private simulate(cmd: {id: string; type: CmdType; airdropName?: string}): Promise<CmdResult> {
    return new Promise((resolve) => {
      const wait = this.host.createEvent("DelayedCallbackEvent")
      wait.bind(() => {
        if (cmd.type === "pause") this.simPlaying = false
        if (cmd.type === "resume") this.simPlaying = true
        if (cmd.type === "next") {
          this.simIndex = (this.simIndex + 1) % SIM_SONGS.length
          this.simProgress = 0
          this.simPlaying = true
        }
        this.publishSim()
        resolve({
          id: cmd.id,
          status: cmd.type === "airdrop" ? "sent" : "ok",
          detail: cmd.type === "airdrop" ? `simulated AirDrop to ${cmd.airdropName || "?"}` : "simulated",
        })
      })
      wait.reset(cmd.type === "airdrop" ? 1.2 : 0.25)
    })
  }
}
