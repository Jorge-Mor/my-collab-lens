/**
 * The cover's sounds, under the music.
 *
 * A hand coming onto the cover: a faint airy tick. The pinch: a soft click and the
 * pieces rustling up off it. While the pieces are carried (on a pinch, or on a fist
 * taking the cover in or letting it out), a quiet glitter under them, and air
 * rushing past that grows with the hand's speed and dies away when it holds still.
 * Let go: the room opening (a rising whoosh, a bloom, sparkle), or the pieces flying
 * home and settling. The room pinched shut: a long falling whoosh and a soft landing.
 * A bee caught: a small pop.
 *
 * Head-locked stereo. The one-shots answer the hand, so they play with low latency;
 * the two carry loops keep the lower-power default. The sounds are made by
 * tempAssetGen/gen_sfx_cover.js into Assets/GeneratedSFX. One that is missing only
 * goes quiet: the cover works the same without it.
 */

const LOG_TAG = "[CoverSounds]"

// How loud each sound plays (0..1), under a song at full volume.
const HOVER_VOLUME = 0.25
const PINCH_VOLUME = 0.9
const OPEN_VOLUME = 0.7
const RETURN_VOLUME = 0.8
const CLOSE_VOLUME = 0.7
const BEE_VOLUME = 0.5
// The glitter under carried pieces, whatever the hand does.
const GLITTER_VOLUME = 0.2
// The air rushing past: silent below AIR_SLOW cm/s, full from AIR_FAST cm/s.
const AIR_VOLUME = 0.55
const AIR_SLOW = 6
const AIR_FAST = 90
// 1/s: how fast the loops follow the hand speeding up, and fall back as it slows or lets go.
const RISE_RATE = 14
const FALL_RATE = 5
// Below this the loops are stopped, not left playing at nothing.
const SILENT = 0.004
// A hover sound at most this often (s): a hand at the cover's edge would otherwise chatter.
const HOVER_GAP_S = 0.5

export class CoverSounds {
  private readonly hoverSound: AudioComponent | null
  private readonly pinchSound: AudioComponent | null
  private readonly openSound: AudioComponent | null
  private readonly returnSound: AudioComponent | null
  private readonly closeSound: AudioComponent | null
  private readonly beeSound: AudioComponent | null
  private readonly glitter: AudioComponent | null
  private readonly air: AudioComponent | null

  private clock = 0
  private hoverAt = -HOVER_GAP_S
  private lastPos: vec3 | null = null
  private glitterLevel = 0
  private airLevel = 0
  private looping = false
  private airPeak = 0 // the loudest the air got in this carry, for the log

  /** Builds the players under `parent`. Call from OnStartEvent: playback modes are set here. */
  constructor(parent: SceneObject) {
    const holder = global.scene.createSceneObject("CoverSounds")
    holder.setParent(parent)
    // Each path written out whole: Lens Studio only finds (and ships) an asset whose
    // requireAsset path is a plain string.
    this.hoverSound = player(holder, "CoverHover", true, () => requireAsset("../../GeneratedSFX/CoverHover.wav"))
    this.pinchSound = player(holder, "CoverPinch", true, () => requireAsset("../../GeneratedSFX/CoverPinch.wav"))
    this.openSound = player(holder, "CoverOpen", true, () => requireAsset("../../GeneratedSFX/CoverOpen.wav"))
    this.returnSound = player(holder, "CoverReturn", true, () => requireAsset("../../GeneratedSFX/CoverReturn.wav"))
    this.closeSound = player(holder, "CoverClose", true, () => requireAsset("../../GeneratedSFX/CoverClose.wav"))
    this.beeSound = player(holder, "BeeCatch", true, () => requireAsset("../../GeneratedSFX/BeeCatch.wav"))
    this.glitter = player(holder, "CoverCarryGlitter", false, () =>
      requireAsset("../../GeneratedSFX/CoverCarryGlitter.wav"),
    )
    this.air = player(holder, "CoverCarryAir", false, () => requireAsset("../../GeneratedSFX/CoverCarryAir.wav"))
  }

