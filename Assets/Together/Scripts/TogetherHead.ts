/**
 * Together: one wearer's head, on that wearer's own store "itt_head_<connectionId>" (H0).
 *
 * Made at runtime by TogetherPresence, one SceneObject per wearer (a SyncEntity binds to its
 * script, so each entity needs its own component). begin() right after createComponent():
 *
 *   mine    owns the store ("Owner" persistence: the server deletes it when this wearer
 *           leaves, and every copy of this object goes with it). Writes the head position
 *           and level facing in ColocatedWorld space, at most 5 times a second, only when
 *           they moved (1 cm / 3 deg).
 *   theirs  reads it (made only once that store exists: see TogetherPresence), and keeps
 *           TogetherSpace's people list up to date for the hand-over: only while the store's
 *           owner is that wearer and they have written it (their name is in it).
 */
import {SyncEntity} from "SyncKit.lspkg/Core/SyncEntity"
import {StorageProperty} from "SyncKit.lspkg/Core/StorageProperty"
import {StoragePropertySet} from "SyncKit.lspkg/Core/StoragePropertySet"
import {NetworkIdOptions} from "SyncKit.lspkg/Core/NetworkIdTools"
import {NetworkIdType} from "SyncKit.lspkg/Core/NetworkIdType"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {BeveledPrism} from "UIKit.lspkg/Scripts/Visuals/BeveledPrism/BeveledPrism"
import {
  PRISM_HOVER_COLORS,
  PRISM_IDLE_COLORS,
  PrismStateColors,
} from "UIKit.lspkg/Scripts/Themes/System-3.0/Gradients/PrismPalette"
import {mix} from "../../InsideTheTrack/Scripts/CoverFrame"
import {dirToShared, flat, fromShared, isAimed, removePeer, setPeer, toShared} from "./TogetherSpace"

export const HEAD_ID_PREFIX = "itt_head_"
const WRITE_EVERY_S = 0.2 // H0: at most 5 Hz
const MOVED_CM = 1
const TURNED_DOT = Math.cos((3 * Math.PI) / 180)
// P6 (optional): a faint glass dot above each other wearer's head. false turns it off.
const HEAD_DOT = true
const DOT_CM = 2.4 // <= 3 cm
const DOT_ABOVE = 18 // cm above the eyes
const DOT_MOVE_CM = 1 // N6: the dot turns again only once the eyes or their head moved this far
// P6b: aimed at by this wearer's carry, the dot takes the hover colours (as CoverFrame) and grows.
const AIMED_GROW = 1.3
const LIGHT_RATE = 12 // 1/s, as CoverFrame's hover

@component
export class TogetherHead extends BaseScriptComponent {
  private head = StorageProperty.manualVec3("head", vec3.zero())
  private fwd = StorageProperty.manualVec3("fwd", new vec3(0, 0, -1))
  private who = StorageProperty.manualString("name", "")
  private entity: SyncEntity | null = null
  private connectionId = ""
  private mine = false
  private writeIn = 0
  private camT: Transform | null = null
  private dotT: Transform | null = null
  private dot: BeveledPrism | null = null
  private lit = 0 // P6b: 0 resting, 1 aimed at
  private shownLit = -1
  private dirty = true // N6: the store changed since the peer was last set
  private isPeer = false
  private dotFor = new vec3(1e6, 1e6, 1e6) // where the eyes were when the dot last turned to them

  onAwake(): void {
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
    this.createEvent("OnDestroyEvent").bind(() => {
      if (!this.mine && this.connectionId) removePeer(this.connectionId)
      this.isPeer = false
    })
  }

  /** Once, right after the component is made. */
  begin(connectionId: string, mine: boolean, name: string): void {
    this.connectionId = connectionId
    this.mine = mine
    this.camT = WorldCameraFinderProvider.getInstance().getTransform()
    if (mine) {
      this.who.setPendingValue(name)
    } else if (HEAD_DOT) {
      this.makeDot()
    }
    this.entity = new SyncEntity(
      this,
      new StoragePropertySet([this.head, this.fwd, this.who]),
      mine, // only the wearer claims their own head
      "Owner",
      new NetworkIdOptions(NetworkIdType.Custom, HEAD_ID_PREFIX + connectionId),
    )
    if (!mine) {
      const changed = () => (this.dirty = true)
      this.head.onRemoteChange.add(changed)
      this.fwd.onRemoteChange.add(changed)
      this.who.onRemoteChange.add(changed)
    }
  }

