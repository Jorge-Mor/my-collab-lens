/**
 * Inside the Track: pull the album cover off the phone and step into it.
 *
 * Ready      the cover of what Spotify is playing floats in front of the wearer.
 * Carrying   pinch it: the picture lifts off as a cloud of its own pieces and
 *            follows the hand.
 * Opening    open the fingers: the cloud bursts into the room, and the cover, now in
 *            depth, grows from that spot until it is bigger than the view. Five more
 *            walls, mosaics of the same picture, close a room around the wearer. The
 *            music starts.
 * Inside     the room stays where it was dropped. A new track re-skins it. On the
 *            Flower Boy cover, its bees fly out of the picture and round the wearer.
 *            Pinch a bee and it stays in the pinch; the others follow it for as long
 *            as the pinch is held (CoverBees).
 *            Pinch the picture itself and push: it moves away, or pull: it comes
 *            nearer. It stays there, and the next room opens with it there.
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
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {AlbumArtSpatializer} from "../../Spotify/Scripts/AlbumArtSpatializer"
import {SpotifyController} from "../../Spotify/Scripts/SpotifyController"
import {SpotifyPanel} from "../../Spotify/Scripts/SpotifyPanel"
import {CoverDust, DustFrame, DustPlace} from "./CoverDust"
import {BeeFrame, CoverBees} from "./CoverBees"
import {CoverParticleTransition} from "./CoverParticleTransition"
import {HandReach, Reach, ReachEnd} from "./HandReach"
import {handFor, pinchPoint} from "./PinchPoint"
import {CoverSpot, findSong, SongAnswer, SongSource} from "./SongSource"
import {SpatialImageImmersion} from "./SpatialImageImmersion"
import {StandInCover} from "./StandInCover"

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

const LIFT_S = 0.45
const RETURN_S = 0.5
const RETURN_STAGGER_S = 0.15
const BURST_S = 2.4
const BURST_STAGGER_S = 0.6
const HERO_DELAY_S = 0.15
const HERO_GROW_S = 2.4
const WALLS_AT_S = 1.4
const WALL_STEP_S = 0.14
const WALL_GROW_S = 0.7
const OPEN_S = 2.8
const CLOSE_WALLS_S = 0.35
const CLOSE_HERO_S = 0.9
const CLOSE_DUST_S = 1.0
const CLOSE_STAGGER_S = 0.35
const CLOSE_S = 1.4

// The spatial cover is 100 cm tall at scale 1 (its Frame Height), so its scale is its size in metres.
const HERO_UNIT = 100
const HERO_BELOW_EYE = 4
const HERO_HIDDEN_SCALE = 0.001
// The room is six walls: the cover in depth, and five mosaics of it. This is how
// far the middle of a wall is from the centre, as a part of its width.
const ROOM_SIDES = 6
const WALL_REACH = 0.5 / Math.tan(Math.PI / ROOM_SIDES)
// A mosaic wall is the cover again in loose tiles, each one colour of it, of mixed
// sizes, with the room showing between them. They stay dim: the cover in depth is
// the picture, they are its light.
const WALL_TILES = 18
const WALL_TILE_FILL = 0.92 // of a tile's cell, for the biggest tiles
const WALL_TILE_SHRINK = 0.6 // the smallest tiles are this much smaller
const WALL_TILE_SAMPLE = 0.15 // of a tile's cell: the patch of the picture it shows
const WALL_GLOW = 0.5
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
const SAY_BEES = "Pinch a bee to catch it"
const SAY_BEE_CAUGHT = "Move it slowly: the others follow"

// Pushing the picture away, or pulling it nearer: pinch it and move the hand out or
// in. The picture goes much further than the hand: each PUSH_FOLD cm takes it 2.7
// times as far, or as near, so an arm's reach covers the whole range. It follows
// slowly, so the hand's shake does not show as the picture swelling and shrinking.
const PUSH_FOLD = 22
// The hand may move this far before the picture does: a tap, or a pinch that was
// meant for a bee, moves nothing.
const PUSH_SLACK = 2
const PICTURE_NEAREST = 100 // cm from the middle of the room
const PICTURE_FURTHEST = 600 // there the whole picture is a small part of the view
const PUSH_FOLLOW_RATE = 6 // 1/s
const PICTURE_THICK = 2 // of its collider, in the picture's own units
const SAY_PUSH = "Pinch the picture to push it away\nor pull it closer"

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
  @hint("Unlit material with a base texture; the cover, its dust and the walls are copies of it. Not set: CoverUnlit, from this folder.")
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
  @hint("Height of the room, in cm. Taller than the view, so the wearer is inside it.")
  worldHeight: number = 170

  @input
  @hint("The cover breaks into this many pieces per side.")
  tilesPerSide: number = 20

  @input
  @allowUndefined
  @hint("The bees cut out of the Flower Boy cover, side by side. Not set: FlowerBoyBees, from this folder.")
  beeSprites: Texture

  @input
  @hint("The bees fly for this album, and for the bundled cover, which is its cover.")
  beeAlbum: string = "Flower Boy"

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
  private cardMat: Material
  private dustMat: Material
  private heroMat: Material
  private wallMat: Material
  private hint: Text
  private dust: CoverDust
  private hero: SceneObject
  private heroT: Transform
  private heroFlat: SceneObject
  private walls: Transform[] = []
  private heroCollider: ColliderComponent
  private spatial: SpatialImageComponent | null = null
  private caption: Text
  private captionT: Transform

  private stage = Stage.Ready
  private stageTime = 0
  private hovered = false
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

  private roomPos = vec3.zero()
  private roomReach = 0
  private roomOut = new vec3(0, 0, -1) // level, from the middle of the room to the picture
  private pictureReach = 0 // cm from the middle of the room to the picture
  private pictureKept: number | null = null // where the wearer left it: the next room opens with it there
  private pusher: Interactor | null = null
  private pushAxis = vec3.zero() // level, from the eye to the picture when it was pinched
  private pushFrom: vec3 | null = null // where the pinch was when it began
  private pushReach = 0 // the picture's reach when it was pinched
  private pushGrab = 0 // for the mouse: how far along its ray the pinch is
  private pushed = false // the wearer has moved the picture once: no need to say how
  private heroFromPos = vec3.zero()
  private heroToPos = vec3.zero()
  private heroScale = 1
  private wallWidth = 0
  private frameOffset = -HERO_UNIT
  private spatialScale = 1 // the Spatial Image's size under the hero: HERO_UNIT over its Frame Height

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

  onAwake(): void {
    // A scene sync can clear a script's inputs: what is not set is loaded from here.
    this.coverMaterial = this.coverMaterial ?? (requireAsset("../Materials/CoverUnlit.mat") as Material)
    this.fallbackCover = this.fallbackCover ?? (requireAsset("../../Spotify/Textures/AlbumCover.jpg") as Texture)
    this.beeSprites = this.beeSprites ?? (requireAsset("../Textures/FlowerBoyBees.png") as Texture)

    this.cardMat = this.coverMaterial.clone()
    this.dustMat = this.coverMaterial.clone()
    this.heroMat = this.coverMaterial.clone()
    this.wallMat = this.coverMaterial.clone()
    this.wallMat.mainPass.baseColor = new vec4(WALL_GLOW, WALL_GLOW, WALL_GLOW, 1)

    const quad = unitQuad()
    this.deck = this.child("CoverDeck", this.sceneObject)
    this.deckT = this.deck.getTransform()
    this.card = this.child("CoverCard", this.deck)
    const face = this.quad("CoverFace", this.card, quad, this.cardMat)
    face.getTransform().setLocalScale(new vec3(CARD_SIZE, CARD_SIZE, 1))
    this.cardInteractable = addInteractable(this.card, new vec3(CARD_SIZE, CARD_SIZE, 3))

    this.hint = this.text("CoverHint", this.deck, 30)
    this.hint.getTransform().setLocalPosition(new vec3(0, CARD_SIZE / 2 + 2.2, 0))
    this.hint.text = HINT_READY
    this.reachHint = this.text("ReachHint", this.deck, 22)
    this.reachHint.getTransform().setLocalPosition(new vec3(0, CARD_SIZE / 2 + 5.5, 0)) // two lines, above the hint

    this.dust = new CoverDust(this.sceneObject, this.dustMat, this.tilesPerSide, CARD_SIZE)

    this.hero = this.child("TrackWorld", this.sceneObject)
    this.heroT = this.hero.getTransform()
    this.heroFlat = this.quad("FlatCover", this.hero, quad, this.heroMat)
    // The picture is pinched to push it away, while the room is open. showCover gives
    // its collider the picture's shape.
    const heroInteractable = addInteractable(this.hero, new vec3(HERO_UNIT, HERO_UNIT, PICTURE_THICK))
    heroInteractable.onTriggerStart.add((e) => this.onPicturePinch(e))
    heroInteractable.onTriggerEnd.add((e) => this.onPictureLetGo(e, "let go"))
    heroInteractable.onTriggerEndOutside.add((e) => this.onPictureLetGo(e, "let go"))
    heroInteractable.onTriggerCanceled.add((e) => this.onPictureLetGo(e, "pinch canceled"))
    this.heroCollider = this.hero.getComponent("Physics.ColliderComponent")
    this.heroCollider.enabled = false
    const room = this.child("TrackRoom", this.sceneObject)
    const mosaic = tiledSquare(WALL_TILES, WALL_TILE_FILL, WALL_TILE_SHRINK, WALL_TILE_SAMPLE)
    for (let i = 1; i < ROOM_SIDES; i++) {
      const wall = this.quad(`Wall${i}`, room, mosaic, this.wallMat)
      wall.enabled = false
      this.walls.push(wall.getTransform())
    }
    this.caption = this.text("TrackCaption", this.sceneObject, 80)
    this.captionT = this.caption.getTransform()
    this.setCaptionAlpha(0)

    this.bees = new CoverBees(this.sceneObject, this.coverMaterial.clone(), this.beeSprites, BEE_COUNT)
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

    this.cardInteractable.onHoverEnter.add(() => this.setHover(true))
    this.cardInteractable.onHoverExit.add(() => this.setHover(false))
    this.cardInteractable.onTriggerStart.add((e) => this.onPinch(e))
    this.cardInteractable.onTriggerEnd.add((e) => this.onLetGo(e))
    this.cardInteractable.onTriggerEndOutside.add((e) => this.onLetGo(e))
    this.cardInteractable.onTriggerCanceled.add((e) => this.onPinchLost(e))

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
    this.grabId++
    this.grabber = e.interactor
    this.grabDistance = e.interactor.startPoint ? e.interactor.startPoint.distance(cardPos) : CARD_DISTANCE
    this.carryPos = cardPos
    this.pinchedAt = null
    this.handAt = null
    this.lostTriggerTime = 0
    this.lostHandTime = 0

    // The tiles take the picture's place on the card, then leave it.
    this.dust.snapToCard(this.dustFrame())
    this.dust.visible = true
    this.dust.begin(DustPlace.Cloud, LIFT_S, 0.2)
    this.cardGlow = 0
    this.hint.text = HINT_CARRYING
    this.setStage(Stage.Carrying, `pinch #${this.grabId}, ${inputName(e.interactor)}`)
  }

  private onLetGo(e: InteractorEvent): void {
    if (this.stage !== Stage.Carrying || e.interactor !== this.grabber) {
      return
    }
    const pulled = this.pinchedAt && this.handAt ? this.handAt.distance(this.pinchedAt) : 0
    if (pulled < MIN_PULL) {
      this.sendHome(`let go ${pulled.toFixed(0)} cm from where it was pinched`)
    } else {
      this.open()
    }
  }

  private onPinchLost(e: InteractorEvent): void {
    if (this.stage === Stage.Carrying && e.interactor === this.grabber) {
      this.sendHome("pinch canceled")
    }
  }

  /** The cloud goes back on the cover; nothing opens. */
  private sendHome(reason: string): void {
    this.grabber = null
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

    // Frozen here: nothing below follows the hand, the head or the cover again.
    this.grabber = null
    const centre = new vec3(head.x, head.y - HERO_BELOW_EYE, head.z)
    this.heroScale = this.worldHeight / HERO_UNIT
    this.wallWidth = (this.worldHeight * this.cover.getWidth()) / Math.max(1, this.cover.getHeight())
    const reach = this.wallWidth * WALL_REACH
    this.roomPos = head
    this.roomReach = reach * 0.95
    this.roomOut = out
    this.pictureReach = this.pictureKept ?? reach
    this.heroFromPos = drop
    this.heroToPos = centre.add(out.uniformScale(this.pictureReach))
    this.heroT.setWorldRotation(facingBack(out))

    // The other walls go round from the cover. Every second one is mirrored, so the
    // picture runs on across each corner.
    for (let i = 0; i < this.walls.length; i++) {
      const side = i + 1
      const dir = quat.angleAxis((side * 2 * Math.PI) / ROOM_SIDES, vec3.up()).multiplyVec3(out)
      const wall = this.walls[i]
      wall.setWorldPosition(centre.add(dir.uniformScale(reach)))
      wall.setWorldRotation(facingBack(dir))
      wall.getSceneObject().enabled = false
    }

    this.placeCaption()

    this.dust.begin(DustPlace.Room, BURST_S, BURST_STAGGER_S)
    this.hint.text = ""
    this.startMusic()
    this.setStage(Stage.Opening, `dropped at ${fmt(drop)}`)
    this.placeDeck(false)
    this.updateOpening()
  }

  private close(): void {
    this.dust.begin(DustPlace.Card, CLOSE_DUST_S, CLOSE_STAGGER_S)
    this.heroFromPos = this.heroT.getWorldPosition()
    this.hint.text = ""
    this.stopMusic()
    this.setStage(Stage.Closing, "pinched the cover")
    this.placeDeck(false)
  }

  private enterReady(): void {
    this.dust.visible = false
    if (this.bees) {
      this.bees.hide()
    }
    this.hideHero()
    this.growWalls(() => 0)
    this.setCaptionAlpha(0)
    this.cardGlow = 1
    this.hint.text = HINT_READY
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
    if (stage !== Stage.Inside) {
      this.endPush("the room is closing")
    }
    this.stage = stage
    this.stageTime = 0
    this.heroCollider.enabled = stage === Stage.Inside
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
    } else if (this.stage === Stage.Ready) {
      words = this.tookIn ? REACH_LET : REACH_TAKE
    } else if (this.stage === Stage.Inside && !this.pushed) {
      words = SAY_PUSH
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
      case Stage.Inside:
        this.updatePush(dt)
        break
      case Stage.Closing:
        this.updateClosing()
        if (this.stageTime >= CLOSE_S) {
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
    const interactor = this.grabber
    if (interactor === null) {
      return
    }
    // Watchdogs: a lost trigger or hand never becomes a release.
    this.lostTriggerTime = interactor.isTriggering ? 0 : this.lostTriggerTime + dt
    if (this.lostTriggerTime > LOST_TRIGGER_GRACE_S) {
      this.sendHome("trigger lost")
      return
    }
    const hand = handFor(interactor)
    this.lostHandTime = hand && !hand.isTracked() ? this.lostHandTime + dt : 0
    if (this.lostHandTime > LOST_HAND_GRACE_S) {
      this.sendHome("hand lost")
      return
    }
    const target = pinchPoint(interactor, this.grabDistance)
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
    // The walls rise in pairs, the nearest to the cover first, the one behind last.
    this.growWalls((rank) => easeOutCubic(unit((this.stageTime - WALLS_AT_S - rank * WALL_STEP_S) / WALL_GROW_S)))
    this.setCaptionAlpha(unit((this.stageTime - CAPTION_FADE_AT_S) / CAPTION_FADE_S))
  }

  private updateClosing(): void {
    const k = easeInOutCubic(unit(this.stageTime / CLOSE_HERO_S))
    const small = CARD_SIZE / HERO_UNIT
    if (k >= 1) {
      this.hideHero()
    } else {
      const cardPos = this.deckT.getWorldPosition()
      this.poseHero(vec3.lerp(this.heroFromPos, cardPos, k), this.heroScale + (small - this.heroScale) * k)
      this.focusHero()
    }
    this.growWalls(() => 1 - unit(this.stageTime / CLOSE_WALLS_S))
    this.setCaptionAlpha(1 - unit(this.stageTime / 0.4))
  }

  private poseHero(position: vec3, scale: number): void {
    this.heroT.setWorldPosition(position)
    this.heroT.setWorldScale(new vec3(scale, scale, scale))
  }

  // ---------------------------------------------------------------- pushing the picture away

  /** How far the picture is from the middle of the room, in cm. */
  get pictureDistance(): number {
    return this.pictureReach
  }

  private onPicturePinch(e: InteractorEvent): void {
    if (this.stage !== Stage.Inside || this.pusher !== null) {
      return
    }
    const pictureAt = this.heroT.getWorldPosition()
    const axis = flat(pictureAt.sub(this.camT.getWorldPosition()))
    this.pusher = e.interactor
    this.pushAxis = axis.length > 1 ? axis.normalize() : this.roomOut
    this.pushFrom = null
    this.pushReach = this.pictureReach
    this.pushGrab = e.interactor.startPoint ? e.interactor.startPoint.distance(pictureAt) : this.pictureReach
    this.lostTriggerTime = 0
    this.lostHandTime = 0
    print(`${LOG_TAG} Picture pinched ${this.pictureReach.toFixed(0)} cm away, ${inputName(e.interactor)}`)
  }

  private onPictureLetGo(e: InteractorEvent, why: string): void {
    if (e.interactor === this.pusher) {
      this.endPush(why)
    }
  }

  /** The picture stays where it is, and the next room opens with it there. */
  private endPush(why: string): void {
    if (this.pusher === null) {
      return
    }
    this.pusher = null
    this.pictureKept = this.pictureReach
    print(`${LOG_TAG} Picture left ${this.pictureReach.toFixed(0)} cm away: ${why}`)
  }

  /** While the picture is pinched it goes out or comes in with the hand, much further than the hand does. */
  private updatePush(dt: number): void {
    const pusher = this.pusher
    if (pusher === null) {
      return
    }
    // As with the cover: a pinch or a hand lost for a moment is not a let-go.
    this.lostTriggerTime = pusher.isTriggering ? 0 : this.lostTriggerTime + dt
    const hand = handFor(pusher)
    this.lostHandTime = hand && !hand.isTracked() ? this.lostHandTime + dt : 0
    if (this.lostHandTime > LOST_HAND_GRACE_S) {
      this.endPush("hand lost")
      return
    }
    if (this.lostTriggerTime > LOST_TRIGGER_GRACE_S) {
      this.endPush("pinch lost")
      return
    }
    const at = pinchPoint(pusher, this.pushGrab)
    if (at === null) {
      return // hold still for this frame
    }
    this.pushFrom = this.pushFrom ?? at
    // A hand pushes along the line to the picture. A mouse has no depth: up is away.
    const moved = hand ? at.sub(this.pushFrom).dot(this.pushAxis) : at.y - this.pushFrom.y
    const past = Math.sign(moved) * Math.max(0, Math.abs(moved) - PUSH_SLACK)
    if (past !== 0) {
      this.pushed = true
    }
    const wanted = Math.min(PICTURE_FURTHEST, Math.max(PICTURE_NEAREST, this.pushReach * Math.exp(past / PUSH_FOLD)))
    this.pictureReach += (wanted - this.pictureReach) * (1 - Math.exp(-PUSH_FOLLOW_RATE * dt))
    const centre = new vec3(this.roomPos.x, this.roomPos.y - HERO_BELOW_EYE, this.roomPos.z)
    this.heroT.setWorldPosition(centre.add(this.roomOut.uniformScale(this.pictureReach)))
    this.focusHero() // its depth is drawn for where the wearer sees it from now
    this.placeCaption()
  }

  /** The caption keeps a little nearer than the picture, above the eye line. */
  private placeCaption(): void {
    const distance = this.pictureReach - CAPTION_NEARER
    this.captionT.setWorldPosition(
      new vec3(
        this.roomPos.x + this.roomOut.x * distance,
        this.roomPos.y + distance * CAPTION_RISE,
        this.roomPos.z + this.roomOut.z * distance,
      ),
    )
    this.captionT.setWorldRotation(facingBack(this.roomOut))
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

  /** `grown` gives each wall's height, 0 to 1, from its rank: 0 beside the cover, 2 behind the wearer. */
  private growWalls(grown: (rank: number) => number): void {
    for (let i = 0; i < this.walls.length; i++) {
      const side = i + 1
      const g = grown(Math.min(side, ROOM_SIDES - side) - 1)
      const wall = this.walls[i]
      wall.getSceneObject().enabled = g > 0.001
      const mirror = side % 2 === 1 ? -1 : 1
      wall.setLocalScale(new vec3(mirror * this.wallWidth, this.worldHeight * g, 1))
    }
  }

  private dustFrame(): DustFrame {
    // While a cover out in the world is taken, its pieces' home is that cover, not the card.
    const away = this.away
    const eye = this.camT.getWorldPosition()
    return {
      cardPos: away ? away.position : this.deckT.getWorldPosition(),
      cardRight: away ? away.right : this.deckT.right,
      cardUp: away ? away.up : this.deckT.up,
      cardScale: away ? away.size / CARD_SIZE : 1,
      cloudPos: this.carryPos,
      roomPos: this.roomPos,
      roomReach: this.roomReach,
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

  private setHover(hovered: boolean): void {
    this.hovered = hovered
    this.applyHover()
  }

  private applyHover(): void {
    const pinchable = this.stage === Stage.Ready || this.stage === Stage.Inside
    const s = this.hovered && pinchable ? HOVER_SCALE : 1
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

  // ---------------------------------------------------------------- the picture and the music

  /** Puts a picture on the cover, the dust and the walls. `album` is its album's name, if known. */
  private showCover(texture: Texture, album: string): void {
    this.cover = texture
    this.album = album
    this.bundled = texture.isSame(this.fallbackCover)
    this.cardMat.mainPass.baseTex = texture
    if (this.away === null) {
      this.dustMat.mainPass.baseTex = texture // while a cover out in the world is taken, the dust shows it
    }
    this.heroMat.mainPass.baseTex = texture
    this.wallMat.mainPass.baseTex = texture
    const aspect = texture.getWidth() / Math.max(1, texture.getHeight())
    this.heroFlat.getTransform().setLocalScale(new vec3(HERO_UNIT * aspect, HERO_UNIT, 1))
    const shape = Shape.createBoxShape()
    shape.size = new vec3(HERO_UNIT * aspect, HERO_UNIT, PICTURE_THICK)
    this.heroCollider.shape = shape
  }

  /** Asks for the depth version of the picture now showing; the flat one stands in meanwhile. */
  private requestDepth(): void {
    this.depthPending = false
    this.depthTries = 0
    this.heroFlat.enabled = true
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
    this.heroFlat.enabled = false
    this.spatial.setFrameOffset(this.frameOffset)
    // The mesh is a small square that the shader blows up to the frame's size. Culled
    // by its own bounds, the whole cover would vanish when its middle leaves the view.
    const pass = this.spatial.material.mainPass
    pass.frustumCullMode = FrustumCullMode.UserDefinedAABB
    pass.frustumCullMin = new vec3(-100000, -100000, -100000)
    pass.frustumCullMax = new vec3(100000, 100000, 100000)
    print(`${LOG_TAG} Cover has depth`)
  }

  private onTrack(title: string, artist: string, playing: boolean, url: string, album: string): void {
    if (this.clock < this.holdCoverUntil && url !== this.coverUrl) {
      return // the song before the one just taken in, until Spotify catches up
    }
    this.playing = playing
    this.caption.text = artist ? `${title}\n${artist}` : title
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
    this.startedMusic = !this.playing
    if (this.startedMusic) {
      this.spotify.play()
    }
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
  return tiledSquare(1, 1, 0, 1)
}

/**
 * A 1 x 1 square facing +Z, cut into `tiles` x `tiles` cells. Each cell holds a tile
 * that covers up to `fill` of it, less by up to `shrink` from tile to tile, and shows
 * `sample` of its part of the picture, from the middle. At 1, 0 and 1 the tiles join
 * into the whole picture.
 */
function tiledSquare(tiles: number, fill: number, shrink: number, sample: number): RenderMesh {
  const verts: number[] = []
  const indices: number[] = []
  for (let cy = 0; cy < tiles; cy++) {
    for (let cx = 0; cx < tiles; cx++) {
      const u = (cx + 0.5) / tiles
      const v = (cy + 0.5) / tiles
      // The same mix of sizes on every wall, from the cell's place alone.
      const mix = Math.abs(Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453) % 1
      const h = (fill * (1 - shrink * mix)) / tiles / 2
      const s = sample / tiles / 2
      const base = verts.length / 5
      verts.push(
        u - 0.5 - h, v - 0.5 - h, 0, u - s, v - s,
        u - 0.5 + h, v - 0.5 - h, 0, u + s, v - s,
        u - 0.5 + h, v - 0.5 + h, 0, u + s, v + s,
        u - 0.5 - h, v - 0.5 + h, 0, u - s, v + s,
      )
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
  }
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16
  builder.appendVerticesInterleaved(verts)
  builder.appendIndices(indices)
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
