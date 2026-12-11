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
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"

const LOG_TAG = "[Together]"
export const WORLD_ID = "itt_world"
const WORLD_REQUEST = "world"
/** A guest's own open waits this long for the host to write it before other states may move it. */
const OWN_WRITE_WAIT_S = 3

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
    this.hooked = true
    this.shown = ""
    this.changed = true // a late joiner opens what is open
  }

  private unhook(): void {
    const track = this.insideTheTrack
    if (track) {
      track.onOpened = null
      track.onClosed = null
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
      by: session.getLocalUserName() || "",
      byId: session.getLocalConnectionId() || "",
      album: this.insideTheTrack.albumName,
    }
    this.shown = next.id
    this.logOpen(next)
    this.publish(next)
  }

  /** This wearer closed the portal: it closes everywhere. */
  private closedHere(): void {
    const session = SessionController.getInstance()
    const last = this.read()
    const next: WorldState = {
      id: this.nextId(),
      open: false,
      drop: last ? last.drop : [0, 0, 0],
      head: last ? last.head : [0, 0, 0],
      out: last ? last.out : [0, 0, -1],
      by: session.getLocalUserName() || "",
      byId: session.getLocalConnectionId() || "",
      album: last ? last.album : "",
    }
    this.shown = ""
    print(`${LOG_TAG} world closed by ${next.by}`)
    this.publish(next)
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
    next.by = user.displayName || "a guest"
    next.byId = sender
    this.state.setPendingValue(JSON.stringify(next))
    this.apply(next) // the owner's own write is no remote change
  }

  /** Makes this device show what the state says. */
  private apply(state: WorldState | null): void {
    const track = this.insideTheTrack
    if (!state || !track) return
    if (this.waitFor) {
      if (state.id === this.waitFor || getTime() > this.waitUntil) {
        this.waitFor = ""
      } else {
        return // an older state than this wearer's own, which is on its way
      }
    }
    if (!state.open) {
      if (this.shown) {
        this.shown = ""
        print(`${LOG_TAG} world closed by ${state.by}`)
        track.closeFromAfar(state.by)
      }
      return
    }
    if (state.id === this.shown) return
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
    const frame = colocated().getWorldTransform()
    const drop = frame.multiplyPoint(vec(state.drop))
    const head = frame.multiplyPoint(vec(state.head))
    const out = frame.multiplyDirection(vec(state.out)).normalize()
    if (track.openFromAfar(drop, head, out, state.by)) {
      this.shown = state.id
      this.logOpen(state)
    }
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