  private onUpdate(): void {
    const entity = this.entity
    if (!entity || !entity.isSetupFinished) return
    if (this.mine) {
      this.writeIn -= getDeltaTime()
      if (this.writeIn > 0 || !entity.doIOwnStore() || !this.camT) return
      this.writeIn = WRITE_EVERY_S
      const head = toShared(this.camT.getWorldPosition())
      let look = flat(this.camT.back) // a camera looks down its local -Z
      if (look.length < 0.01) look = new vec3(0, 0, -1)
      const fwd = flat(dirToShared(look.normalize())).normalize()
      const lastHead = this.head.currentOrPendingValue as vec3
      const lastFwd = this.fwd.currentOrPendingValue as vec3
      if (!lastHead || lastHead.distance(head) > MOVED_CM) this.head.setPendingValue(head)
      if (!lastFwd || lastFwd.dot(fwd) < TURNED_DOT) this.fwd.setPendingValue(fwd)
      return
    }
    // Only a real wearer: the store is theirs and they have written it.
    const owner = entity.ownerInfo
    const who = this.who.currentValue as string
    const head = this.head.currentValue as vec3
    if (!head || !who || !entity.isStoreOwned() || !owner || owner.connectionId !== this.connectionId) {
      if (this.isPeer) {
        this.isPeer = false
        removePeer(this.connectionId)
        if (this.dotT) this.dotT.getSceneObject().enabled = false
      }
      return
    }
    // N6: the peer (a new object) only when the store changed or it just became a peer.
    const moved = this.dirty || !this.isPeer
    if (moved) {
      this.dirty = false
      this.isPeer = true
      setPeer({
        id: this.connectionId,
        name: who,
        head,
        fwd: (this.fwd.currentValue as vec3) || new vec3(0, 0, -1),
      })
    }
    if (this.dotT && this.camT) {
      this.placeDot(head, moved)
      this.setAimed(isAimed(this.connectionId))
    }
  }

  /** P6b: lit and a little larger while this wearer's carry aims at them; eases back after. */
  private setAimed(aimed: boolean): void {
    const ease = 1 - Math.exp(-LIGHT_RATE * getDeltaTime())
    this.lit += ((aimed ? 1 : 0) - this.lit) * ease
    if (this.lit < 0.002) this.lit = 0
    if (!this.dot || !this.dot.initialized || Math.abs(this.lit - this.shownLit) < 0.002) return
    this.shownLit = this.lit
    paint(this.dot, mix(PRISM_IDLE_COLORS, PRISM_HOVER_COLORS, this.lit))
    const s = 1 + (AIMED_GROW - 1) * this.lit
    this.dotT.setWorldScale(new vec3(s, s, s))
  }

  /** The dot over their head, turned to this wearer's eyes; only when either moved (N6). */
  private placeDot(head: vec3, moved: boolean): void {
    const dot = this.dotT.getSceneObject()
    if (!dot.enabled) dot.enabled = true
    const eyes = this.camT.getWorldPosition()
    if (!moved && eyes.distance(this.dotFor) < DOT_MOVE_CM) return
    this.dotFor = eyes
    const at = fromShared(head).add(vec3.up().uniformScale(DOT_ABOVE))
    this.dotT.setWorldPosition(at)
    this.dotT.setWorldRotation(quat.lookAt(eyes.sub(at).normalize(), vec3.up()))
  }

  /** P6: a small round glass, as UIKit's, turned to this wearer's eyes each frame. */
  private makeDot(): void {
    const obj = global.scene.createSceneObject("HeadDot") // a scene root: placed in world space
    obj.enabled = false // shown once they are a peer (placeDot)
    const prism = obj.createComponent(BeveledPrism.getTypeName()) as BeveledPrism
    prism.size = new vec2(DOT_CM, DOT_CM)
    prism.cornerRadius = DOT_CM / 2
    prism.depth = 0.4
    prism.bevelRadius = 0.2
    this.dot = prism
    this.dotT = obj.getTransform()
    this.createEvent("OnDestroyEvent").bind(() => {
      if (!isNull(obj)) obj.destroy()
    })
  }
}

/** UIKit prism colours onto a BeveledPrism's glass (as CoverFrame paints its frame). */
function paint(prism: BeveledPrism, c: PrismStateColors): void {
  const pass = prism.renderMeshVisual.mainPass
  pass.master0 = c.master0
  pass.master1 = c.master1
  pass.master2 = c.master2
  pass.accent0 = c.accent0
  pass.accent1 = c.accent1
  pass.accent2 = c.accent2
  pass.accent3 = c.accent3
}
