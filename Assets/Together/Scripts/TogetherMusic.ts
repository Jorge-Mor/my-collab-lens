/**
 * Together: one Spotify for everyone in the session ("Listen together").
 *
 * The shared music lives on the entity "itt_music" (title, artist, album, cover address, URI,
 * playing). Every device asks to own it when it joins; the first one wins and is the host:
 *
 *   host   keeps polling Spotify as before and writes each report into itt_music; plays,
 *          pauses and skips for the guests when they ask
 *   guest  never asks the bridge: its now-playing comes from itt_music, through the same
 *          path the host's Spotify reports take (so the cover and label follow), and its
 *          play/pause/next (panel buttons, opening and closing the room) go to the host as
 *          a "request" event. It doesn't scan or take songs in (see TogetherRole)
 *
 * When the host leaves, its ownership goes and a remaining device takes it: that one is the
 * host from then on and starts polling.
 *
 * Lives under SyncKit's EnableOnReady, so it wakes only when the wearer joins; solo, nothing
 * here runs and the Spotify scripts behave exactly as before.
 */
import {SessionController} from "SyncKit.lspkg/Core/SessionController"
import {SyncEntity} from "SyncKit.lspkg/Core/SyncEntity"
import {StorageProperty} from "SyncKit.lspkg/Core/StorageProperty"
import {StoragePropertySet} from "SyncKit.lspkg/Core/StoragePropertySet"
import {NetworkIdOptions} from "SyncKit.lspkg/Core/NetworkIdTools"
import {NetworkIdType} from "SyncKit.lspkg/Core/NetworkIdType"
import {NetworkMessage} from "SyncKit.lspkg/Core/NetworkMessage"
import {bridgeCalls} from "../../Spotify/Scripts/SpotifyClient"
import {SharedNowPlaying, SpotifyCommand, SpotifyController} from "../../Spotify/Scripts/SpotifyController"
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"
import {setTogetherRole, TogetherRole, togetherRole} from "./TogetherRole"

const LOG_TAG = "[Together]"
export const MUSIC_ID = "itt_music"
const REQUEST = "req"
const COMMANDS: SpotifyCommand[] = ["play", "pause", "next", "previous", "playUri"]

/** How often each device says who it is and how many now-playing requests it has sent since joining. */
const ROLE_LOG_S = 20
/** After a play/pause/skip the host asks Spotify again this soon, so the guests follow within a second or two. */
const SHARE_AFTER_COMMAND_S = 1
/**
 * A second pair of glasses pauses the shared Spotify as it launches (CameraCoverSource's silent
 * start, before it joins). So when someone joins while the portal is open, the host plays again once, this long after.
 */
const REPLAY_AFTER_JOIN_S = 5
const CLAIM_EVERY_S = 2 // an unowned store is asked for at most this often (M4)
const HOST_GONE_CHECK_S = 3

type Request = {cmd: SpotifyCommand; uri: string}

