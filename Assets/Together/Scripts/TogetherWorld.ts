/**
 * Together: one portal, at one real spot, for everyone ("Same room, same place").
 *
 * The open world lives on the entity "itt_world" as one JSON value (so it always arrives
 * whole): an id per open or close, open or not, where the opener dropped the cover and where
 * their eyes were, the level direction they looked, who it was and the album. Positions are
 * in ColocatedWorld's space, which every device shares.
 *
 *   a wearer opens   their portal opens as always; the state is written (by the owner, the
 *                    host; a guest asks the host with a "world" event). Every other device in
 *                    Ready opens the same portal at the same spot, facing the same way, with
 *                    no carry and no music (the opener's open asked the host to play)
 *   a wearer closes  the state says closed; it closes everywhere (only the closer pauses)
 *   a late joiner    finds the state open and opens it, with no gesture
 *   a world stands   a wearer who lets go then joins it where it stands; it does not move (M10)
 *
 * The opener's choice of world or room travels with the state, and a device whose cover is
 * still loading waits up to ALBUM_WAIT_S for the opener's album before it opens (I1); the pill
 * stays hidden meanwhile (D19).
 *
 * The other wearers are told on the label line what happened (P7), never the one who did it:
 * "<A> opened <album>", "You joined <A>'s <album>" (a late join, or a let-go into a standing
 * world), "<B> put it back". Each is logged as "[Together] told: <words>".
 *
 * Lives under SyncKit's EnableOnReady: solo, nothing here runs and Inside the Track's hooks stay null.
 */
import {SessionController} from "SyncKit.lspkg/Core/SessionController"
import {SyncEntity} from "SyncKit.lspkg/Core/SyncEntity"
import {StorageProperty} from "SyncKit.lspkg/Core/StorageProperty"
import {StoragePropertySet} from "SyncKit.lspkg/Core/StoragePropertySet"
import {NetworkIdOptions} from "SyncKit.lspkg/Core/NetworkIdTools"
import {NetworkIdType} from "SyncKit.lspkg/Core/NetworkIdType"
import {NetworkMessage} from "SyncKit.lspkg/Core/NetworkMessage"
import {InsideTheTrackInteraction, SharedOpen} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"
import {myName, userName} from "./TogetherSpace"
import {holdPill} from "./TogetherRole"

const LOG_TAG = "[Together]"
export const WORLD_ID = "itt_world"
const WORLD_REQUEST = "world"
/** A guest's own open waits this long for the host to write it before other states may move it. */
const OWN_WRITE_WAIT_S = 3
/** A remote open waits this long for this device's cover to reach the opener's album. */
const ALBUM_WAIT_S = 4
/** P7: the label line's words stay this long (as P2's "is here"). */
const TELL_S = 3

type Triple = [number, number, number]
type WorldState = {
  id: string
  open: boolean
  drop: Triple
  head: Triple
  out: Triple
  by: string
  byId: string
  album: string
  /** The opener's cover picture (N3): a remote open waits for this rather than for the album's name. */
  image?: string
  /** The opener's choice: a whole world (true) or a room. Absent: this device's cover decides. */
  world?: boolean
  /** A close: the id of the open it closes. A close of an older open is stale and dropped (M1). */
  of?: string
}

