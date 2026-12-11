/**
 * Together: makes the head stores (TogetherHead), ours and one reader per other wearer (H0).
 * Lives on EnableOnReady/Together/TogetherPresence.
 *
 * Every session (a rejoin too): our own head as soon as the session is ready. Once a second,
 * a reader for each other wearer whose own head store already exists: a reader made earlier
 * would create that store itself, unowned (an orphan, and a phantom at the origin). A wearer
 * who leaves takes their store with them ("Owner" persistence destroys every copy); their
 * reader is dropped here too.
 */
import {SessionController} from "SyncKit.lspkg/Core/SessionController"
import {HEAD_ID_PREFIX, TogetherHead} from "./TogetherHead"
import {clearPeers, myName, removePeer, userName} from "./TogetherSpace"

const STUDIO_MONITOR = "STUDIO_CONNECTED_LENS_MONITOR"
const LOOK_EVERY_S = 1

@component
export class TogetherPresence extends BaseScriptComponent {
  private heads = new Map<string, SceneObject>() // connectionId -> its head object
  private inSession = false
  private lookIn = 0

  onAwake(): void {
    const session = SessionController.getInstance()
    session.onUserLeftSession.add((_s, user) => {
      if (user && user.connectionId) this.dropHead(user.connectionId)
    })
    session.onSessionLeft.add(() => this.reset())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onUpdate(): void {
    const session = SessionController.getInstance()
    if (!session.getIsReady()) {
      if (this.inSession) this.reset()
      return
    }
    const me = session.getLocalConnectionId() || ""
    if (!this.inSession) {
      this.inSession = true
      this.lookIn = 0
      if (me) this.ensureHead(me, true, myName()) // never empty: an empty name is never a peer (N1)
    }
    this.lookIn -= getDeltaTime()
    if (this.lookIn > 0) return
    this.lookIn = LOOK_EVERY_S
    for (const user of session.getUsers()) {
      const id = user.connectionId
      if (!id || id === me || user.displayName === STUDIO_MONITOR) continue
      const had = this.heads.get(id)
      if (had && !isNull(had)) continue // (SyncKit destroys a reader whose wearer's store went)
      if (session.getStoreInfoById(HEAD_ID_PREFIX + id)) this.ensureHead(id, false, userName(user))
    }
  }

  private ensureHead(id: string, mine: boolean, name: string): void {
    const existing = this.heads.get(id)
    if (existing && !isNull(existing)) return
    const obj = global.scene.createSceneObject(`${mine ? "MyHead" : "Head"}_${id.substring(0, 8)}`)
    obj.setParent(this.sceneObject)
    const head = obj.createComponent(TogetherHead.getTypeName()) as TogetherHead
    head.begin(id, mine, name)
    this.heads.set(id, obj)
  }

  private dropHead(id: string): void {
    const obj = this.heads.get(id)
    this.heads.delete(id)
    removePeer(id)
    if (obj && !isNull(obj)) obj.destroy()
  }

  private reset(): void {
    this.inSession = false
    // Our own head object goes with our Owner store on the leave (SyncKit); readers by us.
    this.heads.forEach((obj) => {
      if (obj && !isNull(obj)) obj.destroy()
    })
    this.heads.clear()
    clearPeers()
  }
}