@component
export class TogetherMusic extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("The Spotify controller every playback request goes through. Not set: the one in the scene.")
  spotify: SpotifyController

  private title = StorageProperty.manualString("title", "")
  private artist = StorageProperty.manualString("artist", "")
  private album = StorageProperty.manualString("album", "")
  private imageUrl = StorageProperty.manualString("imageUrl", "")
  private uri = StorageProperty.manualString("uri", "")
  private playing = StorageProperty.manualBool("playing", false)

  private entity: SyncEntity
  private announced = false // "joined as" said for this session
  private changed = false // the store changed: a guest applies it next frame
  private followed: boolean | null = null // the playing state a guest last applied
  private shareIn = -1 // host: seconds until it asks Spotify again after a command
  private roleLogIn = ROLE_LOG_S
  private pollsAtJoin = 0
  private askedBy = "" // host: who the command now going to the bridge is for (empty: this wearer)
  private wantsPlay = false // host: the last play/pause a wearer asked for (the replay itself not counted)
  private claimAt = -1e9
  private track: InsideTheTrackInteraction | null = null

  onAwake(): void {
    if (!this.spotify) this.spotify = findInScene<SpotifyController>(SpotifyController.getTypeName())
    this.track = findInScene<InsideTheTrackInteraction>(InsideTheTrackInteraction.getTypeName())
    const props = [this.title, this.artist, this.album, this.imageUrl, this.uri, this.playing]
    this.entity = new SyncEntity(
      this,
      new StoragePropertySet(props),
      true, // claim on create: the first to join owns the music, the others wait to take it over
      "Session",
      new NetworkIdOptions(NetworkIdType.Custom, MUSIC_ID),
    )
    for (const p of props) p.onRemoteChange.add(() => (this.changed = true))
    this.entity.notifyOnReady(() => this.onJoined())
    this.entity.onOwnerUpdated.add(() => this.onOwner())
    this.entity.onEventReceived.add(REQUEST, (message: NetworkMessage<unknown>) => this.onRequest(message))

    const session = SessionController.getInstance()
    session.onSessionLeft.add(() => this.toSolo())
    session.onUserJoinedSession.add((_s, user) => this.replayFor(user && user.displayName ? user.displayName : "someone"))
    session.onUserLeftSession.add((_s, user) => this.watchHostLeave(user))
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
    this.createEvent("OnDestroyEvent").bind(() => this.toSolo())
  }

  private onJoined(): void {
    this.pollsAtJoin = bridgeCalls.nowPlaying
    this.roleLogIn = ROLE_LOG_S
    this.onOwner()
  }

  /** Ownership settled or moved: this device is the host if it owns the music, a guest otherwise. */
  private onOwner(): void {
    if (!this.entity.isSetupFinished) return
    if (!this.entity.isStoreOwned()) {
      // The host left: take the music over (the server lets one of the remaining devices have it).
      // At most every CLAIM_EVERY_S: the per-frame retry would otherwise ask every frame.
      if (getTime() - this.claimAt >= CLAIM_EVERY_S) {
        this.claimAt = getTime()
        this.entity.tryClaimOwnership()
      }
      return
    }
    this.become(this.entity.doIOwnStore() ? "host" : "guest")
  }

  private become(role: TogetherRole): void {
    const was = togetherRole()
    if (role === was && this.announced) return
    setTogetherRole(role)
    const spotify = this.spotify
    if (role === "host") {
      if (spotify) {
        spotify.relay = null
        spotify.onShared = (now) => this.share(now)
        spotify.onCommand = (what) => this.onBridgeCommand(what)
      }
      this.shareIn = 0.2 // share what is playing now, without waiting for the next poll
      print(`${LOG_TAG} ${this.announced ? "now host" : "joined as host"}`)
    } else {
      if (spotify) {
        spotify.onShared = null
        spotify.onCommand = null
        spotify.relay = {ask: (what, uri) => this.ask(what, uri), currentUri: () => this.uri.currentValue || null}
      }
      this.changed = true // show the host's music now (a late joiner sees the current track at once)
      this.followed = null
      this.showCard()
      print(`${LOG_TAG} ${this.announced ? "now guest" : "joined as guest"}`)
    }
    this.announced = true
  }

  private toSolo(): void {
    if (togetherRole() === "solo" && !this.announced) return
    setTogetherRole("solo")
    print(`${LOG_TAG} solo again: polling and scanning`)
    if (this.spotify) {
      this.spotify.relay = null
      this.spotify.onShared = null
      this.spotify.onCommand = null
    }
    this.announced = false
    this.followed = null
    this.shareIn = -1
  }

  private onUpdate(): void {
    let role = togetherRole()
    if (role === "solo") {
      // Every session, a rejoin too (which resumes rather than firing the ready events again).
      if (!SessionController.getInstance().getIsReady() || !this.entity.isSetupFinished) return
      this.onJoined()
      role = togetherRole()
      if (role === "solo") return
    }
    const dt = getDeltaTime()
    this.roleLogIn -= dt
    if (this.roleLogIn <= 0) {
      this.roleLogIn = ROLE_LOG_S
      print(`${LOG_TAG} role=${role} polls=${bridgeCalls.nowPlaying - this.pollsAtJoin}`)
    }
    if (role === "host" && this.shareIn >= 0) {
      this.shareIn -= dt
      if (this.shareIn < 0 && this.spotify) this.spotify.refreshNowPlaying().catch(() => {})
    }
    if (role === "guest" && this.changed) {
      this.changed = false
      this.follow()
    }
  }

  /** Guest: the card shows the host's music; the scanner, which would show it, doesn't run here. */
  private showCard(): void {
    const deck = this.track ? findChild(this.track.getSceneObject(), "CoverDeck") : null
    if (deck && !deck.enabled) deck.enabled = true
  }

  /**
   * The host left: the server should clear the store's owner, and a guest then takes it over. If
   * it doesn't, say so: guests' asks would go nowhere (M4).
   */
  private watchHostLeave(user: ConnectedLensModule.UserInfo): void {
    const owner = this.entity.ownerInfo
    if (!user || !owner || owner.connectionId !== user.connectionId) return
    const later = this.createEvent("DelayedCallbackEvent")
    later.bind(() => {
      const now = this.entity.ownerInfo
      if (now && now.connectionId === user.connectionId) {
        print(`${LOG_TAG} host left but still owns itt_music`)
      }
    })
    later.reset(HOST_GONE_CHECK_S)
  }

  /**
   * Host: someone joined while the portal is open: play again once, as their launch may have
   * paused it. Only if the last wish was to play: a wearer's pause stays a pause (M5).
   */
  private replayFor(name: string): void {
    const later = this.createEvent("DelayedCallbackEvent")
    later.bind(() => {
      const stage = this.track ? this.track.stageName : ""
      if (togetherRole() !== "host" || !this.spotify || (stage !== "Opening" && stage !== "Inside")) return
      if (!this.wantsPlay) return
      this.askedBy = `${name} joining`
      this.spotify.play()
      this.askedBy = ""
    })
    later.reset(REPLAY_AFTER_JOIN_S)
  }

  /** Host: Spotify's latest report goes into the shared music (only what changed is sent). */
  private share(now: SharedNowPlaying): void {
    if (!this.entity.doIOwnStore()) return
    if (now.title !== this.title.currentOrPendingValue) print(`${LOG_TAG} track changed: ${now.title}`)
    setIfChanged(this.title, now.title)
    setIfChanged(this.artist, now.artist)
    setIfChanged(this.album, now.album)
    setIfChanged(this.imageUrl, now.imageUrl)
    setIfChanged(this.uri, now.uri)
    setIfChanged(this.playing, now.playing)
  }

  /** Host: a command is going to the bridge now. One line each, so "exactly one play" can be counted. */
  private onBridgeCommand(what: SpotifyCommand): void {
    const forWhom = this.askedBy || SessionController.getInstance().getLocalUserName() || "this wearer"
    if (!forWhom.endsWith(" joining")) {
      if (what === "play" || what === "playUri") this.wantsPlay = true
      else if (what === "pause") this.wantsPlay = false
    }
    this.askedBy = ""
    print(`${LOG_TAG} bridge: ${what} (for ${forWhom})`)
    this.shareIn = SHARE_AFTER_COMMAND_S
  }

  /** Guest: the host's music, through the path the host's own Spotify reports take. */
  private follow(): void {
    const playing = !!this.playing.currentValue
    if (this.followed !== playing) {
      print(`${LOG_TAG} following: ${playing ? "playing" : "paused"}`)
      this.followed = playing
    }
    const title = this.title.currentValue || ""
    if (!title || !this.spotify || !this.spotify.onNowPlaying) return
    this.spotify.onNowPlaying(
      title,
      this.artist.currentValue || "",
      playing,
      this.imageUrl.currentValue || "",
      this.album.currentValue || "",
    )
  }

  /** Guest: a play/pause/skip goes to the host, whose Spotify plays for everyone. */
  private ask(what: SpotifyCommand, uri?: string): void {
    print(`${LOG_TAG} asked host: ${what}`)
    const request: Request = {cmd: what, uri: uri || ""}
    this.entity.sendEvent(REQUEST, request, true)
  }

  /** Host: a guest's request, carried out once, here. */
  private onRequest(message: NetworkMessage<unknown>): void {
    if (!this.entity.doIOwnStore() || !this.spotify) return
    const request = message.data as Request
    if (!request || COMMANDS.indexOf(request.cmd) < 0) return
    // Only a request from another wearer in this session (never one of ours, or a stranger's).
    const session = SessionController.getInstance()
    const sender = message.senderConnectionId
    const user = sender && sender !== session.getLocalConnectionId() ? session.getUserByConnectionId(sender) : null
    if (!user) return
    const name = user.displayName || "a guest"
    print(`${LOG_TAG} request from ${name}: ${request.cmd}`)
    const spotify = this.spotify
    this.askedBy = name // read by onBridgeCommand, which the call below runs at once
    switch (request.cmd) {
      case "play":
        spotify.play()
        break
      case "pause":
        spotify.pause()
        break
      case "next":
        spotify.next()
        break
      case "previous":
        spotify.previous()
        break
      case "playUri":
        if (request.uri) spotify.playUri(request.uri)
        break
    }
    this.askedBy = ""
  }
}

function setIfChanged(prop: StorageProperty<any>, value: string | boolean): void {
  if (prop.currentOrPendingValue !== value) prop.setPendingValue(value)
}

function findInScene<T>(typeName: string): T | null {
  const count = global.scene.getRootObjectsCount()
  for (let i = 0; i < count; i++) {
    const found = searchFor(global.scene.getRootObject(i), typeName)
    if (found) return found as unknown as T
  }
  return null
}

function searchFor(obj: SceneObject, typeName: string): Component | null {
  const c = obj.getComponent(typeName as keyof ComponentNameMap) as Component
  if (c) return c
  for (let i = 0; i < obj.getChildrenCount(); i++) {
    const found = searchFor(obj.getChild(i), typeName)
    if (found) return found
  }
  return null
}

function findChild(root: SceneObject, name: string): SceneObject | null {
  for (let i = 0; i < root.getChildrenCount(); i++) {
    const child = root.getChild(i)
    if (child.name === name) return child
    const deeper = findChild(child, name)
    if (deeper) return deeper
  }
  return null
}
