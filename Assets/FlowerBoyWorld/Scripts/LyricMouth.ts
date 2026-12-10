/**
 * How open Tyler's mouth is, moment to moment, sung to the lyrics of what is playing.
 *
 * What is playing, and how far into it, comes from the Spotify bridge (the same one the
 * Lens plays through). The words, each line with the time it is sung, come from LRCLIB
 * (lrclib.net, free synced lyrics, no key). Within a line the mouth opens once for each
 * syllable, spread over the time the line is sung; between lines and in instrumental
 * parts it is closed. A song with no synced lyrics still gets a mouth that moves in
 * phrases while it plays, so he is never frozen while the music is on.
 *
 * The bridge can take seconds to answer on the glasses: the song's position is taken as
 * of half way through the request, then run on by the Lens's own clock between polls.
 */
import type {SpotifyClient, NowPlaying} from "../../Spotify/Scripts/SpotifyClient"

const LOG_TAG = "[LyricMouth]"
const POLL_S = 5
const LRCLIB = "https://lrclib.net/api"
const SYLLABLE_S = 0.26 // a sung syllable, at most: lines sung faster than their gap leave a rest
const LINE_LEAD_S = 0.05

type Line = {at: number; syllables: number; until: number}

export class LyricMouth {
  private readonly internet: InternetModule = require("LensStudio:InternetModule")
  private bridge: SpotifyClient | null = null
  private clock = 0
  private pollIn = 0
  private polling = false
  private playing = false
  private songAt = 0 // seconds into the song, as of `songClock`
  private songClock = 0
  private songKey = ""
  private lines: Line[] | null = null // null: none found (yet)

  setBridge(bridge: SpotifyClient | null): void {
    this.bridge = bridge
  }

  /** 0 closed to 1 wide, now. `active`: the world is showing, so the song is worth following. */
  update(dt: number, active: boolean): number {
    this.clock += dt
    if (!active || !this.bridge) return 0
    this.pollIn -= dt
    if (this.pollIn <= 0 && !this.polling) {
      this.pollIn = POLL_S
      this.poll()
    }
    if (!this.playing) return 0
    const t = this.songAt + (this.clock - this.songClock)
    return this.lines ? this.sung(t) : this.phrases(t)
  }

  private async poll(): Promise<void> {
    const bridge = this.bridge
    if (!bridge) return
    this.polling = true
    const asked = this.clock
    try {
      const res = await bridge.nowPlaying()
      if (!res.ok) return
      const now = res as NowPlaying
      this.playing = now.playing
      this.songAt = now.progressMs / 1000
      this.songClock = (asked + this.clock) / 2
      const track = now.track
      if (!track) return
      const key = `${track.name}|${track.artists}`
      if (key !== this.songKey) {
        this.songKey = key
        this.lines = null
        this.fetchLyrics(track.name, track.artists, track.album, track.durationMs / 1000, key)
      }
    } catch (e) {
      print(`${LOG_TAG} Now playing failed: ${e}`)
    } finally {
      this.polling = false
    }
  }

  private async fetchLyrics(title: string, artists: string, album: string, seconds: number, key: string): Promise<void> {
    const artist = artists.split(",")[0].trim()
    const q = (s: string) => encodeURIComponent(s)
    let synced: string | null = null
    try {
      const exact = await this.internet.fetch(
        `${LRCLIB}/get?track_name=${q(title)}&artist_name=${q(artist)}&album_name=${q(album)}&duration=${Math.round(seconds)}`,
      )
      if (exact.status === 200) synced = ((await exact.json()) as any).syncedLyrics ?? null
      if (!synced) {
        const search = await this.internet.fetch(`${LRCLIB}/search?track_name=${q(title)}&artist_name=${q(artist)}`)
        if (search.status === 200) {
          const hits = (await search.json()) as any[]
          const hit = hits.find((h) => h && h.syncedLyrics)
          synced = hit ? hit.syncedLyrics : null
        }
      }
    } catch (e) {
      print(`${LOG_TAG} Lyrics lookup failed: ${e}`)
    }
    if (key !== this.songKey) return // the song changed meanwhile
    this.lines = synced ? parseLrc(synced) : null
    print(
      `${LOG_TAG} ${title} by ${artist}: ` +
        (this.lines ? `${this.lines.length} lyric lines` : "no synced lyrics, the mouth moves in phrases"),
    )
  }

  /** The mouth for a song with lyrics: a syllable at a time through each line, shut between. */
  private sung(t: number): number {
    const lines = this.lines!
    let lo = 0
    let hi = lines.length - 1
    let i = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (lines[mid].at <= t + LINE_LEAD_S) {
        i = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    if (i < 0) return 0
    const line = lines[i]
    if (line.syllables === 0) return 0
    const span = Math.min(line.until - line.at - 0.15, line.syllables * SYLLABLE_S)
    const into = t + LINE_LEAD_S - line.at
    if (span <= 0 || into < 0 || into > span) return 0
    const pos = (into / span) * line.syllables
    const k = Math.floor(pos)
    const open = Math.sin(Math.PI * (pos - k))
    return open * (0.55 + 0.45 * hash(i * 31 + k))
  }

  /** No lyrics found: phrases of a few seconds with short rests, syllables about four a second. */
  private phrases(t: number): number {
    const phrase = Math.floor(t / 3.2)
    const within = t - phrase * 3.2
    if (within > 2.4 || hash(phrase) < 0.2) return 0
    const pos = within * 4
    const open = Math.sin(Math.PI * (pos - Math.floor(pos)))
    return open * (0.5 + 0.5 * hash(phrase * 17 + Math.floor(pos)))
  }
}

/** "[mm:ss.xx] words" lines, in order, each with its syllables and when the next starts. */
function parseLrc(text: string): Line[] {
  const out: {at: number; words: string}[] = []
  for (const raw of text.split("\n")) {
    const stamps = raw.match(/\[(\d+):(\d+(?:\.\d+)?)\]/g)
    if (!stamps) continue
    const words = raw.replace(/\[[^\]]*\]/g, "").trim()
    for (const s of stamps) {
      const m = s.match(/\[(\d+):(\d+(?:\.\d+)?)\]/)!
      out.push({at: parseInt(m[1], 10) * 60 + parseFloat(m[2]), words})
    }
  }
  out.sort((a, b) => a.at - b.at)
  return out.map((l, i) => ({
    at: l.at,
    syllables: syllables(l.words),
    until: i + 1 < out.length ? out[i + 1].at : l.at + 6,
  }))
}

/** About how many syllables are sung: vowel groups in each word, at least one a word. */
function syllables(words: string): number {
  let n = 0
  for (const w of words.toLowerCase().split(/[^a-z']+/)) {
    if (!w) continue
    const groups = w.replace(/e$/, "").match(/[aeiouy]+/g)
    n += Math.max(1, groups ? groups.length : 0)
  }
  return n
}

function hash(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}