@component
export class TogetherWorld extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("Jorge's Inside the Track. Not set: the one in the scene.")
  insideTheTrack: InsideTheTrackInteraction

  private state = StorageProperty.manualString("state", "")
  private entity: SyncEntity
  private hooked = false
  private changed = false
  private shown = "" // id of the open world shown here, "" if none
  private count = 0
  private waitFor = "" // a guest's own state on its way through the host
  private waitUntil = 0
  private albumWaitId = "" // the open whose album this device's cover is still loading
  private albumWaitSince = 0
  private joined: WorldState | null = null // a shared world this wearer stepped into: logged next frame
  private fresh = false // P7: no state applied yet in this session: an open world now is a late join

  onAwake(): void {
    if (!this.insideTheTrack) {
      this.insideTheTrack = findInScene<InsideTheTrackInteraction>(InsideTheTrackInteraction.getTypeName())
    }
    this.entity = new SyncEntity(
      this,
      new StoragePropertySet([this.state]),
      true, // like the music: the first to join owns it; the others ask
      "Session",
      new NetworkIdOptions(NetworkIdType.Custom, WORLD_ID),
    )
    this.state.onRemoteChange.add(() => (this.changed = true))
    this.entity.onEventReceived.add(WORLD_REQUEST, (message: NetworkMessage<unknown>) => this.onRequest(message))
    SessionController.getInstance().onSessionLeft.add(() => this.unhook())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
    this.createEvent("OnDestroyEvent").bind(() => this.unhook())
  }

  private onUpdate(): void {
    const ready = SessionController.getInstance().getIsReady() && this.entity.isSetupFinished
    if (!ready) {
      if (this.hooked) this.unhook()
      return
    }
    if (!this.hooked) this.hook()
    if (this.joined) {
      this.logOpen(this.joined)
      this.joined = null
    }
    if (this.changed) {
      this.changed = false
      this.apply(this.read())
    }
  }

  /** Every session (a rejoin too): Inside the Track tells this script about the wearer's own opens and closes. */
  private hook(): void {
    const track = this.insideTheTrack
    if (!track) return
    track.onOpened = (drop, head, out) => this.openedHere(drop, head, out)
    track.onClosed = () => this.closedHere()
    track.sharedOpen = () => this.sharedOpen()
    this.hooked = true
    this.shown = ""
    this.fresh = true
    this.changed = true // a late joiner opens what is open
  }

  private unhook(): void {
    const track = this.insideTheTrack
    if (track) {
      track.onOpened = null
      track.onClosed = null
      track.sharedOpen = null
    }
    this.hooked = false
    this.shown = ""
    this.waitFor = ""
  }

  /** This wearer opened the portal: everyone else opens it at the same spot. */
  private openedHere(drop: vec3, head: vec3, out: vec3): void {
    const frame = colocated().getInvertedWorldTransform()
    const session = SessionController.getInstance()
    const next: WorldState = {
      id: this.nextId(),
      open: true,
      drop: triple(frame.multiplyPoint(drop)),
      head: triple(frame.multiplyPoint(head)),
      out: triple(frame.multiplyDirection(out)),
      by: myName(), // never empty (N1)
      byId: session.getLocalConnectionId() || "",
      album: this.insideTheTrack.coverAlbum,
      image: this.insideTheTrack.coverImageUrl,
      world: this.insideTheTrack.opensWorld,
    }
    this.shown = next.id
    this.logOpen(next)
    this.publish(next)
  }

  /**
   * This wearer closed the portal: it closes everywhere. False for a stale close (a newer open
   * is in the store): nothing is sent, and Inside the Track leaves the music playing (N2).
   */
  private closedHere(): boolean {
    const session = SessionController.getInstance()
    const last = this.read()
    const of = this.shown
    this.shown = ""
    // Every device checks its copy of the store (N2), not only the owner: a guest's pause would
    // otherwise go out before the owner drops its close.
    if (last && last.open && of && last.id !== of) {
      // A newer open came while this wearer closed an older one: it stays, and opens here again.
      print(`${LOG_TAG} stale close of ${of} dropped: ${last.by}'s world stays`)
      this.changed = true
      return false
    }
    const next: WorldState = {
      id: this.nextId(),
      open: false,
      drop: last ? last.drop : [0, 0, 0],
      head: last ? last.head : [0, 0, 0],
      out: last ? last.out : [0, 0, -1],
      by: myName(),
      byId: session.getLocalConnectionId() || "",
      album: last ? last.album : "",
      of,
    }
    print(`${LOG_TAG} world closed by ${next.by}`)
    this.publish(next)
    return true
  }

  private publish(next: WorldState): void {
    if (this.entity.doIOwnStore()) {
      this.state.setPendingValue(JSON.stringify(next))
      return
    }
    this.waitFor = next.id
    this.waitUntil = getTime() + OWN_WRITE_WAIT_S
    this.entity.sendEvent(WORLD_REQUEST, next, true)
  }

  /** Owner: a guest opened or closed; its state goes into the store, and here too. */
  private onRequest(message: NetworkMessage<unknown>): void {
    if (!this.entity.doIOwnStore()) return
    const session = SessionController.getInstance()
    const sender = message.senderConnectionId
    const user = sender && sender !== session.getLocalConnectionId() ? session.getUserByConnectionId(sender) : null
    const next = message.data as WorldState
    if (!user || !isState(next)) return
    const last = this.read()
    if (!next.open && next.of && last && last.open && last.id !== next.of) {
      // Its pause may already be out (the guest's copy was older): a known limit (N2).
      print(`${LOG_TAG} stale close from ${userName(user)} dropped: ${last.by}'s world stays`)
      return
    }
    next.by = userName(user)
    next.byId = sender
    this.state.setPendingValue(JSON.stringify(next))
    this.apply(next) // the owner's own write is no remote change
  }

  /** Makes this device show what the state says. */
  private apply(state: WorldState | null): void {
    const track = this.insideTheTrack
    if (!state || !track) {
      this.fresh = false // nothing was open when this wearer joined
      return
    }
    if (this.waitFor) {
      if (state.id === this.waitFor || getTime() > this.waitUntil) {
        this.waitFor = ""
      } else {
        this.changed = true // look again once the wait is over: the host may never write ours
        return // an older state than this wearer's own, which is on its way
      }
    }
    if (!state.open) {
      this.fresh = false
      if (this.shown) {
        this.shown = ""
        print(`${LOG_TAG} world closed by ${state.by}`)
        track.closeFromAfar(state.by)
        this.tell(`${state.by} put it back`)
      }
      return
    }
    if (state.id === this.shown) {
      this.fresh = false
      return
    }
    const stage = track.stageName
    if (stage === "Opening" || stage === "Inside") {
      // Another portal is open here (two opens crossed): it gives way to the one the store kept.
      if (this.shown) {
        print(`${LOG_TAG} world moves to ${state.by}'s`)
        this.shown = ""
        track.closeFromAfar(state.by)
      }
      this.changed = true // open it once this wearer is back in Ready
      return
    }
    if (stage !== "Ready") {
      this.changed = true // busy (carrying, closing): try again next frame
      return
    }
    // The opener's cover: one still loading here waits for it a moment (I1).
    if (!sameCover(state, track)) {
      if (this.albumWaitId !== state.id) {
        this.albumWaitId = state.id
        this.albumWaitSince = getTime()
      }
      if (getTime() - this.albumWaitSince < ALBUM_WAIT_S) {
        holdPill(0.2) // D19: a shared world is about to open here (renewed each frame: never sticks)
        this.changed = true
        return
      }
      print(`${LOG_TAG} cover still not ${state.album} here: opening ${state.by}'s anyway`)
    }
    const w = this.toWorld(state)
    if (track.openFromAfar(w.drop, w.head, w.out, state.by, typeof state.world === "boolean" ? state.world : null)) {
      this.shown = state.id
      this.logOpen(state)
      this.tell(this.fresh ? joinedWords(state) : `${state.by} opened ${state.album || "the cover"}`)
      this.fresh = false
    }
  }

  /** ITT asks as this wearer lets go: the world open for everyone, if one stands and isn't shown here. */
  private sharedOpen(): SharedOpen | null {
    const state = this.read()
    if (!state || !state.open || state.id === this.shown) return null
    if (this.waitFor) return null // this wearer's own open is on its way
    const w = this.toWorld(state)
    this.shown = state.id
    this.joined = state
    print(`${LOG_TAG} joining ${state.by}'s open world instead of moving it`)
    this.tell(joinedWords(state))
    return {drop: w.drop, head: w.head, out: w.out, by: state.by, world: typeof state.world === "boolean" ? state.world : null}
  }

  /** The state's spot in this device's world space; `out` kept level (M9). */
  private toWorld(state: WorldState): {drop: vec3; head: vec3; out: vec3} {
    const frame = colocated().getWorldTransform()
    const o = frame.multiplyDirection(vec(state.out))
    let out = new vec3(o.x, 0, o.z)
    out = out.length > 1e-3 ? out.normalize() : new vec3(0, 0, -1)
    return {drop: frame.multiplyPoint(vec(state.drop)), head: frame.multiplyPoint(vec(state.head)), out}
  }

  /** P7: one line on the label for this wearer, about what another did. */
  private tell(words: string): void {
    print(`${LOG_TAG} told: ${words}`)
    if (this.insideTheTrack) this.insideTheTrack.tell(words, TELL_S)
  }

  /** The line both wearers' logs must agree on: the portal's middle, in the shared space. */
  private logOpen(state: WorldState): void {
    const track = this.insideTheTrack
    const at = colocated().getInvertedWorldTransform().multiplyPoint(track.pictureAhead)
    const world = track.worldAlbum || "none"
    print(`${LOG_TAG} world open at (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}) by ${state.by}, world: ${world}`)
  }

  private read(): WorldState | null {
    const json = this.state.currentOrPendingValue
    if (!json) return null
    try {
      const parsed = JSON.parse(json as string)
      return isState(parsed) ? parsed : null
    } catch (e) {
      return null
    }
  }

  private nextId(): string {
    this.count++
    return `${SessionController.getInstance().getLocalConnectionId() || "me"}#${this.count}#${Math.floor(getTime() * 1000)}`
  }
}

