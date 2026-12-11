/**
 * Inside the Track: pull the album cover off the phone and step into it.
 *
 * Ready      the cover of what Spotify is playing floats in front of the wearer.
 *            When the song source is tracking the album's picture on a real phone,
 *            the cover rides on that picture instead, at its size: it is pulled off
 *            the phone.
 * Carrying   pinch it: the picture lifts off as a cloud of its own pieces and
 *            follows the hand.
 * Opening    open the fingers: the cloud bursts into the room and thins away, and
 *            the cover grows from that spot into a portal: a soft-edged oval window
 *            standing in front of the wearer (Portal), with the picture in depth
 *            behind it. Nothing is built around the wearer: the room stays the room.
 *            The music starts.
 *            For an album another script has a whole world for (offerWorld), that
 *            world starts behind the window once the picture has grown, and the
 *            picture thins away to show it: the world is seen through the portal.
 * Inside     the portal stays where it was dropped. A new track re-skins it. On the
 *            Flower Boy cover, its bees fly out of the portal and round the wearer.
 *            Pinch a bee and it stays in the pinch; the others follow it for as long
 *            as the pinch is held (CoverBees).
 * Closing    pinch the empty cover: everything flies back, and the music goes back
 *            to how it was.
 *            Or pinch the picture itself, pointing at it or with the fingers over
 *            it: it comes off as its cloud of pieces again (Carrying). Let go at
 *            once, or over the cover (on the phone when one is tracked), and it
 *            goes back on the cover (Returning) and the music stops. Carried
 *            anywhere else and let go, the room opens again, there.
 * Returning  a pinch that is lost, or let go where it began, sends the cloud home
 *            instead of opening anything. A take-in that is dropped sends the pieces
 *            back to the cover out in the world the same way.
 *
 * Two hand gestures reach past the card (HandReach), to a cover out in the world:
 *
 * TakingIn    make a fist at a cover out in the world (a phone across the room) and
 *             draw it to the eyes: that cover's pieces follow the fist. Meanwhile the
 *             source names the song and Spotify finds it.
 * IntoGlasses the pieces fly into the glasses and are gone; then Ready. Once the song
 *             is found it plays on the wearer's Spotify and the card shows its album.
 * LettingOut  make a fist in front of the eyes and push it out: the picture comes out
 *             of the glasses as a cloud on the fist. Open the hand at arm's length and
 *             the room opens from there (Opening, as from the card). Open it too soon
 *             and the pieces go back into the glasses (IntoGlasses).
 *
 * The room is never parented to the hand, the head or the cover: once dropped, it
 * stays put. The cover, its hint and the playback controls are the stand-in for the
 * phone, so they keep within the wearer's reach.
 *
 * Nothing has to be wired in the scene. A scene sync can clear a script's inputs, so
 * whatever is not set is found in the scene or loaded from this folder when the Lens
 * starts. This script shows the cover itself, so it switches off the other things in
 * the scene that would show it or move it (takeOver). Disable this script's object
 * to have them back.
 */
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {Interactor, InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import type {InteractorEvent} from "InteractionKit.lspkg/Core/Interactor/InteractorEvent"
import {IK} from "InteractionKit.lspkg/IK"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"
import {AlbumArtSpatializer} from "../../Spotify/Scripts/AlbumArtSpatializer"
import {SpotifyController} from "../../Spotify/Scripts/SpotifyController"
import {SpotifyPanel} from "../../Spotify/Scripts/SpotifyPanel"
import {CoverDust, DustFrame, DustPlace} from "./CoverDust"
import {BeeFrame, CoverBees} from "./CoverBees"
import {CoverFrame} from "./CoverFrame"
import {CoverLabel} from "./CoverLabel"
import {CoverParticleTransition} from "./CoverParticleTransition"
import {HandReach, isFist, Reach, ReachEnd} from "./HandReach"
import {handFor, pinchPoint, tipsOf} from "./PinchPoint"
import {Portal, PORTAL_INSIDE, PORTAL_OVER} from "./Portal"
import {CardSpot, CoverSpot, findSong, SongAnswer, SongSource} from "./SongSource"
import {SpatialImageImmersion} from "./SpatialImageImmersion"
import {StandInCover} from "./StandInCover"
import {BeeKit} from "../../FlowerBoyWorld/Scripts/RealBees"

enum Stage {
  Ready = "Ready",
  Carrying = "Carrying",
  Returning = "Returning",
  Opening = "Opening",
  Inside = "Inside",
  Closing = "Closing",
  TakingIn = "TakingIn",
  IntoGlasses = "IntoGlasses",
  LettingOut = "LettingOut",
}

/** The part of Snap's Spatial Image component this script uses. */
interface SpatialImageComponent extends ScriptComponent {
  readonly material: Material
  /** The picture's height in the component's own units, as the scene sets it. */
  readonly frameHeight: number
  setImage(image: Texture): void
  setFrameOffset(offset: number): void
  onLoaded: {add(callback: (status: number) => void): void}
  /**
   * Fires when a request is made. Its argument hands over a check for that request:
   * false while it waits its turn, and once it was refused.
   */
  onLoadingStart: {add(callback: (give: (take: (underWay: () => boolean) => void) => void) => void): void}
}

const LOG_TAG = "[InsideTheTrack]"

// The cover, in cm, relative to the wearer's head.
const CARD_SIZE = 14
const CARD_DISTANCE = 45
const CARD_BELOW_EYE = 8
// While the room is open the cover waits lower: its hint and its top edge stay at
// the bottom of the view, to pinch or click, and the rest is a glance down.
const CARD_BELOW_EYE_INSIDE = 18
const HOVER_SCALE = 1.05
// What is left on the phone while the picture is out.
const GHOST_GLOW = 0.2
const GLOW_RATE = 5 // 1/s

// The controls ride under the cover, shrunk to fit the view at arm's length.
const CONTROLS_DROP = 14
const CONTROLS_SCALE = 0.55
// A pinch with the fingers this near the row of controls is a press on one of them, not a pull
// on the cover: half the row's width and height (five buttons, grown), and its depth, in cm.
const CONTROLS_HALF_WIDTH = 10
const CONTROLS_HALF_HEIGHT = 4.5
const CONTROLS_DEPTH = 7

// The cover re-places itself when the wearer has left it behind for this long.
const STRAY_FAR = 90
const STRAY_NEAR = 22
const STRAY_ANGLE_DEG = 50
const STRAY_PATIENCE_S = 1.2
const GLIDE_S = 0.6

const CARRY_FOLLOW_RATE = 20 // 1/s, the cloud's catch-up toward the pinch point
// Let go with the hand less than this far from where it pinched, and the picture
// goes back on the cover: a tap, wherever on the cover or from however far, opens nothing.
const MIN_PULL = 7
// A trigger or hand that stays lost this long while carrying is a cancel, not a release.
const LOST_TRIGGER_GRACE_S = 0.3
const LOST_HAND_GRACE_S = 0.5

// The pinch peels the cover: the dots nearest the fingers leave first, the rest follow
// over PEEL_S, each taking LIFT_S to reach the hand.
const LIFT_S = 0.5
const PEEL_S = 0.45
const RETURN_S = 0.5
const RETURN_STAGGER_S = 0.15
// Let go, the dots burst out of the hand like sparks and go out, as the picture grows.
const BURST_S = 1.8
const BURST_STAGGER_S = 0.15
const HERO_DELAY_S = 0.15
const HERO_GROW_S = 2.4
const OPEN_S = 2.8
const CLOSE_HERO_S = 0.9
const CLOSE_DUST_S = 1.0
const CLOSE_STAGGER_S = 0.35
const CLOSE_S = 1.4
// On opening, the sparks dim from this far into Opening, over this long.
const DUST_THIN_AT_S = 1.0
const DUST_THIN_S = 0.9

// Handing over to a whole world (offerWorld). The picture grows into the portal as
// always. Once it is there the world starts behind the window, and from that same
// moment the picture thins away: what the world does as it starts (its flowers
// rising) is seen through the picture. On the way back the picture comes back in
// the window before the world goes and it shrinks onto the cover.
const WORLD_AT_S = 1.5
const WORLD_THIN_S = 1.1
const WORLD_BACK_S = 0.4

// The spatial cover is 100 cm tall at scale 1 (its Frame Height), so its scale is its size in metres.
const HERO_UNIT = 100
const HERO_BELOW_EYE = 4
const HERO_HIDDEN_SCALE = 0.001
const CAPTION_NEARER = 30
const CAPTION_RISE = 0.2 // of its distance: about 11 degrees above the eye line
const CAPTION_FADE_AT_S = 1.6
const CAPTION_FADE_S = 0.8

// The bees leave the picture once it has grown most of the way. There are enough of
// them that one or two are in the glasses' narrow view wherever the wearer looks.
const BEES_AT_S = 1.2
const BEE_COUNT = 20

const POLL_S = 4
// The request that starts the music can get lost on a busy network. While Spotify still says
// "paused" this long after play was pressed, it is pressed again, this many times at most.
const PLAY_AGAIN_S = 4
const PLAY_TRIES = 3
// Wait this long for Spotify's cover before giving the bundled one its depth.
const FIRST_COVER_WAIT_S = 3
// Depth usually arrives in about ten seconds, and the service refuses a request now
// and then. A request that is not under way for this long, or unanswered for longer,
// is made again. One made while an earlier cover may still be in the works waits
// its turn behind it, so it is given longer.
const DEPTH_STALL_S = 3
const DEPTH_STALL_BUSY_S = 15
const DEPTH_PATIENCE_S = 30
const DEPTH_RETRIES = 4

const HINT_READY = "Pinch the cover and pull it out"
const HINT_CARRYING = "Open your fingers to let it out"
const HINT_INSIDE = "Pinch here to put it back"
const SAY_BEES = "Pinch a bee to catch it"
const SAY_BEE_CAUGHT = "Move it slowly: the others follow"

// A pinch in the air. The cover to pull is on a phone in the wearer's other hand,
// and where the glasses think that phone is, is never sure. So while a cover waits,
// a pinch anywhere before the wearer takes it, and its pieces rise from between the
// fingers: off the phone under them. This needs the hand only, not the phone.
const AIR_NEAR = 12 // cm from the eyes: nearer is a hand at the face
const AIR_FAR = 75 // an arm's length
const AIR_CONE = 0.7 // cosine: within about 45 degrees of where the wearer looks
// Held this long before it counts. By then a hand that was closing into a fist is a
// fist, and a pinch on the card itself has been taken by the card (onPinch).
const AIR_HOLD_S = 0.25
const AIR_OPEN_S = 0.12 // and open this long to count as letting go
const AIR_COVER_SIZE = 6.5 // cm: the pieces start as a cover of this size, about a cover on a phone
const AIR_ON_CARD = 0.75 // of the card's size: a pinch this near its middle takes the pieces from the card itself

/** A cover's place: where the loose pieces lie as its picture. */
type Home = {position: vec3; right: vec3; up: vec3; size: number}

// The cover riding on a phone the song source is tracking (SongSource.cardAt).
const HINT_PHONE = "Pinch the cover and pull it off your phone"
// The cover takes this long to get onto the phone when it first rides there. After
// that it is where the song source says, with nothing in between: the source has
// already steadied the pose, and following it again would make the cover trail.
const PHONE_SETTLE_S = 0.2
const PHONE_SIZE_RATE = 8 // 1/s: the cover shrinking to the phone's picture, and growing back
// The frame rate is written to the log this often, and at each change of stage.
const FRAME_LOG_S = 5
// The picture drops out of sight for a moment whenever the phone moves. Not seen
// for this long, the phone is gone, and the cover goes back before the wearer.
const PHONE_LOST_S = 0.8
// On a phone the cover is small, and how far away the phone is is only as good as
// the guess at its picture's size. Its collider is wider and much deeper there, so
// a pinch at the real phone still finds it.
const PHONE_PINCH_WIDE = 1.3 // times the card
const PHONE_PINCH_DEEP = 14 // cm
const CARD_THICK = 3 // cm: its collider before the wearer
// The label (song and hint, on glass) stands above the cover's frame: this far above the
// card's top edge, in the card's own cm, plus a fixed gap. The reach hint, two lines,
// stands this far above the label's top.
const LABEL_RISE = 1.1
const LABEL_GAP = 0.3
const REACH_ABOVE = 2

// Putting the picture back by hand. While the room is open its picture can be
// pinched: where it stands, by a hand pointing at it or the mouse (PictureGrip), or
// in the air with the fingers over it as the wearer sees it. It comes off as its
// cloud of pieces. Let go where it was pinched, or over the cover (on the phone,
// when one is tracked), it goes back on the cover and the room is closed; carried
// anywhere else, the room opens again there. How far away the phone is, is a guess,
// so "over" is judged as the wearer sees it: near the line from the eye to the
// cover, and not much nearer or further than it.
const PUT_BACK_WIDE = 8 // cm off that line
const PUT_BACK_DEEP = 16 // cm nearer or further than the cover
const PICTURE_THICK = 4 // cm: the picture's collider, at the picture's full size
const HINT_PUT_PHONE = "Let go over your phone to put it back"
const HINT_PUT_COVER = "Let go here to put it back"
const REACH_PUT_BACK = "Or pinch the picture to put it back,\nor carry it somewhere else"
// Among bees a pinch out there is for a bee first, and may miss it: there the picture
// only comes off once the pinch has pulled it MIN_PULL, and a pinch that lets go
// before that changes nothing.
const REACH_PULL_BACK = "Or pinch the picture and pull:\ncarry it back to put it away"

// Taking a song in from the world and letting it out again. The gestures themselves,
// with their distances and times, are in HandReach.
// The pieces go into the glasses, and come out of them, at this point before the eyes.
const GLASSES_AHEAD = 6 // cm
const GLASSES_BELOW = 2
// The pieces fly from a cover across the room to the fist: a longer trip than off the card.
const TAKE_LIFT_S = 0.7
const INTO_GLASSES_S = 0.5
const INTO_GLASSES_STAGGER_S = 0.2
// For a while after a take-in, Spotify may still report the song before it: its cover
// does not replace the one just taken.
const TAKEN_COVER_HOLD_S = 8
// A song not named this long after the grab is given up.
const SONG_PATIENCE_S = 15
const SAY_S = 4

const HINT_TAKING = "Bring it all the way to your eyes"
const HINT_LETTING = "Push it out, then open your hand"
const REACH_TAKE = "Or make a fist at a cover you see\nand pull it to your eyes"
const REACH_LET = "Make a fist in front of your eyes\nand push it out"
const REACH_FINDING = "Finding the song..."
const TAKE_IN_DROPPED: Record<ReachEnd, string> = {
  [ReachEnd.Done]: "",
  [ReachEnd.Opened]: "Keep your fist closed to your eyes",
  [ReachEnd.Lost]: "Keep your hand in view",
  [ReachEnd.Slow]: "Pull it to your eyes in one move",
}
const LET_OUT_DROPPED: Record<ReachEnd, string> = {
  [ReachEnd.Done]: "",
  [ReachEnd.Opened]: "Push it out further, then open your hand",
  [ReachEnd.Lost]: "Keep your hand in view",
  [ReachEnd.Slow]: "Push it out in one move",
}

@component
export class InsideTheTrackInteraction extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("Unlit material with a base texture; the cover, its dust and the portal are copies of it. Not set: CoverUnlit, from this folder.")
  coverMaterial: Material

  @input
  @allowUndefined
  @hint("Shown until Spotify answers, and whenever nothing is playing. Not set: the Spotify folder's AlbumCover.")
  fallbackCover: Texture

  @input
  @allowUndefined
  @hint("Reports what is playing and starts the music. Not set: the SpotifyController in the scene. Without one the bundled cover is used.")
  spotify: SpotifyController

  @input
  @allowUndefined
  @hint("Snap's Spatial Image component. Not set: the one in the scene. Without one the cover stays flat.")
  spatialImage: ScriptComponent

  @input
  @allowUndefined
  @hint("Stays under the cover, within reach. Not set: the SpotifyPanel in the scene.")
  controls: SceneObject

  @input
  @hint("Height of the picture the portal opens on, in cm. The window is a little smaller.")
  portalHeight: number = 100

  @input
  @hint("How far in front of the wearer the portal stands, in cm. With its height, this is how much of the view it takes.")
  portalDistance: number = 180

  @input
  @hint("The cover breaks into this many dots of light per side.")
  tilesPerSide: number = 32

  @input
  @allowUndefined
  @hint("The bees cut out of the Flower Boy cover, side by side. Not set: FlowerBoyBees, from this folder.")
  beeSprites: Texture

  @input
  @hint("The bees fly for this album, and for the bundled cover, which is its cover.")
  beeAlbum: string = "Flower Boy"

  @input
  @hint("The bees are Bo's realistic RealBee model, with beating wings. Tick this to have the bees painted on the cover back.")
  paintedBees: boolean = false

  @input
  @hint("The bees: the twenty that fly out of the Flower Boy portal, and the ones in its field. Untick to leave them all out, to see what they cost the glasses")
  showBees: boolean = true

  @input
  @hint("How solid the cover is drawn while it sits on the phone: 0.7 is 70 %, 1 is whole. Off the phone it is always whole")
  coverOpacityOnPhone: number = 0.7

  @input
  @hint("Shows the frame rate in the view, once a second: for finding what costs the glasses their time. It is written to the log every few seconds either way. Untick it for a Lens to show")
  showFrameRate: boolean = false

  @input
  @allowUndefined
  @hint("A cover across the room, to grab with a fist (StandInCover). Not set: the one in the scene, or a new one.")
  standInCover: StandInCover

  private internetModule: InternetModule = require("LensStudio:InternetModule")
  private remoteMediaModule: RemoteMediaModule = require("LensStudio:RemoteMediaModule")

  private camT: Transform
  private deck: SceneObject
  private deckT: Transform
  private card: SceneObject
  private cardInteractable: Interactable
  private cardCollider: ColliderComponent
  private cardMat: Material
  private frame: CoverFrame // the Specs glass the cover sits in
  private label: CoverLabel // the song and the hint, on glass above the cover
  private dustMat: Material
  private heroMat: Material
  private portal: Portal
  private hint: Text
  private dust: CoverDust
  private hero: SceneObject
  private heroT: Transform
  private heroFlat: SceneObject
  private heroVisual: RenderMeshVisual
  private pictureInteractable: Interactable // on the picture where it stands, while the room is open: to pick it up
  private pictureCollider: ColliderComponent
  private dustVisual: RenderMeshVisual
  private spatialT: Transform | null = null
  private spatial: SpatialImageComponent | null = null
  private caption: Text
  private captionT: Transform

  private stage = Stage.Ready
  private stageTime = 0
  private hovered = false
  private hoverer: Interactor | null = null // what hovers the card, for the glass's streak of light
  private cardGlow = 1
  private cardSolid = 1 // how solid the card is drawn: less while it sits on a phone
  private shownGlow = -1
  private shownSolid = -1
  private wholeBlend: BlendMode // how the card's material blends and writes depth as it was made: put back when it is whole
  private wholeDepthWrite = true

  private grabId = 0
  private grabber: Interactor | null = null
  private grabDistance = CARD_DISTANCE
  private carryPos = vec3.zero()
  private pinchedAt: vec3 | null = null // where the hand was when the carry began
  private handAt: vec3 | null = null // where it is now
  private lostTriggerTime = 0
  private lostHandTime = 0
  // Both hands: how long each has pinched, and whether the glasses say it holds a phone.
  private airHands: {hand: TrackedHand; held: number; holdsPhone: boolean}[] = []
  private airHand: TrackedHand | null = null // the hand that took the cover by a pinch in the air
  private airHome: Home | null = null // where its pieces rose from, when not from the card
  private airOpenTime = 0
  // A pinch on the picture, among bees, that has not pulled it yet: who pinches, and where it began.
  private armed: {hand: TrackedHand | null; grabber: Interactor | null; from: vec3; who: string} | null = null
  private fromRoom = false // the pieces in the hand are the open room's picture, picked up to put back
  // The frame rate: frames and seconds since it was last worked out, and the longest frame among them.
  private frameText: Text | null = null
  private frames = 0
  private frameSeconds = 0
  private longestFrame = 0

  private roomPos = vec3.zero()
  private heroFromPos = vec3.zero()
  private heroToPos = vec3.zero()
  private heroScale = 1
  private frameOffset = -HERO_UNIT
  private spatialScale = 1 // the Spatial Image's size under the hero: HERO_UNIT over its Frame Height
  private piecesIn = false // the loose pieces belong to the portal: on its picture, seen through its window

  private cardSize = 1 // the card's size as a part of CARD_SIZE: 1 before the wearer, less on a phone
  private onPhone = false // the cover is riding on a phone's picture
  private phoneSpot: CardSpot | null = null // where that picture was last seen
  private phoneSeenAt = 0 // and when, on this.clock
  private rideIn = 1 // 0 to 1: the cover's way from where it stood onto the phone
  private rideFromPos = vec3.zero()
  private rideFromRot = quat.quatIdentity()
  private rideTurned = false // the phone's own turn is known: the cover lies on it, not facing the wearer

  private strayTime = 0
  private glide = 1
  private glideFromPos = vec3.zero()
  private glideFromRot = quat.quatIdentity()
  private glideToPos = vec3.zero()
  private glideToRot = quat.quatIdentity()

  private cover: Texture
  private coverUrl = ""
  private album = "" // of the picture that is showing, as Spotify names it
  private bundled = true // the picture that is showing is the bundled one
  private bees: CoverBees | null = null
  // Bo: the bees wear the realistic 3D bee (FlowerBoyWorld/Scripts/RealBees.ts); its wings beat here.
  private realBees = new BeeKit()
  private depthPending = true
  private depthWait = -1 // seconds since depth was asked for; -1 when not waiting
  private depthTries = 0
  private depthStall = 0
  private depthStallLimit = DEPTH_STALL_S
  private depthAskedAt = -DEPTH_STALL_BUSY_S
  private depthUnderWay: (() => boolean) | null = null
  private playing = false
  private startedMusic = false
  private heardPlaying = false // Spotify has said "playing" since the room pressed play
  private playTries = 0
  private playPressedAt = 0
  private pollIn = 0
  private clock = 0

  // Reaching past the card: null until a song source is wired.
  private source: SongSource | null = null
  private reach: HandReach | null = null
  private beeCaught = false
  private reachHint: Text
  private away: CoverSpot | null = null // the cover out in the world whose pieces are out
  private song: {id: number; at: number; answer: SongAnswer | null; landed: boolean} | null = null
  private songId = 0
  private tookIn = false
  private holdCoverUntil = -1
  private sayText = ""
  private sayTime = 0

  private worlds: string[] = [] // albums another script shows a whole world for, lower case
  private selfBuilt: string[] = [] // of those, the ones whose world builds the cover's picture itself
  private inWorld = false // what is open, or opening, is such a world and not a room
  private worldBuildsCover = false // and that world builds the picture itself: the flat one never shows
  private roomOut = new vec3(0, 0, -1) // level, from the middle of the room to its picture
  private depthShown = false // the picture in depth has arrived for the cover that is showing

  /** The stage the Lens is in, by its name in the list above. */
  get stageName(): string {
    return this.stage
  }

  /** The album of the picture that is showing, as Spotify or the song source names it. */
  get albumName(): string {
    return this.album
  }

  /** The line above the card's hint: how to reach past the card, or how that went. */
  get reachWords(): string {
    return this.reachHint.text
  }

  /**
   * Says that another script shows a whole world for `album`. For that album no room
   * is built: the picture grows over the view, then thins away to show the world,
   * which the other script shows for as long as `worldOpen` is true.
   * `buildsCover`: the world puts the cover's picture together itself, piece by piece
   * (Fynn's Flower Boy reveal), so the finished flat picture is not shown first: the
   * pieces burst from the hand and the world comes up with nothing in front of it.
   */
  offerWorld(album: string, buildsCover = false): void {
    const name = album.trim().toLowerCase()
    this.worlds.push(name)
    if (buildsCover) this.selfBuilt.push(name)
    print(`${LOG_TAG} A world is on offer for "${album}"${buildsCover ? ", built from its pieces" : ""}`)
  }

  /**
   * The card was just handed a cover: for `seconds`, an answer of Spotify's that still names
   * another song (asked before it changed) does not put that one's cover back. 0 ends it.
   */
  holdCover(seconds: number): void {
    this.holdCoverUntil = seconds > 0 ? this.clock + seconds : -1
  }

  /** True while the world of the album that is open should be there. */
  get worldOpen(): boolean {
    if (!this.inWorld) {
      return false
    }
    return (
      (this.stage === Stage.Opening && this.stageTime >= WORLD_AT_S) ||
      this.stage === Stage.Inside ||
      (this.stage === Stage.Closing && this.stageTime < WORLD_BACK_S)
    )
  }

  /** Level and unit length, from the wearer to where the picture grew: straight ahead in a world. */
  get roomAhead(): vec3 {
    return this.roomOut
  }

  /** The middle of the cover's picture once it has grown: where the portal stands, or a world takes the picture's place. */
  get pictureAhead(): vec3 {
    return this.heroToPos
  }

  /**
   * Whether something `room` cm across at `p` stands wholly beyond the portal, as
   * the wearer sees it. A world plants only there: nothing of it stands on the
   * wearer's side of the window, and only the bees come out of it.
   */
  beyondPortal(p: vec3, room: number): boolean {
    const to = p.sub(this.roomPos)
    return to.x * this.roomOut.x + to.z * this.roomOut.z > this.portalDistance + room
  }

  /**
   * A world's script hands over what it has put behind the portal: everything drawn
   * under `root` is seen only through the window from now on. To be called again
   * whenever it has added more under `root`.
   */
  confineToPortal(root: SceneObject): void {
    this.portal.confine(root, false)
  }

  onAwake(): void {
    // A scene sync can clear a script's inputs: what is not set is loaded from here.
    this.coverMaterial = this.coverMaterial ?? (requireAsset("../Materials/CoverUnlit.mat") as Material)
    this.fallbackCover = this.fallbackCover ?? (requireAsset("../../Spotify/Textures/AlbumCover.jpg") as Texture)
    this.beeSprites = this.beeSprites ?? (requireAsset("../Textures/FlowerBoyBees.png") as Texture)

    this.cardMat = this.coverMaterial.clone()
    this.wholeBlend = this.cardMat.mainPass.blendMode
    this.wholeDepthWrite = this.cardMat.mainPass.depthWrite
    // The dust's material is the cover's, with a round mask on each piece: see CoverDust.
    this.dustMat = (requireAsset("../Materials/CoverDust.mat") as Material).clone()
    this.heroMat = this.coverMaterial.clone()

    const quad = unitQuad()
    this.deck = this.child("CoverDeck", this.sceneObject)
    this.deckT = this.deck.getTransform()
    this.card = this.child("CoverCard", this.deck)
    const face = this.quad("CoverFace", this.card, quad, this.cardMat)
    face.getTransform().setLocalScale(new vec3(CARD_SIZE, CARD_SIZE, 1))
    this.frame = new CoverFrame(this.card, CARD_SIZE)
    this.cardInteractable = addInteractable(this.card, new vec3(CARD_SIZE, CARD_SIZE, CARD_THICK))
    this.cardCollider = this.card.getComponent("Physics.ColliderComponent")

    this.hint = this.text("CoverHint", this.deck, 30)
    this.hint.text = HINT_READY
    this.label = new CoverLabel(this.deck, this.hint)
    this.reachHint = this.text("ReachHint", this.deck, 22)
    this.placeLabels()

    const dot = requireAsset("../Textures/DustDot.png") as Texture
    this.dust = new CoverDust(this.sceneObject, this.dustMat, dot, this.tilesPerSide, CARD_SIZE)
    this.dustVisual = this.dust.object.getComponent("Component.RenderMeshVisual")

    this.hero = this.child("TrackWorld", this.sceneObject)
    this.heroT = this.hero.getTransform()
    this.heroFlat = this.quad("FlatCover", this.hero, quad, this.heroMat)
    this.heroVisual = this.heroFlat.getComponent("Component.RenderMeshVisual")
    // The picture can be pinched where it stands, to pick it up: by a hand's ray, or by the mouse in the Preview.
    const grip = this.child("PictureGrip", this.hero)
    this.pictureInteractable = addInteractable(grip, new vec3(HERO_UNIT, HERO_UNIT, PICTURE_THICK))
    this.pictureCollider = grip.getComponent("Physics.ColliderComponent")
    this.pictureInteractable.enabled = false
    this.pictureCollider.enabled = false
    // The picture is seen through the portal, and so is all that stands behind it.
    this.portal = new Portal(this.hero, this.coverMaterial, HERO_UNIT)
    this.portal.confine(this.heroFlat, true)
    this.portal.object.enabled = false
    this.caption = this.text("TrackCaption", this.sceneObject, 80)
    this.captionT = this.caption.getTransform()
    this.setCaptionAlpha(0)

    if (this.showBees) {
      // Bo's realistic bumblebee and his see-through wings: the cover's bees in the round.
      const beeModel = this.paintedBees ? null : (requireAsset("../../FlowerBoyWorld/Models/RealBee.glb") as ObjectPrefab)
      const beeWings = this.paintedBees ? null : (requireAsset("../../FlowerBoyWorld/Textures/BeeWing.png") as Texture)
      // Its textures at a size that does not sparkle, and the glow that says it can be caught.
      const beeSkin = this.paintedBees
        ? null
        : {
            fur: requireAsset("../Textures/BeeFur.jpg") as Texture,
            furNormal: requireAsset("../Textures/BeeFurNormal.jpg") as Texture,
            glow: requireAsset("../Textures/BeeGlow.png") as Texture,
          }
      this.bees = new CoverBees(this.sceneObject, this.coverMaterial.clone(), this.beeSprites, BEE_COUNT, beeModel, beeWings, beeSkin)
      // CoverBees wears Bo's RealBee itself (named so that his dressCoverBees leaves it be),
      // with the polish above, so the bees are not dressed a second time here.
    } else {
      print(`${LOG_TAG} The bees are left out (Show Bees is unticked)`)
    }
    this.showCover(this.fallbackCover, "")

    // IK subscriptions and the camera are ready from OnStartEvent on, not in onAwake.
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart(): void {
    this.camT = WorldCameraFinderProvider.getInstance().getTransform()
    this.findUnwired()

    if (this.spatialImage) {
      this.spatial = this.spatialImage as SpatialImageComponent
      const spatialObject = this.spatial.getSceneObject()
      this.takeOver(spatialObject)
      // The hero's sizes count the picture as HERO_UNIT tall, whatever Frame Height the scene sets.
      this.spatialScale = HERO_UNIT / Math.max(1, this.spatial.frameHeight)
      const spatialT = spatialObject.getTransform()
      this.spatialT = spatialT
      spatialObject.setParent(this.hero)
      spatialT.setLocalPosition(vec3.zero())
      spatialT.setLocalRotation(quat.quatIdentity())
      spatialT.setLocalScale(new vec3(this.spatialScale, this.spatialScale, this.spatialScale))
      this.spatial.onLoaded.add((status) => this.onDepth(status))
      this.spatial.onLoadingStart.add((give) => give((underWay) => (this.depthUnderWay = underWay)))
    }
    if (this.controls) {
      this.controls.setParent(this.deck)
      const t = this.controls.getTransform()
      t.setLocalPosition(new vec3(0, -CONTROLS_DROP, 0))
      t.setLocalRotation(quat.quatIdentity())
      t.setLocalScale(new vec3(CONTROLS_SCALE, CONTROLS_SCALE, CONTROLS_SCALE))
    }
    if (this.spotify) {
      this.spotify.onNowPlaying = (title, artist, playing, url, album) =>
        this.onTrack(title, artist, playing, url, album)
    }
    this.source = this.standInCover
    this.source.activate()
    this.reach = new HandReach()
    if (this.bees) {
      this.bees.listen()
    }

    this.placeDeck(true)
    this.hideHero()

    this.cardInteractable.onHoverEnter.add((e) => this.setHover(true, e.interactor))
    this.cardInteractable.onHoverExit.add(() => this.setHover(false, null))
    this.cardInteractable.onTriggerStart.add((e) => this.onPinch(e))
    this.cardInteractable.onTriggerEnd.add((e) => this.onLetGo(e))
    this.cardInteractable.onTriggerEndOutside.add((e) => this.onLetGo(e))
    this.cardInteractable.onTriggerCanceled.add((e) => this.onPinchLost(e))
    this.pictureInteractable.onTriggerStart.add((e) => this.onPicturePinch(e))
    this.pictureInteractable.onTriggerEnd.add((e) => this.onLetGo(e))
    this.pictureInteractable.onTriggerEndOutside.add((e) => this.onLetGo(e))
    this.pictureInteractable.onTriggerCanceled.add((e) => this.onPinchLost(e))
    this.airHands = [IK.HandInputData.getHand("right"), IK.HandInputData.getHand("left")].map((hand) => {
      const each = {hand, held: 0, holdsPhone: false}
      hand.onPhoneInHandBegin.add(() => {
        each.holdsPhone = true
      })
      hand.onPhoneInHandEnd.add(() => {
        each.holdsPhone = false
      })
      return each
    })

    print(`${LOG_TAG} Ready: cover at ${fmt(this.deckT.getWorldPosition())}`)
  }

  // ---------------------------------------------------------------- stages

  private onPinch(e: InteractorEvent): void {
    if (this.stage === Stage.Inside) {
      this.close()
      return
    }
    if (this.stage !== Stage.Ready) {
      print(`${LOG_TAG} Ignored pinch while ${this.stage}`)
      return
    }
    const cardPos = this.deckT.getWorldPosition()
    this.grabber = e.interactor
    this.airHand = null
    this.airHome = null
    this.grabDistance = e.interactor.startPoint ? e.interactor.startPoint.distance(cardPos) : CARD_DISTANCE
    this.lift(cardPos, inputName(e.interactor), e.interactor.targetHitPosition ?? cardPos)
  }

  /**
   * A pinch in the air takes the cover, while one waits to be pulled: the wearer
   * pinches at the phone in their other hand, and the glasses need not know where
   * that phone is. Not a fist (that is the take-in gesture), and held a moment.
   *
   * The hand that holds the phone grips it between thumb and fingers, which can read
   * as a pinch: it is left out. Only when the glasses say one hand alone holds a
   * phone, though. Should they say it of both, the pinching hand is among them, and
   * leaving that one out would leave the wearer with no way to pull.
   */
  private watchAirPinch(dt: number): void {
    const eye = this.camT.getWorldPosition()
    const oneHolds = this.airHands[0].holdsPhone !== this.airHands[1].holdsPhone
    for (const each of this.airHands) {
      const hand = each.hand
      if ((each.holdsPhone && oneHolds) || !hand.isTracked() || !hand.isPinching() || isFist(hand)) {
        each.held = 0
        continue
      }
      const before = each.held
      each.held += dt
      // Once for each pinch, when it has held. A pinch that takes nothing says why in the
      // log: on the glasses that is the only way to tell an unseen pinch from a refused one.
      const waits = this.stage === Stage.Ready || this.stage === Stage.Inside
      if (before >= AIR_HOLD_S || each.held < AIR_HOLD_S || !waits) {
        continue
      }
      if (!this.deck.enabled) {
        print(`${LOG_TAG} Pinch in the air ignored: no cover is up to pull yet`)
        continue
      }
      const at = tipsOf(hand)
      const pressed = this.pressing(hand, at)
      if (pressed) {
        print(`${LOG_TAG} Pinch in the air ignored: it is on ${pressed}`)
        continue
      }
      const to = at.sub(eye)
      const aim = to.normalize().dot(this.camT.back)
      if (to.length < AIR_NEAR || to.length > AIR_FAR || aim < AIR_CONE) {
        const off = Math.acos(Math.min(1, aim)) * MathUtils.RadToDeg
        print(`${LOG_TAG} Pinch in the air ignored: ${to.length.toFixed(0)} cm out, ${off.toFixed(0)} deg off the line of sight`)
        continue
      }
      if (this.stage === Stage.Inside) {
        if (this.pickUp(hand, at)) {
          return
        }
        continue
      }
      // Near the card the pieces rise from the card. Anywhere else, from between the
      // fingers, as a cover of a phone's size: off the phone the wearer pinches at.
      const onCard = at.distance(this.deckT.getWorldPosition()) < CARD_SIZE * this.cardSize * AIR_ON_CARD
      this.airHome = onCard ? null : {position: at, right: this.camT.right, up: this.camT.up, size: AIR_COVER_SIZE}
      this.airHand = hand
      this.airOpenTime = 0
      this.grabber = null
      this.lift(at, `${hand.handType} hand in the air${onCard ? ", at the card" : ""}`, at)
      return
    }
  }

  /**
   * What a pinch is on, when that is something to press and not the cover: the Spotify controls
   * under the card. A pinch there used to take the cover as well, since any pinch in front of
   * the wearer does. Either the hand's ray or fingertip is on a control, or the fingers are at
   * the row itself (the glasses say what a hand is on a moment after the pinch).
   */
  private pressing(hand: TrackedHand, at: vec3): string | null {
    const type = hand.handType === "left" ? InteractorInputType.LeftHand : InteractorInputType.RightHand
    for (const interactor of IK.InteractionManager.getInteractorsByType(type)) {
      const on = interactor.currentInteractable
      if (on && on !== this.cardInteractable && on !== this.pictureInteractable) return on.getSceneObject().name
    }
    if (!this.controls || !this.controls.enabled) return null
    const t = this.controls.getTransform()
    const from = at.sub(t.getWorldPosition())
    const scale = this.deckT.getWorldScale().x
    const atRow =
      Math.abs(from.dot(t.right)) < CONTROLS_HALF_WIDTH * scale &&
      Math.abs(from.dot(t.up)) < CONTROLS_HALF_HEIGHT * scale &&
      Math.abs(from.dot(t.forward)) < CONTROLS_DEPTH * scale
    return atRow ? "the controls" : null
  }

  /**
   * While the room is open, a pinch in the air over its picture, as the wearer sees
   * it, picks the picture up. False if this pinch is not for the picture.
   */
  private pickUp(hand: TrackedHand, at: vec3): boolean {
    if (this.bees && this.bees.caught) {
      return false // that pinch has a bee
    }
    const eye = this.camT.getWorldPosition()
    const toPicture = this.heroT.getWorldPosition().sub(eye)
    const half = (HERO_UNIT * this.heroT.getWorldScale().y) / 2
    const off = toPicture.angleTo(at.sub(eye))
    if (off > Math.atan2(half, toPicture.length)) {
      print(`${LOG_TAG} Pinch in the air ignored: ${(off * MathUtils.RadToDeg).toFixed(0)} deg off the picture`)
      return false
    }
    const within = Math.atan2(half, toPicture.length) * MathUtils.RadToDeg
    const who = `${hand.handType} hand in the air, ${(off * MathUtils.RadToDeg).toFixed(0)} deg off its middle (within ${within.toFixed(0)})`
    if (this.beesOut()) {
      this.arm(hand, null, at, who)
      return true
    }
    this.takePicture(at, who)
    this.airHand = hand
    return true
  }

  /**
   * A pinch on the picture itself, where it stands: by a hand pointing at it, or by
   * the mouse in the Preview. It picks the picture up as a pinch in the air over it does.
   */
  private onPicturePinch(e: InteractorEvent): void {
    if (this.stage !== Stage.Inside) {
      return
    }
    this.grabDistance = this.camT.getWorldPosition().distance(this.deckT.getWorldPosition())
    const at = pinchPoint(e.interactor, this.grabDistance) ?? this.heroT.getWorldPosition()
    // The mouse clicks where it means to; only a hand's pinch may have been for a bee.
    if (this.beesOut() && handFor(e.interactor) !== null) {
      this.arm(null, e.interactor, at, inputName(e.interactor))
      return
    }
    this.takePicture(at, inputName(e.interactor))
    this.grabber = e.interactor
  }

  /** Whether bees are flying: a pinch out there may be meant for one of them. */
  private beesOut(): boolean {
    return this.bees !== null && this.bees.out
  }

  /** A pinch on the picture, among bees: it picks the picture up only once it has pulled it. */
  private arm(hand: TrackedHand | null, grabber: Interactor | null, from: vec3, who: string): void {
    this.armed = {hand, grabber, from, who}
    print(`${LOG_TAG} Pinch on the picture, ${who}: pull it ${MIN_PULL} cm to pick it up`)
  }

  /** The pinch that waits on the picture: pulled far enough it picks the picture up; let go, or with a bee in it, it is forgotten. */
  private updateArmed(): void {
    const a = this.armed
    if (!a) {
      return
    }
    const held = a.hand ? a.hand.isTracked() && a.hand.isPinching() : a.grabber !== null && a.grabber.isTriggering
    if (this.stage !== Stage.Inside || !held || (this.bees && this.bees.caught)) {
      this.armed = null
      return
    }
    const at = a.hand ? tipsOf(a.hand) : a.grabber ? pinchPoint(a.grabber, this.grabDistance) : null
    if (at === null || at.distance(a.from) < MIN_PULL) {
      return
    }
    this.armed = null
    this.takePicture(at, `${a.who}, pulled`)
    this.airHand = a.hand
    this.grabber = a.grabber
    this.pinchedAt = a.from // pulled already: letting go here is not letting go where it was pinched
  }

  /**
   * The open room's picture is picked up: its pieces leave it for the pinch at `at`,
   * and the room is put away. From here it is carried, as a cover pulled off the card is.
   */
  private takePicture(at: vec3, who: string): void {
    // The tiles take the picture's place where it stands, then leave it for the
    // fingers: out in the room now, not behind the window.
    this.thinDust(1)
    this.dust.snapToCard(this.dustFrame())
    this.holdPieces(false)
    this.dust.begin(DustPlace.Cloud, TAKE_LIFT_S, 0.2)
    this.putAwayRoom()
    this.fromRoom = true
    this.grabId++
    this.grabber = null
    this.airHand = null
    this.airHome = null
    this.airOpenTime = 0
    this.carryPos = at
    this.pinchedAt = null
    this.handAt = null
    this.lostTriggerTime = 0
    this.lostHandTime = 0
    this.hint.text = this.onPhone ? HINT_PUT_PHONE : HINT_PUT_COVER
    this.setStage(Stage.Carrying, `picked the picture up, ${who}`)
  }

  /** The cover's pieces leave it, from `from`, for the hand that pinched; first those nearest `pinched`. */
  private lift(from: vec3, who: string, pinched: vec3): void {
    this.grabId++
    this.carryPos = from
    this.pinchedAt = null
    this.handAt = null
    this.lostTriggerTime = 0
    this.lostHandTime = 0

    // The tiles take the picture's place on the cover, then peel off it from the fingers.
    this.dust.snapToCard(this.dustFrame())
    this.dust.visible = true
    this.dust.begin(DustPlace.Cloud, LIFT_S, PEEL_S, pinched)
    this.cardGlow = 0
    this.hint.text = HINT_CARRYING
    this.setStage(Stage.Carrying, `pinch #${this.grabId}, ${who}`)
  }

  private onLetGo(e: InteractorEvent): void {
    if (this.stage === Stage.Carrying && e.interactor === this.grabber) {
      this.letGo()
    }
  }

  /** Pulled far enough, the portal opens where the hand is; else the pieces go back. */
  private letGo(): void {
    const pulled = this.pinchedAt && this.handAt ? this.handAt.distance(this.pinchedAt) : 0
    if (this.fromRoom) {
      // A picture picked up out of the room goes back on the cover when it is let go
      // where it was pinched (a pinch on the picture, no more), or over the cover.
      // Carried anywhere else, the room opens again there: it is moved, never lost.
      if (pulled < MIN_PULL) {
        this.stopMusic()
        this.sendHome("put back, let go where the picture was pinched")
      } else if (this.handAt && this.overCover(this.handAt)) {
        this.stopMusic()
        this.sendHome("put back on the cover")
      } else {
        this.open()
      }
      return
    }
    if (pulled < MIN_PULL) {
      this.sendHome(`let go ${pulled.toFixed(0)} cm from where it was pinched`)
    } else {
      this.open()
    }
  }

  /** Whether a hand at `p` is over the cover, as the wearer sees it, and about as far away. */
  private overCover(p: vec3): boolean {
    const eye = this.camT.getWorldPosition()
    const toCover = this.deckT.getWorldPosition().sub(eye)
    const far = toCover.length
    if (far < 1) {
      return false
    }
    const way = toCover.uniformScale(1 / far)
    const toHand = p.sub(eye)
    const along = toHand.dot(way)
    const off = toHand.sub(way.uniformScale(along)).length
    const wide = Math.max(PUT_BACK_WIDE, CARD_SIZE * this.cardSize * 0.75)
    return off < wide && Math.abs(along - far) < PUT_BACK_DEEP
  }

  private onPinchLost(e: InteractorEvent): void {
    if (this.stage === Stage.Carrying && e.interactor === this.grabber) {
      this.lose("pinch canceled")
    }
  }

  /**
   * A carry that is lost, not let go. A cover's pieces go home. A room that was
   * picked up is not closed by a hand gone out of sight: it opens again where the pieces are.
   */
  private lose(reason: string): void {
    if (this.fromRoom) {
      print(`${LOG_TAG} ${reason}: the room opens again`)
      this.open()
    } else {
      this.sendHome(reason)
    }
  }

  /** The cloud goes back on the cover; nothing opens. */
  private sendHome(reason: string): void {
    this.grabber = null
    this.airHand = null
    this.fromRoom = false
    this.dust.begin(DustPlace.Card, RETURN_S, RETURN_STAGGER_S)
    this.hint.text = ""
    this.setStage(Stage.Returning, reason)
  }

  private open(): void {
    const head = this.camT.getWorldPosition()
    const drop = this.carryPos
    let out = flat(drop.sub(head))
    if (out.length < 8) {
      out = flat(this.camT.back) // a camera looks down its local -Z
    }
    out = out.normalize()
    this.roomOut = out
    this.inWorld = this.coverHasWorld()
    this.worldBuildsCover = this.inWorld && this.coverIsIn(this.selfBuilt)

    // Frozen here: nothing below follows the hand, the head or the cover again.
    this.grabber = null
    this.airHand = null
    this.airHome = null
    this.fromRoom = false
    const centre = new vec3(head.x, head.y - HERO_BELOW_EYE, head.z)
    this.heroScale = this.portalHeight / HERO_UNIT
    this.roomPos = head
    this.heroFromPos = drop
    this.heroToPos = centre.add(out.uniformScale(this.portalDistance))
    this.heroT.setWorldRotation(facingBack(out))
    this.portal.object.enabled = true

    const captionDistance = this.portalDistance - CAPTION_NEARER
    this.captionT.setWorldPosition(
      new vec3(
        head.x + out.x * captionDistance,
        head.y + captionDistance * CAPTION_RISE,
        head.z + out.z * captionDistance,
      ),
    )
    this.captionT.setWorldRotation(facingBack(out))

    // The pieces burst from the hand out into the room, as the picture grows out of them.
    this.holdPieces(false)
    const away = drop.sub(head)
    this.dust.burst(drop, away.length > 1 ? away.normalize() : this.camT.back, BURST_S, BURST_STAGGER_S)
    this.hint.text = ""
    // A room that was picked up and is set down again has its music on already.
    if (!this.startedMusic) {
      this.startMusic()
    }
    this.setStage(Stage.Opening, `dropped at ${fmt(drop)}`)
    this.placeDeck(false)
    this.updateOpening()
  }

  private close(): void {
    this.holdPieces(false)
    this.thinDust(1) // the pieces are back, to fly home
    this.dust.begin(DustPlace.Card, CLOSE_DUST_S, CLOSE_STAGGER_S)
    this.heroFromPos = this.heroT.getWorldPosition()
    this.hint.text = ""
    this.stopMusic()
    this.setStage(Stage.Closing, "pinched the cover")
    this.placeDeck(false)
  }

  private enterReady(): void {
    this.holdPieces(false)
    this.thinDust(1)
    this.airHome = null
    this.dust.visible = false
    this.putAwayRoom()
    this.cardGlow = 1
    this.hint.text = this.onPhone ? HINT_PHONE : HINT_READY
    if (this.away) {
      this.away = null
      this.dustMat.mainPass.baseTex = this.cover
    }
    if (this.source) {
      this.source.setTaken(false)
    }
    this.setStage(Stage.Ready, "")
  }

  /** The portal, its picture, its caption and its bees are put away: what a world changed of the picture is put back. */
  private putAwayRoom(): void {
    if (this.inWorld) {
      this.inWorld = false
      thin(this.heroMat.mainPass, 1)
      this.heroVisual.renderOrder = PORTAL_INSIDE
      this.heroFlat.enabled = !this.depthShown
      if (this.spatialT) {
        this.spatialT.setLocalScale(new vec3(this.spatialScale, this.spatialScale, this.spatialScale))
      }
    }
    if (this.bees) {
      this.bees.hide()
    }
    this.hideHero()
    this.portal.object.enabled = false
    this.setCaptionAlpha(0)
  }

  private setStage(stage: Stage, why: string): void {
    this.reportFrames() // what was counted belongs to the stage that ends here
    this.stage = stage
    this.stageTime = 0
    // The picture can be pinched while the room is open. While it is carried its grip
    // stays on: switched off, the pinch that holds it would be taken as canceled.
    const grip = stage === Stage.Inside || (stage === Stage.Carrying && this.fromRoom)
    this.pictureInteractable.enabled = grip
    this.pictureCollider.enabled = grip
    this.applyHover()
    print(`${LOG_TAG} ${stage}${why ? ": " + why : ""}`)
  }

  // ---------------------------------------------------------------- reaching past the card

  private updateReach(reach: HandReach, dt: number): void {
    const event = reach.update(dt, this.camT.getWorldPosition(), this.camT.back, (kind) => this.mayReach(kind))
    if (event === null) {
      return
    }
    if (event.type === "start") {
      if (event.kind === Reach.TakeIn) {
        this.takeIn(reach, event.palm)
      } else {
        this.letOut(event.palm)
      }
    } else if (event.type === "out") {
      this.hint.text = event.out ? HINT_CARRYING : HINT_LETTING
    } else if (event.kind === Reach.TakeIn) {
      this.takeInEnded(event.end)
    } else {
      this.letOutEnded(event.end)
    }
  }

  /** Whether a fist may start a gesture now. Only from Ready, so never during a pull on the card. */
  private mayReach(kind: Reach): boolean {
    if (this.stage !== Stage.Ready) {
      return false
    }
    if (kind === Reach.TakeIn && this.song !== null) {
      this.say("Still finding the last song")
      return false
    }
    return true
  }

  /** The fist closed on a cover out in the world: its pieces come to the fist, and its song is looked for. */
  private takeIn(reach: HandReach, palm: vec3): void {
    const source = this.source
    const spot = source ? source.spotAt(this.camT) : null
    if (source === null || spot === null) {
      reach.reset()
      this.say("Look straight at the cover, then make a fist")
      return
    }
    this.away = spot
    source.setTaken(true)
    this.dustMat.mainPass.baseTex = spot.picture
    this.dust.snapToCard(this.dustFrame())
    this.dust.visible = true
    this.carryPos = palm
    this.dust.begin(DustPlace.Cloud, TAKE_LIFT_S, 0.2)

    // The song is looked for while the hand comes in, and played only if it arrives.
    const id = ++this.songId
    this.song = {id, at: this.clock, answer: null, landed: false}
    findSong(source, this.spotify ?? null).then((answer) => {
      if (this.song !== null && this.song.id === id) {
        this.song.answer = answer
      }
    })
    this.hint.text = HINT_TAKING
    this.setStage(Stage.TakingIn, `cover at ${fmt(spot.position)}`)
  }

  private takeInEnded(end: ReachEnd): void {
    this.hint.text = ""
    if (end === ReachEnd.Done && this.song !== null) {
      this.song.landed = true
      if (this.song.answer === null) {
        this.say(REACH_FINDING, SONG_PATIENCE_S)
      }
      this.dust.begin(DustPlace.Glasses, INTO_GLASSES_S, INTO_GLASSES_STAGGER_S)
      this.setStage(Stage.IntoGlasses, "taken in")
      return
    }
    // Dropped: the pieces go back to the cover out there, and the song is not played.
    this.song = null
    this.say(TAKE_IN_DROPPED[end])
    this.dust.begin(DustPlace.Card, RETURN_S, RETURN_STAGGER_S)
    this.setStage(Stage.Returning, `take-in dropped: ${end}`)
  }

  /** The fist closed in front of the eyes: the picture comes out of the glasses onto it. */
  private letOut(palm: vec3): void {
    this.dust.snapToGlasses(this.dustFrame())
    this.dust.visible = true
    this.carryPos = palm
    this.dust.begin(DustPlace.Cloud, LIFT_S, 0.2)
    this.hint.text = HINT_LETTING
    this.setStage(Stage.LettingOut, "fist at the eyes")
  }

  private letOutEnded(end: ReachEnd): void {
    if (end === ReachEnd.Done) {
      this.open()
      return
    }
    this.say(LET_OUT_DROPPED[end])
    this.hint.text = ""
    this.dust.begin(DustPlace.Glasses, INTO_GLASSES_S, INTO_GLASSES_STAGGER_S)
    this.setStage(Stage.IntoGlasses, `let-out dropped: ${end}`)
  }

  /** The song taken in, once it has landed in the glasses and been found. */
  private updateSong(): void {
    const song = this.song
    if (song === null || !song.landed) {
      return
    }
    if (song.answer !== null) {
      this.song = null
      this.playFound(song.answer)
    } else if (this.clock - song.at > SONG_PATIENCE_S) {
      this.song = null
      this.say("Couldn't name that song in time")
    }
  }

  /**
   * Shows the song's album on the card and plays it on the wearer's Spotify: on the
   * phone or laptop signed in to it. The glasses get no audio from Spotify.
   */
  private playFound(answer: SongAnswer): void {
    if (answer.ok === false) {
      this.say(answer.message)
      return
    }
    const s = answer.song
    const name = s.artist ? `${s.title} by ${s.artist}` : s.title
    this.tookIn = true
    this.caption.text = s.artist ? `${s.title}\n${s.artist}` : s.title
    this.label.setSong(s.title, s.artist)
    if (s.imageUrl) {
      this.holdCoverUntil = this.clock + TAKEN_COVER_HOLD_S
      this.loadCover(s.imageUrl, s.album)
    } else if (s.picture) {
      this.showCover(s.picture, s.album)
      this.requestDepth()
    }
    const spotify = this.spotify
    if (!s.uri || !spotify) {
      this.say(`${name}: sign in to Spotify to play it`)
      return
    }
    this.say(`Playing ${name}`, SAY_S * 2)
    print(`${LOG_TAG} Taken in: ${name} (${s.uri})`)
    spotify.playUri(s.uri).then((ok) => {
      if (ok) {
        this.playing = true
        this.startedMusic = false // the wearer asked for this song: putting the cover back leaves it on
        this.pollIn = 1.5
      } else {
        this.say(`Found ${name}, but Spotify couldn't play it`)
      }
    })
  }

  private say(words: string, seconds: number = SAY_S): void {
    this.sayText = words
    this.sayTime = seconds
  }

  /** The instruction for the next gesture, unless there is news to show. */
  private updateReachHint(dt: number): void {
    this.sayTime -= dt
    let words = ""
    if (this.sayTime > 0) {
      words = this.sayText
    } else if (this.stage === Stage.Ready && !this.onPhone) {
      words = this.tookIn ? REACH_LET : REACH_TAKE
    } else if (this.stage === Stage.Inside) {
      words = this.beesOut() ? REACH_PULL_BACK : REACH_PUT_BACK
    }
    if (this.reachHint.text !== words) {
      this.reachHint.text = words
    }
  }

  /**
   * The frame rate. It is counted always, and written to the log every few seconds
   * and at each change of stage: a run on the glasses then says what each stage costs
   * them. With showFrameRate ticked it is also shown in view, once a second.
   */
  private countFrames(seconds: number): void {
    this.frames++
    this.frameSeconds += seconds
    this.longestFrame = Math.max(this.longestFrame, seconds)
    if (this.frameText && !this.showFrameRate) {
      this.frameText.getSceneObject().enabled = false
    }
    if (this.frameSeconds >= (this.showFrameRate ? 1 : FRAME_LOG_S)) {
      this.reportFrames()
    }
  }

  private reportFrames(): void {
    if (this.frames === 0 || this.frameSeconds <= 0) {
      return
    }
    const words = `${Math.round(this.frames / this.frameSeconds)} fps, longest frame ${(this.longestFrame * 1000).toFixed(0)} ms, ${this.stage}${this.showBees ? "" : ", no bees"}`
    print(`${LOG_TAG} ${words}`)
    if (this.showFrameRate) {
      if (!this.frameText) {
        // It rides with the head, a little above the middle of the view.
        this.frameText = this.text("FrameRate", this.camT.getSceneObject(), 30)
        this.frameText.getTransform().setLocalPosition(new vec3(0, 9, -60))
      }
      this.frameText.getSceneObject().enabled = true
      this.frameText.text = words
    }
    this.frames = 0
    this.frameSeconds = 0
    this.longestFrame = 0
  }

  // ---------------------------------------------------------------- frame

  private onUpdate(): void {
    this.countFrames(getDeltaTime())
    const dt = Math.min(getDeltaTime(), 0.05)
    this.clock += dt
    this.stageTime += dt
    this.pollSpotify(dt)
    this.watchDepth(dt)
    this.keepDeckInReach(dt)
    if (this.reach) {
      this.updateReach(this.reach, dt)
    }
    this.watchAirPinch(dt)
    this.updateArmed()

    switch (this.stage) {
      case Stage.Carrying:
        this.updateCarry(dt)
        break
      case Stage.Returning:
        if (this.stageTime >= RETURN_S + RETURN_STAGGER_S) {
          this.enterReady()
        }
        break
      case Stage.Opening:
        this.updateOpening()
        if (this.stageTime >= OPEN_S) {
          this.hint.text = HINT_INSIDE
          this.setStage(Stage.Inside, "")
        }
        break
      case Stage.Closing:
        this.updateClosing()
        if (this.stageTime >= CLOSE_S + (this.inWorld ? WORLD_BACK_S : 0)) {
          this.enterReady()
        }
        break
      case Stage.TakingIn:
      case Stage.LettingOut:
        if (this.reach) {
          // The cloud rides on the fist, as it rides on the pinch when pulled off the card.
          const k = 1 - Math.exp(-CARRY_FOLLOW_RATE * dt)
          this.carryPos = vec3.lerp(this.carryPos, this.reach.palm, k)
        }
        break
      case Stage.IntoGlasses:
        if (this.stageTime >= INTO_GLASSES_S + INTO_GLASSES_STAGGER_S) {
          this.enterReady()
        }
        break
    }
    if (this.reach) {
      this.updateSong()
      this.updateReachHint(dt)
    }

    this.updateGlow(dt)
    this.frame.update(dt, {
      pinchable: this.stage === Stage.Ready || this.stage === Stage.Inside,
      pressed: this.stage === Stage.Carrying,
      hoverer: this.hovered ? this.hoverer : null,
      light: this.cardGlow,
    })
    // Inside the room the label steps back: the way out alone, a little smaller.
    const room = this.stage === Stage.Opening || this.stage === Stage.Inside || this.stage === Stage.Closing
    this.label.compact = room
    this.label.update()
    this.placeLabels()
    if (this.dust.visible) {
      this.dust.update(dt, this.dustFrame())
    }
    if (this.bees) {
      const open = this.stage === Stage.Inside || (this.stage === Stage.Opening && this.stageTime >= BEES_AT_S)
      const out = open && this.showsBeeCover
      if (out && !this.bees.out) {
        this.say(SAY_BEES, SAY_S * 2)
      }
      this.bees.out = out
      this.bees.update(dt, this.beeFrame())
      this.realBees.flap()
      if (this.bees.caught !== this.beeCaught) {
        this.beeCaught = this.bees.caught
        print(`${LOG_TAG} ${this.beeCaught ? "Bee caught" : "Bee let go"}`)
        if (this.beeCaught) {
          this.say(SAY_BEE_CAUGHT)
        } else if (this.sayText === SAY_BEE_CAUGHT) {
          this.sayTime = 0 // the words were about carrying it
        }
      }
    }
  }

  private updateCarry(dt: number): void {
    if (this.fromRoom) {
      // The cover may only now have got onto the phone: the words follow it.
      const words = this.onPhone ? HINT_PUT_PHONE : HINT_PUT_COVER
      if (this.hint.text !== words) {
        this.hint.text = words
      }
    }
    const air = this.airHand
    const interactor = this.grabber
    let hand: TrackedHand | null
    let target: vec3 | null
    if (air) {
      // In the air there is no trigger to end: the fingers opening is the letting go.
      // Only a hand that is seen can be seen to open.
      this.airOpenTime = air.isTracked() && !air.isPinching() ? this.airOpenTime + dt : 0
      if (this.airOpenTime > AIR_OPEN_S) {
        this.letGo()
        return
      }
      hand = air
      target = air.isTracked() ? tipsOf(air) : null
    } else if (interactor) {
      // Watchdogs: a lost trigger or hand never becomes a release.
      this.lostTriggerTime = interactor.isTriggering ? 0 : this.lostTriggerTime + dt
      if (this.lostTriggerTime > LOST_TRIGGER_GRACE_S) {
        this.lose("trigger lost")
        return
      }
      hand = handFor(interactor)
      if (this.fromRoom) {
        // Not a hand (the mouse in the Preview): the pieces are held along its ray, as far away as the cover is.
        this.grabDistance = this.camT.getWorldPosition().distance(this.deckT.getWorldPosition())
      }
      target = pinchPoint(interactor, this.grabDistance)
    } else {
      return
    }
    this.lostHandTime = hand && !hand.isTracked() ? this.lostHandTime + dt : 0
    if (this.lostHandTime > LOST_HAND_GRACE_S) {
      this.lose("hand lost")
      return
    }
    if (target === null) {
      return // hold still for this frame; never drop on missing data
    }
    this.pinchedAt = this.pinchedAt ?? target
    this.handAt = target
    this.carryPos = vec3.lerp(this.carryPos, target, 1 - Math.exp(-CARRY_FOLLOW_RATE * dt))
  }

  private updateOpening(): void {
    const k = easeOutCubic(unit((this.stageTime - HERO_DELAY_S) / HERO_GROW_S))
    const small = CARD_SIZE / HERO_UNIT
    this.poseHero(vec3.lerp(this.heroFromPos, this.heroToPos, k), small + (this.heroScale - small) * k)
    this.focusHero()
    this.thinDust(1 - unit((this.stageTime - DUST_THIN_AT_S) / DUST_THIN_S))
    if (this.inWorld) {
      this.thinHero(this.worldBuildsCover ? 0 : 1 - unit((this.stageTime - WORLD_AT_S) / WORLD_THIN_S))
    }
    this.setCaptionAlpha(unit((this.stageTime - CAPTION_FADE_AT_S) / CAPTION_FADE_S))
  }

  private updateClosing(): void {
    // Out of a world, the picture first comes back in the window; then all is as for any cover.
    const back = this.inWorld ? WORLD_BACK_S : 0
    if (this.inWorld) {
      this.thinHero(unit(this.stageTime / WORLD_BACK_S))
    }
    const k = easeInOutCubic(unit((this.stageTime - back) / CLOSE_HERO_S))
    const small = CARD_SIZE / HERO_UNIT
    if (k >= 1) {
      this.hideHero()
    } else {
      const cardPos = this.deckT.getWorldPosition()
      this.poseHero(vec3.lerp(this.heroFromPos, cardPos, k), this.heroScale + (small - this.heroScale) * k)
      this.focusHero()
    }
    this.setCaptionAlpha(1 - unit(this.stageTime / 0.4))
  }

  private poseHero(position: vec3, scale: number): void {
    this.heroT.setWorldPosition(position)
    this.heroT.setWorldScale(new vec3(scale, scale, scale))
  }

  /** Whether another script has a whole world for the cover that is showing. */
  private coverHasWorld(): boolean {
    return this.coverIsIn(this.worlds)
  }

  /** Whether the cover that is showing is one of `albums` (lower case; part of its name is enough). */
  private coverIsIn(albums: string[]): boolean {
    const album = (this.bundled ? this.beeAlbum : this.album).toLowerCase()
    return albums.some((world) => world.length > 0 && album.indexOf(world) >= 0)
  }

  /**
   * On the way into a world and back, the picture is the flat one, as solid as
   * `solid`: 1 whole, 0 gone. The one in depth can't thin, so it is put away.
   */
  private thinHero(solid: number): void {
    thin(this.heroMat.mainPass, solid)
    this.heroVisual.renderOrder = solid >= 1 ? PORTAL_INSIDE : PORTAL_OVER
    this.heroFlat.enabled = solid > 0
    if (this.spatialT) {
      this.spatialT.setLocalScale(new vec3(HERO_HIDDEN_SCALE, HERO_HIDDEN_SCALE, HERO_HIDDEN_SCALE))
    }
  }

  /** The loose pieces as solid as `solid`; at 0 they are no longer drawn. */
  private thinDust(solid: number): void {
    this.dust.fade(solid)
  }

  /**
   * The loose pieces either belong to the portal (`inside`: their home is its
   * picture, and like it they are seen only through the window) or are out in the room.
   */
  private holdPieces(inside: boolean): void {
    this.piecesIn = inside
    this.portal.hold(this.dustVisual, inside)
  }

  /**
   * The cover's depth is drawn as seen from one point. While the cover moves, that
   * point is kept at the wearer's eye, so it reads as one picture. Once it has
   * settled the point stays where it is, and moving the head shows the depth.
   */
  private focusHero(): void {
    const distance = this.camT.getWorldPosition().distance(this.heroT.getWorldPosition())
    this.frameOffset = -distance / (this.heroT.getWorldScale().x * this.spatialScale)
    if (this.spatial) {
      this.spatial.setFrameOffset(this.frameOffset)
    }
  }

  /**
   * The cover in depth stays enabled while hidden so its depth can load ahead of
   * the pull: it waits as a speck behind the cover.
   */
  private hideHero(): void {
    const behind = this.deckT.getWorldPosition().sub(this.deckT.forward.uniformScale(1))
    this.poseHero(behind, HERO_HIDDEN_SCALE)
  }

  private dustFrame(): DustFrame {
    // The pieces' home is the card, as big as it is. Taken by a pinch in the air, away
    // from the card, it is where they rose from. While a cover out in the world is
    // taken, that cover; while they belong to the portal, its picture, as big as it has grown.
    const away = this.away
    const eye = this.camT.getWorldPosition()
    const home: Home = this.piecesIn
      ? {
          position: this.heroT.getWorldPosition(),
          right: this.heroT.right,
          up: this.heroT.up,
          size: HERO_UNIT * this.heroT.getWorldScale().y,
        }
      : (away ??
        this.airHome ?? {
          position: this.deckT.getWorldPosition(),
          right: this.deckT.right,
          up: this.deckT.up,
          size: CARD_SIZE * this.cardSize,
        })
    return {
      cardPos: home.position,
      cardRight: home.right,
      cardUp: home.up,
      cardScale: home.size / CARD_SIZE,
      cloudPos: this.carryPos,
      camRight: this.camT.right,
      camUp: this.camT.up,
      glassesPos: eye.add(this.camT.back.uniformScale(GLASSES_AHEAD)).sub(this.camT.up.uniformScale(GLASSES_BELOW)),
    }
  }

  /** The bees' picture is the cover in depth, wherever it is and however big it has grown. */
  private beeFrame(): BeeFrame {
    const height = HERO_UNIT * this.heroT.getWorldScale().y
    return {
      centre: this.roomPos,
      coverPos: this.heroT.getWorldPosition(),
      coverRight: this.heroT.right,
      coverUp: this.heroT.up,
      coverWidth: (height * this.cover.getWidth()) / Math.max(1, this.cover.getHeight()),
      coverHeight: height,
      eye: this.camT.getWorldPosition(),
      camRot: this.camT.getWorldRotation(),
      camRight: this.camT.right,
      camUp: this.camT.up,
    }
  }

  /** Whether the picture that is showing is the one the bees come from. */
  get showsBeeCover(): boolean {
    const name = this.beeAlbum.trim().toLowerCase()
    return this.bundled || (name.length > 0 && this.album.toLowerCase().indexOf(name) >= 0)
  }

  // ---------------------------------------------------------------- the cover on the phone

  /** While the picture is out, a dim copy holds its place. */
  private updateGlow(dt: number): void {
    // The hand gestures take the picture from out in the world or the glasses, not from the card.
    const untouched =
      this.stage === Stage.Ready ||
      this.stage === Stage.LettingOut ||
      this.stage === Stage.IntoGlasses ||
      this.away !== null
    if (untouched) {
      this.cardGlow = 1
    } else {
      const out = this.stage === Stage.Carrying || this.stage === Stage.Opening || this.stage === Stage.Inside
      // On the way back the tiles land on a dark card, then the card takes over at full light.
      // A picture carried back lights the cover up while the hand is over it: let go there and it lands.
      const over = this.fromRoom && this.stage === Stage.Carrying && this.handAt !== null && this.overCover(this.handAt)
      const target = over ? 1 : out ? GHOST_GLOW : 0
      this.cardGlow += (target - this.cardGlow) * (1 - Math.exp(-GLOW_RATE * dt))
    }
    // On the phone the cover is drawn less solid, so that it reads as lying on the
    // screen, not as a bright tile over it. Its colours are not changed: it is blended,
    // colours scaled with it, over what is behind. Whole again, the material is as it was made.
    const solid = this.onPhone ? Math.min(1, Math.max(0.05, this.coverOpacityOnPhone)) : 1
    this.cardSolid += (solid - this.cardSolid) * (1 - Math.exp(-GLOW_RATE * dt))
    if (Math.abs(solid - this.cardSolid) < 0.004) {
      this.cardSolid = solid
    }
    if (Math.abs(this.cardGlow - this.shownGlow) > 0.002 || Math.abs(this.cardSolid - this.shownSolid) > 0.002) {
      this.shownGlow = this.cardGlow
      this.shownSolid = this.cardSolid
      const whole = this.cardSolid >= 1
      const light = this.cardGlow * this.cardSolid
      const pass = this.cardMat.mainPass
      pass.blendMode = whole ? this.wholeBlend : BlendMode.PremultipliedAlphaAuto
      pass.depthWrite = whole ? this.wholeDepthWrite : false
      pass.baseColor = new vec4(light, light, light, this.cardSolid)
    }
  }

  /** The label just above the cover's frame, and the reach hint above the label; both follow the cover's size. */
  private placeLabels(): void {
    const top = (CARD_SIZE / 2) * this.cardSize
    const base = top + LABEL_RISE * this.cardSize + LABEL_GAP
    this.label.root.getTransform().setLocalPosition(new vec3(0, base, 0))
    this.reachHint.getTransform().setLocalPosition(new vec3(0, base + this.label.height + REACH_ABOVE, 0))
  }

  private setHover(hovered: boolean, who: Interactor | null): void {
    this.hovered = hovered
    this.hoverer = who
    this.applyHover()
  }

  private applyHover(): void {
    const pinchable = this.stage === Stage.Ready || this.stage === Stage.Inside
    const s = (this.hovered && pinchable ? HOVER_SCALE : 1) * this.cardSize
    this.card.getTransform().setLocalScale(new vec3(s, s, s))
  }

  /**
   * Where the cover belongs: in front of the wearer, a little below the eye line,
   * and lower while the room is open.
   */
  private placeDeck(now: boolean): void {
    const head = this.camT.getWorldPosition()
    let look = flat(this.camT.back)
    look = look.length > 0.001 ? look.normalize() : new vec3(0, 0, -1)
    const open = this.stage === Stage.Opening || this.stage === Stage.Inside
    this.glideToPos = new vec3(
      head.x + look.x * CARD_DISTANCE,
      head.y - (open ? CARD_BELOW_EYE_INSIDE : CARD_BELOW_EYE),
      head.z + look.z * CARD_DISTANCE,
    )
    this.glideToRot = facingBack(look)
    if (now) {
      this.glide = 1
      this.deckT.setWorldPosition(this.glideToPos)
      this.deckT.setWorldRotation(this.glideToRot)
    } else {
      this.glide = 0
      this.glideFromPos = this.deckT.getWorldPosition()
      this.glideFromRot = this.deckT.getWorldRotation()
    }
  }

  /**
   * The cover stands in for the phone, so it comes along: when the wearer has walked
   * away from it, or (before the pull) has looked away from it, it glides back in front.
   */
  private keepDeckInReach(dt: number): void {
    if (this.ridePhone(dt)) {
      this.strayTime = 0
      return
    }
    if (this.glide < 1) {
      this.glide = Math.min(1, this.glide + dt / GLIDE_S)
      const k = easeInOutCubic(this.glide)
      this.deckT.setWorldPosition(vec3.lerp(this.glideFromPos, this.glideToPos, k))
      this.deckT.setWorldRotation(quat.slerp(this.glideFromRot, this.glideToRot, k))
      return
    }
    if (this.stage !== Stage.Ready && this.stage !== Stage.Inside) {
      this.strayTime = 0
      return
    }
    const toDeck = flat(this.deckT.getWorldPosition().sub(this.camT.getWorldPosition()))
    const distance = toDeck.length
    let strayed = distance > STRAY_FAR || distance < STRAY_NEAR
    if (!strayed && this.stage === Stage.Ready) {
      const look = flat(this.camT.back)
      strayed = look.length > 0.001 && look.angleTo(toDeck) * MathUtils.RadToDeg > STRAY_ANGLE_DEG
    }
    this.strayTime = strayed ? this.strayTime + dt : 0
    if (this.strayTime > STRAY_PATIENCE_S) {
      this.strayTime = 0
      this.placeDeck(false)
    }
  }

  /**
   * While the cover waits to be pulled, and while it is being pulled, it rides on the
   * phone's own picture if the song source is tracking one: there, at that picture's
   * size, turned as the phone is (or to the wearer, if the source can't tell). So it
   * is pulled off the phone. True while it rides.
   *
   * The cover is put where the source says, each frame, with nothing in between. The
   * source has already steadied the pose and carried it on to where the phone is by
   * now; following that again, however closely, would make the cover trail the phone.
   */
  private ridePhone(dt: number): boolean {
    const pullable = this.stage === Stage.Ready || this.stage === Stage.Carrying || this.stage === Stage.Returning
    const seen = pullable && this.source ? this.source.cardAt() : null
    if (seen) {
      this.phoneSpot = seen
      this.phoneSeenAt = this.clock
    }
    const spot = pullable && this.clock - this.phoneSeenAt <= PHONE_LOST_S ? this.phoneSpot : null
    const size = spot ? spot.size / CARD_SIZE : 1
    const turned = spot !== null && spot.rotation !== undefined
    if ((spot !== null) !== this.onPhone || (spot !== null && turned !== this.rideTurned)) {
      // Onto the phone, or from one way of finding it to another: a short way there, not a jump.
      this.rideIn = 0
      this.rideFromPos = this.deckT.getWorldPosition()
      this.rideFromRot = this.deckT.getWorldRotation()
      this.rideTurned = turned
    }
    if ((spot !== null) !== this.onPhone) {
      this.onPhone = spot !== null
      const shape = Shape.createBoxShape()
      shape.size = this.onPhone
        ? new vec3(CARD_SIZE * PHONE_PINCH_WIDE, CARD_SIZE * PHONE_PINCH_WIDE, PHONE_PINCH_DEEP / size)
        : new vec3(CARD_SIZE, CARD_SIZE, CARD_THICK)
      this.cardCollider.shape = shape
      if (this.controls) {
        this.controls.enabled = !this.onPhone // they would hang under the phone
      }
      if (this.stage === Stage.Ready) {
        this.hint.text = this.onPhone ? HINT_PHONE : HINT_READY
      }
      print(`${LOG_TAG} ${this.onPhone ? "Cover on the phone" : "Cover off the phone"}`)
      if (!this.onPhone) {
        this.phoneSpot = null
        this.placeDeck(false)
      }
    }
    if (Math.abs(size - this.cardSize) > 0.001) {
      this.cardSize += (size - this.cardSize) * (1 - Math.exp(-PHONE_SIZE_RATE * dt))
      this.applyHover()
    }
    if (spot === null) {
      return false
    }
    const toward = spot.position.sub(this.camT.getWorldPosition())
    const rotation = spot.rotation ?? (toward.length > 1 ? facingBack(toward.normalize()) : this.deckT.getWorldRotation())
    if (this.rideIn < 1) {
      this.rideIn = Math.min(1, this.rideIn + dt / PHONE_SETTLE_S)
      const k = easeOutCubic(this.rideIn)
      this.deckT.setWorldPosition(vec3.lerp(this.rideFromPos, spot.position, k))
      this.deckT.setWorldRotation(quat.slerp(this.rideFromRot, rotation, k))
    } else {
      this.deckT.setWorldPosition(spot.position)
      this.deckT.setWorldRotation(rotation)
    }
    this.glide = 1 // riding ends any glide
    return true
  }

  // ---------------------------------------------------------------- the picture and the music

  /** Puts a picture on the cover, the dust and the portal. `album` is its album's name, if known. */
  private showCover(texture: Texture, album: string): void {
    this.cover = texture
    this.album = album
    this.bundled = texture.isSame(this.fallbackCover)
    this.cardMat.mainPass.baseTex = texture
    if (this.away === null) {
      this.dustMat.mainPass.baseTex = texture // while a cover out in the world is taken, the dust shows it
    }
    this.heroMat.mainPass.baseTex = texture
    const aspect = texture.getWidth() / Math.max(1, texture.getHeight())
    this.heroFlat.getTransform().setLocalScale(new vec3(HERO_UNIT * aspect, HERO_UNIT, 1))
  }

  /** Asks for the depth version of the picture now showing; the flat one stands in meanwhile. */
  private requestDepth(): void {
    this.depthPending = false
    this.depthTries = 0
    this.depthShown = false
    this.heroFlat.enabled = !this.inWorld || this.heroFlat.enabled // in a world it has thinned away
    const busy = this.clock - this.depthAskedAt < DEPTH_STALL_BUSY_S
    this.askForDepth(this.cover, busy ? DEPTH_STALL_BUSY_S : DEPTH_STALL_S)
  }

  private askForDepth(texture: Texture, stallLimit: number): void {
    if (this.spatial) {
      this.depthWait = 0
      this.depthStall = 0
      this.depthStallLimit = stallLimit
      this.depthAskedAt = this.clock
      this.spatial.setImage(texture)
    }
  }

  /**
   * A refused request ends without an answer, so the failure signals are a request
   * that is no longer under way, and silence. The component skips a picture it was
   * already given: a retry sends a copy.
   */
  private watchDepth(dt: number): void {
    if (this.depthPending && (this.clock >= FIRST_COVER_WAIT_S || !this.spotify)) {
      this.requestDepth()
    }
    if (this.depthWait < 0) {
      return
    }
    this.depthWait += dt
    const stalled = this.depthUnderWay !== null && !this.depthUnderWay()
    this.depthStall = stalled ? this.depthStall + dt : 0
    if (this.depthStall < this.depthStallLimit && this.depthWait < DEPTH_PATIENCE_S) {
      return
    }
    if (this.depthTries >= DEPTH_RETRIES) {
      this.depthWait = -1
      print(`${LOG_TAG} No depth for this cover; it stays flat`)
      return
    }
    this.depthTries++
    print(`${LOG_TAG} No depth yet, asking again (${this.depthTries} of ${DEPTH_RETRIES})`)
    this.askForDepth(ProceduralTextureProvider.createFromTexture(this.cover), DEPTH_STALL_S)
  }

  private onDepth(status: number): void {
    if (status !== 1) {
      print(`${LOG_TAG} Depth request failed (status ${status})`)
      this.depthWait = DEPTH_PATIENCE_S // retry on the next frame, if any tries are left
      return
    }
    this.depthWait = -1
    this.depthShown = true
    if (!this.inWorld) {
      this.heroFlat.enabled = false
    }
    this.spatial.setFrameOffset(this.frameOffset)
    // The mesh is a small square that the shader blows up to the frame's size. Culled
    // by its own bounds, the whole cover would vanish when its middle leaves the view.
    const pass = this.spatial.material.mainPass
    pass.frustumCullMode = FrustumCullMode.UserDefinedAABB
    pass.frustumCullMin = new vec3(-100000, -100000, -100000)
    pass.frustumCullMax = new vec3(100000, 100000, 100000)
    this.portal.confine(this.spatial.getSceneObject(), true)
    print(`${LOG_TAG} Cover has depth`)
  }

  private onTrack(title: string, artist: string, playing: boolean, url: string, album: string): void {
    if (this.clock < this.holdCoverUntil && url !== this.coverUrl) {
      return // the song before the one just taken in, until Spotify catches up
    }
    this.playing = playing
    this.keepMusicStarted(playing)
    this.caption.text = artist ? `${title}\n${artist}` : title
    this.label.setSong(title, artist)
    if (!url || url === this.coverUrl) {
      return
    }
    print(`${LOG_TAG} Now playing: ${title} by ${artist}`)
    this.loadCover(url, album)
  }

  private loadCover(url: string, album: string): void {
    this.coverUrl = url
    const resource = this.internetModule.makeResourceFromUrl(url)
    this.remoteMediaModule.loadResourceAsImageTexture(
      resource,
      (texture) => {
        if (url !== this.coverUrl) {
          return // a newer track came in while this one was loading
        }
        this.showCover(texture, album)
        this.requestDepth()
      },
      (error) => print(`${LOG_TAG} Cover download failed: ${error}`),
    )
  }

  private pollSpotify(dt: number): void {
    if (!this.spotify) {
      return
    }
    this.pollIn -= dt
    if (this.pollIn <= 0) {
      this.pollIn = POLL_S
      if (this.spotify.isLoggedIn()) {
        this.spotify.refreshNowPlaying()
      }
    }
  }

  private startMusic(): void {
    if (!this.spotify || !this.spotify.isLoggedIn()) {
      return
    }
    // Opening the room always presses play, so closing it always pauses: the music follows the
    // wearer's pinches, not the last Spotify check, which can be seconds old.
    this.startedMusic = true
    this.playing = true
    this.heardPlaying = false
    this.playTries = 1
    this.playPressedAt = getTime()
    this.spotify.play()
    this.pollIn = 1.5 // see the track, and its cover, soon after it starts
  }

  /**
   * Opening the room presses play once, and that one request can be lost or answered late: the
   * room would stay silent. Until Spotify has said "playing" once, play is pressed again. Pressing
   * it on a song that already plays changes nothing, so a late answer does no harm. After that the
   * music is left alone: a pause then is somebody's choice.
   */
  private keepMusicStarted(playing: boolean): void {
    if (!this.startedMusic || this.heardPlaying) return
    if (playing) {
      this.heardPlaying = true
      return
    }
    if (this.playTries >= PLAY_TRIES || getTime() - this.playPressedAt < PLAY_AGAIN_S) return
    this.playTries++
    this.playPressedAt = getTime()
    print(`${LOG_TAG} Spotify still says paused: pressing play again (${this.playTries} of ${PLAY_TRIES})`)
    this.spotify.play()
    this.pollIn = 1.5
  }

  /** Leaves the music as it was before the pull. */
  private stopMusic(): void {
    if (this.startedMusic && this.spotify) {
      this.spotify.pause()
      this.pollIn = 1.5
    }
    this.startedMusic = false
  }

  // ---------------------------------------------------------------- the scene around it

  /** What the scene does not hand over is looked for in it; the stand-in cover is made if there is none. */
  private findUnwired(): void {
    this.spotify = this.spotify ?? findInScene((obj) => obj.getComponent(SpotifyController.getTypeName()))
    this.spatialImage = this.spatialImage ?? findInScene(spatialImageOn)
    if (!this.controls) {
      const panel = findInScene((obj) => obj.getComponent(SpotifyPanel.getTypeName()))
      this.controls = panel ? panel.getSceneObject() : null
    }
    this.standInCover =
      this.standInCover ??
      findInScene((obj) => obj.getComponent(StandInCover.getTypeName())) ??
      this.child("StandInCover", this.sceneObject).createComponent(StandInCover.getTypeName())
  }

  /**
   * The scene's other ways of showing the cover are switched off, so there is one
   * cover and nothing else moves it: the script that sends Spotify's cover to the
   * Spatial Image, the particle burst with its fly-in, and the flat picture the
   * Spatial Image package draws while the depth is made (the card is that now).
   */
  private takeOver(spatialObject: SceneObject): void {
    const feeder = findInScene((obj) => obj.getComponent(AlbumArtSpatializer.getTypeName()))
    if (feeder) {
      feeder.enabled = false
    }
    const burst = findInScene((obj) => obj.getComponent(CoverParticleTransition.getTypeName()))
    if (burst) {
      burst.getSceneObject().enabled = false
    }
    const flyIn = findInScene((obj) => obj.getComponent(SpatialImageImmersion.getTypeName()))
    if (flyIn) {
      flyIn.enabled = false
    }
    for (const script of spatialObject.getComponents("Component.ScriptComponent")) {
      const flat = (script as ScriptComponent & {flatImage?: Image}).flatImage
      if (flat) {
        flat.getSceneObject().enabled = false
      }
    }
  }

  // ---------------------------------------------------------------- construction

  private child(name: string, parent: SceneObject): SceneObject {
    const obj = global.scene.createSceneObject(name)
    obj.setParent(parent)
    return obj
  }

  private quad(name: string, parent: SceneObject, mesh: RenderMesh, material: Material): SceneObject {
    const obj = this.child(name, parent)
    const visual = obj.createComponent("Component.RenderMeshVisual")
    visual.mesh = mesh
    visual.mainMaterial = material
    return obj
  }

  private text(name: string, parent: SceneObject, size: number): Text {
    const text = this.child(name, parent).createComponent("Component.Text")
    text.size = size
    text.horizontalAlignment = HorizontalAlignment.Center
    text.verticalAlignment = VerticalAlignment.Center
    return text
  }

  private setCaptionAlpha(alpha: number): void {
    this.caption.textFill.color = new vec4(1, 1, 1, alpha)
    this.caption.getSceneObject().enabled = alpha > 0.01
  }
}

/**
 * Snap's Spatial Image component on this object, or null. It is a packed script with
 * no class to ask for, so it is known by what it can do.
 */
function spatialImageOn(obj: SceneObject): ScriptComponent | null {
  for (const script of obj.getComponents("Component.ScriptComponent")) {
    const able = script as Partial<SpatialImageComponent>
    if (typeof able.setImage === "function" && typeof able.setFrameOffset === "function" && able.onLoaded) {
      return script
    }
  }
  return null
}

// ------------------------------------------------------------------ helpers

/** The first thing `pick` finds on a scene object, going through the scene in hierarchy order; or null. */
function findInScene<T>(pick: (obj: SceneObject) => T | null): T | null {
  const visit = (obj: SceneObject): T | null => {
    const here = pick(obj)
    if (here) {
      return here
    }
    for (let i = 0; i < obj.getChildrenCount(); i++) {
      const found = visit(obj.getChild(i))
      if (found) {
        return found
      }
    }
    return null
  }
  for (let i = 0; i < global.scene.getRootObjectsCount(); i++) {
    const found = visit(global.scene.getRootObject(i))
    if (found) {
      return found
    }
  }
  return null
}

/** Collider first, then the Interactable, so IK registers the collider with it. */
function addInteractable(obj: SceneObject, colliderSize: vec3): Interactable {
  const collider = obj.createComponent("Physics.ColliderComponent")
  const shape = Shape.createBoxShape()
  shape.size = colliderSize
  collider.shape = shape
  collider.fitVisual = false
  const interactable = obj.createComponent(Interactable.getTypeName())
  interactable.targetingMode = 3 // Direct + Indirect
  interactable.allowMultipleInteractors = false
  return interactable
}

/** A 1 x 1 square facing +Z, with the picture upright on it. */
function unitQuad(): RenderMesh {
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16
  builder.appendVerticesInterleaved([-0.5, -0.5, 0, 0, 0, 0.5, -0.5, 0, 1, 0, 0.5, 0.5, 0, 1, 1, -0.5, 0.5, 0, 0, 1])
  builder.appendIndices([0, 1, 2, 0, 2, 3])
  builder.updateMesh()
  return builder.getMesh()
}

function inputName(interactor: Interactor): string {
  return InteractorInputType[interactor.inputType] ?? `input ${interactor.inputType}`
}

/** The rotation of something standing along `out` from the wearer, its face (+Z) turned back to them. */
function facingBack(out: vec3): quat {
  return quat.lookAt(out.uniformScale(-1), vec3.up())
}

function flat(v: vec3): vec3 {
  return new vec3(v.x, 0, v.z)
}

function unit(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

function easeOutCubic(u: number): number {
  const inv = 1 - u
  return 1 - inv * inv * inv
}

function easeInOutCubic(u: number): number {
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
}

function fmt(v: vec3): string {
  return `(${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)})`
}

/** Makes what `pass` draws as solid as `solid`: 1 whole; less, and what is behind it shows through. */
function thin(pass: Pass, solid: number): void {
  const whole = solid >= 1
  pass.blendMode = whole ? BlendMode.Disabled : BlendMode.PremultipliedAlphaAuto
  pass.depthWrite = whole
  pass.baseColor = new vec4(solid, solid, solid, solid)
}
