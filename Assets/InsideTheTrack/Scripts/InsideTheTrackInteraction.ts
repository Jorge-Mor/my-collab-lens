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
import {isTogetherGuest, togetherCount, togetherRole} from "../../Together/Scripts/TogetherRole"
import {coverMoment, setCoverBusy} from "./CoverBusy"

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
// Together: handed over, the pieces fly from the hand to the parcel's spot (P4: within 1.2 s).
const TOSS_S = 0.9
const TOSS_STAGGER_S = 0.25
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
// P8: joined, the way out says it closes for the others too. Solo: HINT_INSIDE, as always (S1).
const HINT_INSIDE_BOTH = "Pinch here to put it back for both"
const HINT_INSIDE_ALL = "Pinch here to put it back for everyone"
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
// A pinch this near a button row (the Spotify controls, the Together pill) is a missed press,
// not a pull: the row may grow or move under the finger and leave it pointing at nothing.
const NO_AIR_PAD = 4 // cm round what is drawn
const AIR_ON_CARD = 0.75 // of the card's size: a pinch this near its middle takes the pieces from the card itself

/** A cover's place: where the loose pieces lie as its picture. */
export type Home = {position: vec3; right: vec3; up: vec3; size: number}

// The cover riding on a phone the song source is tracking (SongSource.cardAt).
const HINT_PHONE = "Pinch the cover and pull it off your phone"
const PHONE_FOLLOW_RATE = 18 // 1/s: how closely the cover keeps to the phone
const PHONE_SIZE_RATE = 8 // 1/s: the cover shrinking to the phone's picture, and growing back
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

/**
 * Button rows a pinch in the air must leave alone: a pinch on them, or near what they draw,
 * is theirs. Inside the Track adds its Spotify controls; Together adds its pill.
 */
export const buttonRows: SceneObject[] = []

/**
 * Objects with their own Interactable whose pinch is theirs, never an air pull of the cover (the
 * Together parcel). Unlike buttonRows only a pinch that targets them counts: nothing near them is
 * refused, so a pull toward the wearer they stand by still works (N4).
 */
export const ownTargets: SceneObject[] = []

/** Another wearer's open world, in this device's world space (Together). */
export type SharedOpen = {drop: vec3; head: vec3; out: vec3; by: string; world: boolean | null}

/** Together's hand-over (TogetherParcel). Null when solo. */
export interface HandOver {
  /** Who the cover goes to if let go now (drop and this wearer's head, world space), or null. */
  aimed(drop: vec3, head: vec3): {id: string; name: string} | null
  /** Let go while aimed: where the parcel will wait (world), for the pieces to fly to. Null: no hand-over. */
  give(to: {id: string; name: string}, drop: vec3, head: vec3): Home | null
  /** This wearer's carry from a parcel ended: opened (true) or back to the parcel (false). */
  parcelDone(opened: boolean): void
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
  private shownGlow = -1

