/**
 * Together: the way into a shared session, and back out.
 *
 * The Lens starts alone, exactly as it always has: SyncKit's start mode is Off, so no
 * start menu stands in front of the cover. A small glass "Together" pill waits under the
 * Spotify controls: it follows them under the cover, and shows only while the cover is in
 * Ready. It is not their child, so it shows even while the scanner keeps the cover hidden
 * (a guest-to-be has nothing to scan). Pinch it and SyncKit joins a session (pinch again
 * while joining to cancel); once the session is ready the pill counts who is there.
 * Leaving takes two pinches: "Leave?", then a second pinch within 3 s.
 *
 * A launch into multiplayer from the system (SyncKit's StartMultiplayer launch
 * parameter) still joins on its own. A failed join brings up SyncKit's own start menu
 * with its alert, as SyncKit does in Off mode.
 *
 * Nothing in the solo flow depends on this script: without it the Lens is the solo Lens.
 */
import {SessionController} from "SyncKit.lspkg/Core/SessionController"
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {ElementContent} from "UIKit.lspkg/Scripts/Components/Content/ElementContent"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {createChildSceneObjectWithParentLayer} from "UIKit.lspkg/Scripts/Utility/SceneUtilities"
import {SpotifyPanel} from "../../Spotify/Scripts/SpotifyPanel"
import {buttonRows, InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"

const LOG_TAG = "[Together]"

// In the Spotify row's own cm (the row is scaled 0.55 under the cover).
const PILL_WIDTH = 13
const PILL_HEIGHT = 4.4
// The pill's middle, below the row's middle. A grown button reaches 2.2 x 1.22 = 2.68 below the
// row's middle and the pill 2.2 above its own: (10.5 - 2.2 - 2.68) x 0.55 = 3.1 cm clear (J7).
const PILL_BELOW_ROW = 10.5
const TEXT_SIZE = 34

const WORDS_IDLE = "Together"
const WORDS_JOINING = "Joining\u2026"
const WORDS_FAILED = "Couldn't join"
const FAILED_S = 3
const LEAVE_CONFIRM_S = 3
const PINCH_GAP_S = 0.6 // one pinch can end twice (two interactors): pinches closer than this count once
const STUDIO_MONITOR = "STUDIO_CONNECTED_LENS_MONITOR" // Lens Studio's monitor joins every session in Preview
const PRESENCE_S = 3 // "<name> is here" / "<name> left" stays this long on the cover's label

@component
export class TogetherJoin extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("The pill hangs under this object. Not set: the SpotifyPanel in the scene; without one, this object.")
  host: SceneObject

  private button: Button | null = null
  private content: ElementContent | null = null
  private joining = false
  private cancelled = false // a join cancelled before the session existed: leave as soon as it does
  private failedFor = 0 // seconds left to show that the last join failed
  private shownWords = ""
  private lastPinchAt = -10
  private leaveFor = 0 // seconds left in which a second pinch leaves
  private pill: SceneObject | null = null
  private rowT: Transform | null = null // the Spotify row the pill follows
  private track: InsideTheTrackInteraction | null = null

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart(): void {
    const session = SessionController.getInstance()
    session.onConnectionFailed.add((code: string, description: string) => {
      this.joining = false
      this.failedFor = code === "CancelledByUser" ? 0 : FAILED_S
      print(`${LOG_TAG} Join failed (${code}): ${description}`)
    })
    session.onReady.add(() => {
      this.joining = false
      print(`${LOG_TAG} Session ready: ${session.getUsers().length} here, host: ${session.isHost()}`)
      this.leaveIfCancelled()
    })
    session.onSessionResumed.add(() => {
      this.joining = false // a rejoin in the same Lens run resumes instead of firing onReady
      print(`${LOG_TAG} Session resumed: ${session.getUsers().length} here`)
      this.leaveIfCancelled()
    })
    session.onSessionLeft.add((reason: string) => {
      this.joining = false
      this.leaveFor = 0
      print(`${LOG_TAG} Left the session (${reason})`)
    })
    // Presence is quiet (D9): one line on the cover's label, nothing else.
    session.onUserJoinedSession.add((_s, user) => this.presence(`${nameOf(user)} is here`))
    session.onUserLeftSession.add((_s, user) => {
      if (user && user.displayName !== STUDIO_MONITOR) this.presence(`${nameOf(user)} left`)
    })
    this.track = findInScene<InsideTheTrackInteraction>(InsideTheTrackInteraction.getTypeName())

    if (!this.host) {
      const panel = findSpotifyPanel()
      this.host = panel ? panel.getSceneObject() : this.sceneObject
    }
    // The pill follows the row (see follow()) without being its child: the row's cover may be hidden.
    this.rowT = this.host.getTransform()
    const pill = createChildSceneObjectWithParentLayer("TogetherPill", this.sceneObject)
    this.pill = pill
    buttonRows.push(pill) // a pinch on or near it is the pill's, never a pull of the cover
    this.follow()
    const button = pill.createComponent(Button.getTypeName()) as Button
    button.setVariant({theme: "System3", shape: "Capsule", style: "Prism"})
    button.size = new vec3(PILL_WIDTH, PILL_HEIGHT, 1)
    button.initialize()
    this.content = addContentToElement(pill, {text: WORDS_IDLE, textSize: TEXT_SIZE})
    button.onTriggerUp.add(() => this.onPinch())
    this.button = button
    this.show(WORDS_IDLE)
  }

  private onPinch(): void {
    const now = getTime()
    if (now - this.lastPinchAt < PINCH_GAP_S) return
    this.lastPinchAt = now
    const session = SessionController.getInstance()
    if (session.getIsReady()) {
      if (this.leaveFor <= 0) {
        this.leaveFor = LEAVE_CONFIRM_S // "Leave?": the next pinch within 3 s leaves
        return
      }
      this.leaveFor = 0
      print(`${LOG_TAG} Leaving the session`)
      session.leaveSession()
      return
    }
    if (this.joining) {
      this.joining = false
      this.cancelled = true // early in a join there is no session to leave yet (M6)
      print(`${LOG_TAG} Join cancelled`)
      session.leaveSession()
      return
    }
    this.cancelled = false
    this.joining = true
    print(`${LOG_TAG} Joining a session`)
    session.startMultiplayer()
  }

  private leaveIfCancelled(): void {
    if (!this.cancelled) return
    this.cancelled = false
    print(`${LOG_TAG} Leaving: the join was cancelled`)
    SessionController.getInstance().leaveSession()
  }

  /** The words follow the session every frame: a late or missed event never leaves them stale. */
  private onUpdate(): void {
    if (!this.button) {
      return
    }
    this.follow()
    this.failedFor = Math.max(0, this.failedFor - getDeltaTime())
    this.leaveFor = Math.max(0, this.leaveFor - getDeltaTime())
    const session = SessionController.getInstance()
    if (session.getIsReady()) {
      const n = session.getUsers().length
      if (this.leaveFor > 0) this.show("Leave?")
      else this.show(session.isSingleplayer() ? "Solo \u00b7 leave" : `Together \u00b7 ${n}`)
    } else if (this.joining) {
      this.show(WORDS_JOINING)
    } else {
      this.show(this.failedFor > 0 ? WORDS_FAILED : WORDS_IDLE)
    }
  }

  /** Under the Spotify row, as if its child; shown only while the cover is in Ready (not carried or open). */
  private follow(): void {
    if (!this.pill || !this.rowT) return
    // Not while the controls are hidden either (the cover rides a phone): it would hang under it (M7).
    const ready = (!this.track || this.track.stageName === "Ready") && this.host.enabled
    if (this.pill.enabled !== ready) this.pill.enabled = ready
    if (!ready) return
    const t = this.pill.getTransform()
    t.setWorldPosition(this.rowT.getWorldTransform().multiplyPoint(new vec3(0, -PILL_BELOW_ROW, 0)))
    t.setWorldRotation(this.rowT.getWorldRotation())
    t.setWorldScale(this.rowT.getWorldScale())
  }

  private presence(words: string): void {
    print(`${LOG_TAG} ${words}`)
    const track = this.track
    // Inside the Track's own label line, the one its hints use ("say" is private to it).
    const label = track as unknown as {say?: (words: string, seconds?: number) => void}
    if (label && typeof label.say === "function") label.say(words, PRESENCE_S)
  }

  private show(words: string): void {
    if (words !== this.shownWords && this.content) {
      this.shownWords = words
      this.content.text = words
    }
  }
}

function nameOf(user: ConnectedLensModule.UserInfo): string {
  return user && user.displayName ? user.displayName : "Someone"
}

/** The SpotifyPanel in the scene, or null. */
function findSpotifyPanel(): SpotifyPanel | null {
  return findInScene<SpotifyPanel>(SpotifyPanel.getTypeName())
}

/** The first component of this type in the scene, or null. */
function findInScene<T>(type: string): T | null {
  const visit = (obj: SceneObject): T | null => {
    const here = obj.getComponent(type as keyof ComponentNameMap) as unknown as T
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