/** ColocatedWorld's transform: the space every device shares (the world itself if there is none). */
function colocated(): Transform {
  const located = SessionController.getInstance().getLocatedAtComponent()
  return located ? located.getSceneObject().getTransform() : global.scene.getRootObject(0).getTransform()
}

function triple(v: vec3): Triple {
  return [v.x, v.y, v.z]
}

function vec(t: Triple): vec3 {
  return new vec3(t[0], t[1], t[2])
}

/** P7: stepping into a world someone else opened. */
function joinedWords(state: WorldState): string {
  return state.album ? `You joined ${state.by}'s ${state.album}` : `You joined ${state.by}`
}

/**
 * This device's cover is the opener's (N3): the same picture, or else album names that match
 * once tidied ("Flower Boy" and "Flower Boy (Deluxe)" do). No album to compare: no wait.
 */
function sameCover(state: WorldState, track: InsideTheTrackInteraction): boolean {
  if (state.image && track.coverImageUrl === state.image) return true
  if (!state.album) return true
  const theirs = tidy(state.album)
  const mine = tidy(track.coverAlbum)
  return !!mine && (mine === theirs || mine.indexOf(theirs) === 0 || theirs.indexOf(mine) === 0)
}

/** An album name for comparing: lower case, no bracketed edition, single spaces. */
function tidy(album: string): string {
  return album.toLowerCase().replace(/[(\[].*?[)\]]/g, " ").replace(/\s+/g, " ").trim()
}

function isState(s: unknown): s is WorldState {
  const w = s as WorldState
  return (
    !!w &&
    typeof w.id === "string" &&
    typeof w.open === "boolean" &&
    Array.isArray(w.drop) &&
    Array.isArray(w.head) &&
    Array.isArray(w.out)
  )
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