  private grabId = 0
  private grabber: Interactor | null = null
  private grabDistance = CARD_DISTANCE
  private carryPos = vec3.zero()
  private pinchedAt: vec3 | null = null // where the hand was when the carry began
  private handAt: vec3 | null = null // where it is now
  private lostTriggerTime = 0
  private lostHandTime = 0
  // Both hands: how long each has pinched, and whether the glasses say it holds a phone.
  private airHands: {hand: TrackedHand; held: number; holdsPhone: boolean; onUi: boolean}[] = []
  private airHand: TrackedHand | null = null // the hand that took the cover by a pinch in the air
  private airHome: Home | null = null // where its pieces rose from, when not from the card
  private airOpenTime = 0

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
  private depthPending = true
  private depthWait = -1 // seconds since depth was asked for; -1 when not waiting
  private depthTries = 0
  private depthStall = 0
  private depthStallLimit = DEPTH_STALL_S
  private depthAskedAt = -DEPTH_STALL_BUSY_S
  private depthUnderWay: (() => boolean) | null = null
  private playing = false
  private startedMusic = false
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
  private inWorld = false // what is open, or opening, is such a world and not a room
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
   */
  offerWorld(album: string): void {
    this.worlds.push(album.trim().toLowerCase())
    print(`${LOG_TAG} A world is on offer for "${album}"`)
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

  /** The album whose whole world opens with the portal now; "" if just the picture. */
  get worldAlbum(): string {
    return this.inWorld ? this.coverAlbum : ""
  }

  /** The album the cover showing belongs to: the bundled picture is the bee album's. */
  get coverAlbum(): string {
    return this.bundled ? this.beeAlbum : this.album
  }

  /** The address of the cover picture showing, "" for the bundled one (Together compares covers by it, N3). */
  get coverImageUrl(): string {
    return this.coverUrl
  }

  /** Whether what is open, or opening, is a whole world rather than a room. */
  get opensWorld(): boolean {
    return this.inWorld
  }

  /** Where the eyes of the wearer who opened the portal were (this wearer's, or another's in Together). */
  get openerHead(): vec3 {
    return this.roomPos
  }

  // ---------------------------------------------------------------- Together (null/unused when solo)

  /** This wearer opened the portal: drop, head and level direction out, in world space. */
  public onOpened: ((drop: vec3, head: vec3, out: vec3) => void) | null = null
  /** This wearer closed the portal. False: a stale close, nothing sent; the music stays on (N2). */
  public onClosed: (() => boolean) | null = null
  /**
   * A world another wearer opened, still open for everyone; null if none. Asked when this wearer
   * lets go to open: they join that world where it stands instead of moving it (M10).
   */
  public sharedOpen: (() => SharedOpen | null) | null = null
  private closeWhenInside: string | null = null // by whom: a close from afar that came while Opening, done once Inside
  /** Together: hands the cover to another wearer the hand points at. */
  public handOver: HandOver | null = null
  private aimedAt: {id: string; name: string} | null = null // while Carrying
  private fromParcel = false // this carry rose from a parcel handed to this wearer
  private tossing = false // Returning to a parcel's spot, not the card

  /** The picture on the card now (a parcel shows it). */
  get coverPicture(): Texture {
    return this.cover
  }

  /**
   * Together: this wearer pinched a parcel handed to them. As a pinch on the card, the carry
   * follows that interactor (hand or mouse); the pieces rise from the parcel, not the card.
   */
  takeParcel(interactor: Interactor, home: Home): boolean {
    if (this.stage !== Stage.Ready) {
      if (this.stage === Stage.Carrying) {
        this.say("Let go of your cover first")
      } else if (this.stage === Stage.Opening || this.stage === Stage.Inside || this.stage === Stage.Closing) {
        this.say("Close the portal to open it")
      }
      return false
    }
    this.grabber = interactor
    this.airHand = null
    this.airHome = home
    this.fromParcel = true
    this.grabDistance = interactor.startPoint ? interactor.startPoint.distance(home.position) : CARD_DISTANCE
    this.lift(home.position, `${inputName(interactor)}, parcel`, interactor.targetHitPosition ?? home.position)
    return true
  }

  /** The parcel's own interactable: its pinch ended (let go) or was cancelled (back to the parcel). */
  parcelReleased(interactor: Interactor, ended: boolean): void {
    if (this.stage !== Stage.Carrying || !this.fromParcel || interactor !== this.grabber) {
      return
    }
    if (ended) {
      this.letGo()
    } else {
      this.sendHome("pinch canceled")
    }
  }

  /**
   * Another wearer opened the portal: it grows here at the same spot, as for them (no carry,
   * no music: their open asked for it). Only from Ready; false if this wearer is busy.
   */
  openFromAfar(drop: vec3, head: vec3, out: vec3, by: string, world: boolean | null = null): boolean {
    if (this.stage !== Stage.Ready) {
      print(`${LOG_TAG} Not opening for ${by}: ${this.stage}`)
      return false
    }
    this.openAt(drop, head, out, false, by, world)
    return true
  }

  /** Another wearer closed the portal: it closes here too, without touching the music. */
  closeFromAfar(by: string): boolean {
    if (this.stage === Stage.Opening) {
      // Mid-opening the picture is still small: closing now would pop it to full size first.
      this.closeWhenInside = by // a string, even an empty name: null is "none" (N1)
      return true
    }
    if (this.stage !== Stage.Inside) {
      return false
    }
    this.closeAs(false, by)
    return true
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
    // The picture is seen through the portal, and so is all that stands behind it.
    this.portal = new Portal(this.hero, this.coverMaterial, HERO_UNIT)
    this.portal.confine(this.heroFlat, true)
    this.portal.object.enabled = false
    this.caption = this.text("TrackCaption", this.sceneObject, 80)
    this.captionT = this.caption.getTransform()
    this.setCaptionAlpha(0)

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
    this.cardInteractable.onTriggerStart.add((e) => {
      coverMoment() // a card pinch: the row below it ignores presses a moment (CoverBusy)
      this.onPinch(e)
    })
    this.cardInteractable.onTriggerEnd.add((e) => {
      coverMoment()
      this.onLetGo(e)
    })
    this.cardInteractable.onTriggerEndOutside.add((e) => {
      coverMoment()
      this.onLetGo(e)
    })
    this.cardInteractable.onTriggerCanceled.add((e) => {
      coverMoment()
      this.onPinchLost(e)
    })
    this.airHands = [IK.HandInputData.getHand("right"), IK.HandInputData.getHand("left")].map((hand) => {
      const each = {hand, held: 0, holdsPhone: false, onUi: false}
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
        each.onUi = false
        continue
      }
      // A pinch on a button (the Together pill, the Spotify row) is that button's, not the air's:
      // looked at until the pinch would count, as the button may be targeted a frame late.
      if (!each.onUi && each.held < AIR_HOLD_S) each.onUi = this.pinchOnUi(hand)
      if (each.onUi) continue
      const before = each.held
      each.held += dt
      // Once for each pinch, when it has held. A pinch that takes nothing says why in the
      // log: on the glasses that is the only way to tell an unseen pinch from a refused one.
      if (before >= AIR_HOLD_S || each.held < AIR_HOLD_S || this.stage !== Stage.Ready) {
        continue
      }
      if (!this.deck.enabled) {
        print(`${LOG_TAG} Pinch in the air ignored: no cover is up to pull yet`)
        continue
      }
      const at = tipsOf(hand)
      const to = at.sub(eye)
      const aim = to.normalize().dot(this.camT.back)
      if (to.length < AIR_NEAR || to.length > AIR_FAR || aim < AIR_CONE) {
        const off = Math.acos(Math.min(1, aim)) * MathUtils.RadToDeg
        print(`${LOG_TAG} Pinch in the air ignored: ${to.length.toFixed(0)} cm out, ${off.toFixed(0)} deg off the line of sight`)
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
   * True if this pinch is a button row's: the hand's interactor is on one of its buttons, or the
   * pinch is within NO_AIR_PAD of what a row draws (a missed press). Other interactables (the
   * bees) don't count: solo stays as it was.
   */
  private pinchOnUi(hand: TrackedHand): boolean {
    const rows = buttonRows.filter((row) => row && !isNull(row) && row.isEnabledInHierarchy)
    const owners = ownTargets.filter((obj) => obj && !isNull(obj) && obj.isEnabledInHierarchy)
    if (rows.length === 0 && owners.length === 0) return false
    const side = hand.handType === "left" ? InteractorInputType.LeftHand : InteractorInputType.RightHand
    // This hand's interactors only: the editor's mouse rests wherever the cursor was left (N5).
    for (const interactor of IK.InteractionManager.getInteractorsByType(side)) {
      const target = interactor.currentInteractable
      if (target && target !== this.cardInteractable) {
        const on = target.getSceneObject()
        if (underAny(on, rows) || underAny(on, owners)) return true
      }
      // Its ray passing just by a row: a press that missed, as the row grew under it.
      const from = interactor.startPoint
      const along = interactor.direction
      if (!target && from && along && rows.some((row) => rayNearDrawn(row, from, along, NO_AIR_PAD))) return true
    }
    const tip = tipsOf(hand)
    return rows.some((row) => nearDrawn(row, tip, NO_AIR_PAD))
  }

  /** The cover's pieces leave it, from `from`, for the hand that pinched; first those nearest `pinched`. */
  private lift(from: vec3, who: string, pinched: vec3): void {
    this.grabId++
    this.aimedAt = null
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
    if (pulled < MIN_PULL) {
      this.sendHome(`let go ${pulled.toFixed(0)} cm from where it was pinched`)
      return
    }
    // Together: let go while pointing at another wearer, and the cover goes to them (D7).
    const to = this.aimedAt
    const home = to && this.handOver ? this.handOver.give(to, this.carryPos, this.camT.getWorldPosition()) : null
    if (to && home) {
      this.toss(home, to.name)
      return
    }
    if (this.fromParcel && this.handOver) {
      this.handOver.parcelDone(true)
    }
    this.fromParcel = false
    this.open()
  }

  /** Handed over: the pieces fly from the hand to the parcel's spot; this wearer's card is back in Ready. */
  private toss(home: Home, name: string): void {
    this.grabber = null
    this.airHand = null
    this.airHome = home // dustFrame() sends the pieces there
    this.aimedAt = null
    this.fromParcel = false // passed on: give() has replaced that parcel with the new one
    this.tossing = true
    this.dust.begin(DustPlace.Card, TOSS_S, TOSS_STAGGER_S)
    this.hint.text = ""
    this.setStage(Stage.Returning, `handed to ${name}`)
  }

  private onPinchLost(e: InteractorEvent): void {
    if (this.stage === Stage.Carrying && e.interactor === this.grabber) {
      this.sendHome("pinch canceled")
    }
  }

  /** The cloud goes back on the cover; nothing opens. */
  private sendHome(reason: string): void {
    if (this.fromParcel && this.handOver) {
      this.handOver.parcelDone(false) // the pieces go back to the parcel (airHome), which waits again
    }
    this.fromParcel = false
    this.grabber = null
    this.airHand = null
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
    // Together: a world is already open for everyone. This wearer's pieces burst from the hand,
    // and they step into that world where it stands; it does not move for the others.
    const shared = this.sharedOpen ? this.sharedOpen() : null
    if (shared) {
      this.openAt(shared.drop, shared.head, shared.out, false, shared.by, shared.world, drop)
      return
    }
    this.openAt(drop, head, out.normalize(), true, "")
  }

  /**
   * The portal opens for a drop at `drop` by a wearer whose eyes were at `head`, looking
   * level along `out`. `local`: this wearer's own drop; otherwise another wearer's, `by` (Together).
   * Never inferred from `by`: a wearer's name can be empty (N1).
   */
  private openAt(
    drop: vec3,
    head: vec3,
    out: vec3,
    local: boolean,
    by: string,
    world: boolean | null = null,
    burstAt: vec3 | null = null,
  ): void {
    this.roomOut = out
    // Another wearer's open: their world or room, not what this device's cover would choose (I1).
    this.inWorld = local || world === null ? this.coverHasWorld() : world
    this.closeWhenInside = null

    // Frozen here: nothing below follows the hand, the head or the cover again.
    this.grabber = null
    this.airHand = null
    this.airHome = null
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
    if (local) {
      const away = drop.sub(head)
      this.dust.burst(drop, away.length > 1 ? away.normalize() : this.camT.back, BURST_S, BURST_STAGGER_S)
      this.startMusic()
    } else {
      if (burstAt) {
        // This wearer let go while the shared world stood open: their own pieces still burst.
        const away = burstAt.sub(this.camT.getWorldPosition())
        this.dust.burst(burstAt, away.length > 1 ? away.normalize() : this.camT.back, BURST_S, BURST_STAGGER_S)
      }
      this.carryPos = drop // where it was dropped, for the scripts that read it (RevealOnDrop)
      this.startedMusic = false // the opener's open asked for the music
    }
    this.hint.text = ""
    this.setStage(
      Stage.Opening,
      local ? `dropped at ${fmt(drop)}` : burstAt ? `joined ${by}'s open world` : `opened by ${by}`,
    )
    this.placeDeck(false)
    this.updateOpening()
    if (local && this.onOpened) {
      this.onOpened(drop, head, out)
    }
  }

  private close(): void {
    this.closeAs(true, "")
  }

  /** The portal closes: `local`, this wearer pinched the cover; otherwise another wearer, `by`, did (Together). */
  private closeAs(local: boolean, by: string): void {
    this.holdPieces(false)
    this.thinDust(1) // the pieces are back, to fly home
    this.dust.begin(DustPlace.Card, CLOSE_DUST_S, CLOSE_STAGGER_S)
    this.heroFromPos = this.heroT.getWorldPosition()
    this.hint.text = ""
    if (local) {
      // Together: whoever closes pauses, once, for everyone (they may not be the one who opened).
      // Told first: a stale close (a newer world stands) sends nothing and leaves the music on (N2).
      const sent = this.onClosed ? this.onClosed() : true
      if (sent) {
        if (togetherRole() !== "solo") {
          this.startedMusic = true
        }
        this.stopMusic()
      }
    } else {
      this.startedMusic = false
    }
    this.setStage(Stage.Closing, local ? "pinched the cover" : `closed by ${by}`)
    this.placeDeck(false)
  }

  private enterReady(): void {
    this.closeWhenInside = null
    this.aimedAt = null
    this.fromParcel = false
    this.tossing = false
    this.holdPieces(false)
    this.thinDust(1)
    this.airHome = null
    if (this.inWorld) {
      this.inWorld = false
      thin(this.heroMat.mainPass, 1)
      this.heroVisual.renderOrder = PORTAL_INSIDE
      this.heroFlat.enabled = !this.depthShown
      if (this.spatialT) {
        this.spatialT.setLocalScale(new vec3(this.spatialScale, this.spatialScale, this.spatialScale))
      }
    }
    this.dust.visible = false
    if (this.bees) {
      this.bees.hide()
    }
    this.hideHero()
    this.portal.object.enabled = false
    this.setCaptionAlpha(0)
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

  private setStage(stage: Stage, why: string): void {
    this.stage = stage
    this.stageTime = 0
    // The buttons below the card ignore presses while it moves, and a moment after (CoverBusy).
    setCoverBusy(stage !== Stage.Ready && stage !== Stage.Inside)
    coverMoment()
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
    if (kind === Reach.TakeIn && isTogetherGuest()) {
      return false // a Together guest doesn't take songs in: the host's Spotify plays for everyone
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

  /** Together's words on the label line, as the Lens's own news ("<A> opened <album>", "<B> is here"). */
  tell(words: string, seconds: number = SAY_S): void {
    this.say(words, seconds)
  }

  /** The card's hint inside: the way out, and whom it closes for (P8). */
  private insideHint(): string {
    const wearers = togetherCount()
    return wearers >= 3 ? HINT_INSIDE_ALL : wearers === 2 ? HINT_INSIDE_BOTH : HINT_INSIDE
  }

  /** The instruction for the next gesture, unless there is news to show. */
  private updateReachHint(dt: number): void {
    this.sayTime -= dt
    let words = ""
    if (this.sayTime > 0) {
      words = this.sayText
    } else if (this.stage === Stage.Ready && !this.onPhone) {
      words = this.tookIn ? REACH_LET : REACH_TAKE
    }
    if (this.reachHint.text !== words) {
      this.reachHint.text = words
    }
  }

  // ---------------------------------------------------------------- frame

  private onUpdate(): void {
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

    switch (this.stage) {
      case Stage.Carrying:
        this.updateCarry(dt)
        break
      case Stage.Returning:
        if (this.stageTime >= (this.tossing ? TOSS_S + TOSS_STAGGER_S : RETURN_S + RETURN_STAGGER_S)) {
          this.enterReady()
        }
        break
      case Stage.Opening:
        this.updateOpening()
        if (this.stageTime >= OPEN_S) {
          this.hint.text = this.insideHint()
          this.setStage(Stage.Inside, "")
          if (this.closeWhenInside !== null) {
            const by = this.closeWhenInside
            this.closeWhenInside = null
            this.closeAs(false, by)
          }
        }
        break
      case Stage.Inside: {
        const words = this.insideHint() // someone may join or leave while inside
        if (this.hint.text !== words) this.hint.text = words
        break
      }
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
        this.sendHome("trigger lost")
        return
      }
      hand = handFor(interactor)
      target = pinchPoint(interactor, this.grabDistance)
    } else {
      return
    }
    this.lostHandTime = hand && !hand.isTracked() ? this.lostHandTime + dt : 0
    if (this.lostHandTime > LOST_HAND_GRACE_S) {
      this.sendHome("hand lost")
      return
    }
    if (target === null) {
      return // hold still for this frame; never drop on missing data
    }
    this.pinchedAt = this.pinchedAt ?? target
    this.handAt = target
    this.carryPos = vec3.lerp(this.carryPos, target, 1 - Math.exp(-CARRY_FOLLOW_RATE * dt))
    // Together: pointing at another wearer, the hint says the cover will go to them (H1).
    if (this.handOver) {
      const to = this.handOver.aimed(this.carryPos, this.camT.getWorldPosition())
      if ((to ? to.id : "") !== (this.aimedAt ? this.aimedAt.id : "")) {
        this.aimedAt = to
        this.hint.text = to ? `Let go to hand it to ${to.name}` : HINT_CARRYING
      }
    }
  }

  private updateOpening(): void {
    const k = easeOutCubic(unit((this.stageTime - HERO_DELAY_S) / HERO_GROW_S))
    const small = CARD_SIZE / HERO_UNIT
    this.poseHero(vec3.lerp(this.heroFromPos, this.heroToPos, k), small + (this.heroScale - small) * k)
    this.focusHero()
    this.thinDust(1 - unit((this.stageTime - DUST_THIN_AT_S) / DUST_THIN_S))
    if (this.inWorld) {
      this.thinHero(1 - unit((this.stageTime - WORLD_AT_S) / WORLD_THIN_S))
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
    const album = (this.bundled ? this.beeAlbum : this.album).toLowerCase()
    return this.worlds.some((world) => world.length > 0 && album.indexOf(world) >= 0)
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
      const target = out ? GHOST_GLOW : 0
      this.cardGlow += (target - this.cardGlow) * (1 - Math.exp(-GLOW_RATE * dt))
    }
    if (Math.abs(this.cardGlow - this.shownGlow) > 0.002) {
      this.shownGlow = this.cardGlow
      this.cardMat.mainPass.baseColor = new vec4(this.cardGlow, this.cardGlow, this.cardGlow, 1)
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
   * size, turned to the wearer. So it is pulled off the phone. True while it rides.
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
    const k = 1 - Math.exp(-PHONE_FOLLOW_RATE * dt)
    const toward = spot.position.sub(this.camT.getWorldPosition())
    this.deckT.setWorldPosition(vec3.lerp(this.deckT.getWorldPosition(), spot.position, k))
    if (toward.length > 1) {
      this.deckT.setWorldRotation(quat.slerp(this.deckT.getWorldRotation(), facingBack(toward.normalize()), k))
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
    this.spotify.play()
    this.pollIn = 1.5 // see the track, and its cover, soon after it starts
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
    if (this.controls && buttonRows.indexOf(this.controls) < 0) {
      buttonRows.push(this.controls)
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

/** Whether `obj` is one of `roots` or under one. */
function underAny(obj: SceneObject | null, roots: SceneObject[]): boolean {
  for (let o = obj; o; o = o.getParent()) {
    if (roots.indexOf(o) >= 0) return true
  }
  return false
}

/** Whether `p` is within `pad` of the world bounds of a mesh drawn under `root` now. */
function nearDrawn(root: SceneObject, p: vec3, pad: number): boolean {
  if (!root.isEnabledInHierarchy) return false
  for (const visual of root.getComponents("Component.RenderMeshVisual")) {
    if (!visual.enabled) continue
    const lo = visual.worldAabbMin()
    const hi = visual.worldAabbMax()
    if (
      p.x > lo.x - pad && p.x < hi.x + pad &&
      p.y > lo.y - pad && p.y < hi.y + pad &&
      p.z > lo.z - pad && p.z < hi.z + pad
    ) {
      return true
    }
  }
  for (let i = 0; i < root.getChildrenCount(); i++) {
    if (nearDrawn(root.getChild(i), p, pad)) return true
  }
  return false
}

/** Whether a ray from `from` along `along` passes within `pad` of a mesh drawn under `root` now. */
function rayNearDrawn(root: SceneObject, from: vec3, along: vec3, pad: number): boolean {
  if (!root.isEnabledInHierarchy) return false
  const dir = along.normalize()
  for (const visual of root.getComponents("Component.RenderMeshVisual")) {
    if (!visual.enabled) continue
    const lo = visual.worldAabbMin()
    const hi = visual.worldAabbMax()
    const centre = lo.add(hi).uniformScale(0.5)
    const to = centre.sub(from)
    const ahead = to.dot(dir)
    if (ahead <= 0) continue
    const off = to.sub(dir.uniformScale(ahead)).length
    if (off < hi.sub(lo).length / 2 + pad) return true
  }
  for (let i = 0; i < root.getChildrenCount(); i++) {
    if (rayNearDrawn(root.getChild(i), from, along, pad)) return true
  }
  return false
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