  /** A hand came onto the cover where a pinch would take it. */
  hover(): void {
    if (this.clock - this.hoverAt < HOVER_GAP_S) {
      return
    }
    this.hoverAt = this.clock
    play(this.hoverSound, HOVER_VOLUME)
  }

  /** The cover's interaction moved on to the stage named `stage`. */
  enter(stage: string): void {
    switch (stage) {
      case "Carrying":
      case "TakingIn":
      case "LettingOut":
        play(this.pinchSound, PINCH_VOLUME)
        break
      case "Opening":
        play(this.openSound, OPEN_VOLUME)
        break
      case "Returning":
      case "IntoGlasses":
        play(this.returnSound, RETURN_VOLUME)
        break
      case "Closing":
        play(this.closeSound, CLOSE_VOLUME)
        break
    }
  }

  /** A bee was caught between the fingers. */
  beeCaught(): void {
    play(this.beeSound, BEE_VOLUME)
  }

  /** Each frame: where the carried pieces are, or null while nothing is carried. */
  update(dt: number, carried: vec3 | null): void {
    this.clock += dt
    let speed = 0
    if (carried !== null && this.lastPos !== null && dt > 0) {
      speed = carried.distance(this.lastPos) / dt
    }
    this.lastPos = carried
    const fast = Math.min(1, Math.max(0, (speed - AIR_SLOW) / (AIR_FAST - AIR_SLOW)))
    this.glitterLevel = follow(this.glitterLevel, carried !== null ? GLITTER_VOLUME : 0, dt)
    this.airLevel = follow(this.airLevel, carried !== null ? AIR_VOLUME * Math.sqrt(fast) : 0, dt)
    if (carried !== null) {
      this.airPeak = Math.max(this.airPeak, this.airLevel)
    } else if (this.airPeak > 0) {
      print(`${LOG_TAG} Carry over: the air got to ${this.airPeak.toFixed(2)} of ${AIR_VOLUME}`)
      this.airPeak = 0
    }

    const heard = carried !== null || this.glitterLevel > SILENT || this.airLevel > SILENT
    if (heard && !this.looping) {
      this.looping = true
      loop(this.glitter)
      loop(this.air)
    } else if (!heard && this.looping) {
      this.looping = false
      stop(this.glitter)
      stop(this.air)
    }
    if (this.looping) {
      setVolume(this.glitter, this.glitterLevel)
      setVolume(this.air, this.airLevel)
    }
  }
}

/** An AudioComponent on `holder` playing the sound `name` that `load` finds, or null if it is missing. */
function player(holder: SceneObject, name: string, quick: boolean, load: () => Asset): AudioComponent | null {
  try {
    const track = load() as AudioTrackAsset
    const audio = holder.createComponent("Component.AudioComponent")
    audio.audioTrack = track
    audio.volume = 0
    // Playback modes are Specs' own: Lens Studio's Preview has none.
    const modes = Audio.PlaybackMode as typeof Audio.PlaybackMode | undefined
    if (quick && modes !== undefined) {
      audio.playbackMode = modes.LowLatency
    }
    return audio
  } catch (e) {
    print(`${LOG_TAG} No sound "${name}": ${e}`)
    return null
  }
}

function play(audio: AudioComponent | null, volume: number): void {
  if (audio === null) {
    return
  }
  if (audio.isPlaying()) {
    audio.stop(false)
  }
  audio.volume = volume
  audio.play(1)
}

function loop(audio: AudioComponent | null): void {
  if (audio !== null) {
    audio.volume = 0
    audio.play(-1)
  }
}

function stop(audio: AudioComponent | null): void {
  if (audio !== null && audio.isPlaying()) {
    audio.stop(false)
  }
}

function setVolume(audio: AudioComponent | null, volume: number): void {
  if (audio !== null) {
    audio.volume = volume
  }
}

/** `level` moved toward `target`: quickly up, more slowly down. */
function follow(level: number, target: number, dt: number): number {
  const rate = target > level ? RISE_RATE : FALL_RATE
  return level + (target - level) * (1 - Math.exp(-rate * dt))
}
