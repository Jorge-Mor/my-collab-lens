/**
 * Together: the way into a shared session, and back out.
 *
 * The Lens starts alone, exactly as it always has: SyncKit's start mode is Off, so no
 * start menu stands in front of the cover. A small glass "Together" pill waits under the
 * Spotify controls: it follows them under the cover, and shows only while the cover is in
 * Ready (D19: never while carried, open, or riding a phone, nor while a shared world is about
 * to open here). It is not their child, so it shows even while the scanner keeps the cover
 * hidden (a guest-to-be has nothing to scan). Pinch it and SyncKit joins a session (pinch
 * again while joining to cancel); once the session is ready the pill counts who is there.
 * Leaving takes two pinches: "Leave?", then a second pinch 0.6 to 3 s later; the label line
 * then says "Back on your own".
 *
 * The pill's words: "Together", "Joining…", "Together · N", "Reconnecting…" (ready but no
 * users or no host yet: never "Together · 0"), "Leave?", "Leave" (a singleplayer session
 * from the launch parameter), and "Couldn't join" for 3 s.
 *
 * A launch into multiplayer from the system (SyncKit's StartMultiplayer launch parameter)
 * still joins on its own. A failed join does not bring up SyncKit's start menu (start mode
 * Off): the pill says "Couldn't join" and the cover's label line gives the reason.
 *
 * Nothing in the solo flow depends on this script: without it the Lens is the solo Lens.
 */
import {SessionController} from "SyncKit.lspkg/Core/SessionController"
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {InteractorTriggerType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import type {InteractorEvent} from "InteractionKit.lspkg/Core/Interactor/InteractorEvent"
import {ElementContent} from "UIKit.lspkg/Scripts/Components/Content/ElementContent"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {createChildSceneObjectWithParentLayer} from "UIKit.lspkg/Scripts/Utility/SceneUtilities"
import {SpotifyPanel} from "../../Spotify/Scripts/SpotifyPanel"
import {buttonRows, InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"
import {pillHeld, setTogetherCount} from "./TogetherRole"
import {coverBusy} from "../../InsideTheTrack/Scripts/CoverBusy"
import {userName} from "./TogetherSpace"

const LOG_TAG = "[Together]"

// In the Spotify row's own cm (the row is scaled 0.55 under the cover).
const PILL_WIDTH = 13
const PILL_HEIGHT = 4.4
// The pill's middle, below the row's middle. A grown button reaches 2.2 x 1.22 = 2.68 below the
// row's middle and the pill 2.2 above its own: (10.5 - 2.2 - 2.68) x 0.55 = 3.1 cm clear (J7).
const PILL_BELOW_ROW = 10.5
const TEXT_SIZE = 34

const WORDS_IDLE = "Together"
const WORDS_JOINING = "Joining…"
const WORDS_RECONNECTING = "Reconnecting…"
const WORDS_FAILED = "Couldn't join"
const WORDS_CONFIRM = "Leave?"
const WORDS_LEAVE = "Leave" // a singleplayer session (launch parameter): one word, as every other state
const WORDS_BACK = "Back on your own"
const FAILED_S = 3
const LEAVE_CONFIRM_S = 3
const LEAVE_MIN_GAP_S = 0.6 // the second Leave pinch comes at least this long after the first (and within 3 s)
const PINCH_GAP_S = 0.6 // one pinch can end twice (two interactors): pinches closer than this count once
const STUDIO_MONITOR = "STUDIO_CONNECTED_LENS_MONITOR" // Lens Studio's monitor joins every session in Preview
const SAY_S = 3 // words on the cover's label line: "<name> is here", "Back on your own", a failed join
const REASON_MAX = 40 // characters of a failed join's reason on the label line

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
  private leaving = false // this wearer pinched Leave: say "Back on your own" once the session is left
  private failedFor = 0 // seconds left to show that the last join failed
  private shownWords = ""
  private lastPinchAt = -10
  private leaveFor = 0 // seconds left in which a second pinch leaves
  private leaveAskedAt = -10 // when "Leave?" came up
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
      print(`${LOG_TAG} Join failed (${code}): ${description}`)
      if (code === "CancelledByUser") {
        this.failedFor = 0
        return
      }
      this.failedFor = FAILED_S
      this.say(`Couldn't join: ${short(description || code)}`)
    })
    session.onReady.add(() => {
      this.joining = false
      this.leaving = false // m3: a leave SyncKit ignored must not speak at a later, unrelated leave
      print(`${LOG_TAG} Session ready: ${wearers(session)} here, host: ${session.isHost()}`)
      this.leaveIfCancelled()
    })
    session.onSessionResumed.add(() => {
      this.joining = false // a rejoin in the same Lens run resumes instead of firing onReady
      print(`${LOG_TAG} Session resumed: ${wearers(session)} here`)
      this.leaveIfCancelled()
    })
    session.onSessionLeft.add((reason: string) => {
      this.joining = false
      this.leaveFor = 0
      print(`${LOG_TAG} Left the session (${reason})`)
      if (this.leaving) {
        this.leaving = false
        this.say(WORDS_BACK)
      }
    })
    // Presence is quiet (D9): one line on the cover's label, nothing else.
    // P2: never for Lens Studio's monitor or for this wearer.
    const someoneElse = (user: ConnectedLensModule.UserInfo) =>
      !!user && user.displayName !== STUDIO_MONITOR && user.connectionId !== session.getLocalConnectionId()
    session.onUserJoinedSession.add((_s, user) => {
      if (someoneElse(user)) this.say(`${userName(user)} is here`)
    })
    session.onUserLeftSession.add((_s, user) => {
      if (someoneElse(user)) this.say(`${userName(user)} left`)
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
    // A poke counts as a press too: up close the pill's fingertip press arrives as a poke (also the
    // tool's Pinch in Preview), so a pinch-only pill would not answer. The two-step Leave's timing
    // (0.6 to 3 s) is what keeps one gesture from leaving. Each press logs which trigger it was.
    button.onTriggerUp.add((e: InteractorEvent) => this.onPinch(isPinch(e) ? "pinch" : "poke"))
    this.button = button
    this.show(WORDS_IDLE)
  }

  private onPinch(kind: string): void {
    if (coverBusy()) {
      print(`${LOG_TAG} ignored the pill (${kind}): the cover is moving`) // a hand passing through, not a press
      return
    }
    const now = getTime()
    if (now - this.lastPinchAt < PINCH_GAP_S) {
      print(`${LOG_TAG} ignored a pill ${kind} ${(now - this.lastPinchAt).toFixed(2)} s after the last`)
      return
    }
    this.lastPinchAt = now
    const session = SessionController.getInstance()
    if (session.getIsReady()) {
      if (this.leaveFor <= 0) {
        this.leaveFor = LEAVE_CONFIRM_S // "Leave?": the next pinch within 3 s leaves
        this.leaveAskedAt = now
        print(`${LOG_TAG} Leave? (${kind})`)
        return
      }
      if (now - this.leaveAskedAt < LEAVE_MIN_GAP_S) {
        print(`${LOG_TAG} ignored a second Leave pinch ${(now - this.leaveAskedAt).toFixed(2)} s after the first`)
        return
      }
      this.leaveFor = 0
      this.leaving = true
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
    this.leaving = false // m3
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
      const n = wearers(session)
      setTogetherCount(session.isSingleplayer() ? 1 : n) // P8: Inside the Track's "for both"
      if (this.leaveFor > 0) this.show(WORDS_CONFIRM)
      else if (session.isSingleplayer()) this.show(WORDS_LEAVE)
      else if (n === 0 || session.isHost() === null) this.show(WORDS_RECONNECTING) // m4: never "Together · 0"
      else this.show(`Together · ${n}`)
      return
    }
    setTogetherCount(0)
    if (this.joining) {
      this.show(WORDS_JOINING)
    } else {
      this.show(this.failedFor > 0 ? WORDS_FAILED : WORDS_IDLE)
    }
  }

  /** Under the Spotify row, as if its child; shown only while the cover is in Ready (D19). */
  private follow(): void {
    if (!this.pill || !this.rowT) return
    // Not while the controls are hidden either (the cover rides a phone): it would hang under it (M7).
    // Not while TogetherWorld holds it back: a shared world is about to open here (D19).
    const ready = (!this.track || this.track.stageName === "Ready") && this.host.enabled && !pillHeld()
    if (this.pill.enabled !== ready) this.pill.enabled = ready
    if (!ready) return
    const t = this.pill.getTransform()
    t.setWorldPosition(this.rowT.getWorldTransform().multiplyPoint(new vec3(0, -PILL_BELOW_ROW, 0)))
    t.setWorldRotation(this.rowT.getWorldRotation())
    t.setWorldScale(this.rowT.getWorldScale())
  }

  /** One line on the cover's label (Inside the Track's own label line), and in the log. */
  private say(words: string): void {
    print(`${LOG_TAG} ${words}`)
    if (this.track) this.track.tell(words, SAY_S)
  }

  private show(words: string): void {
    if (words !== this.shownWords && this.content) {
      this.shownWords = words
      this.content.text = words
    }
  }
}

/** The press is (or was, at its end) a pinch rather than a poke. */
function isPinch(e: InteractorEvent): boolean {
  const i = e ? e.interactor : null
  return !!i && ((i.currentTrigger | i.previousTrigger) & InteractorTriggerType.Pinch) !== 0
}

/** Wearers in the session, this one included: Lens Studio's monitor is no wearer. */
function wearers(session: SessionController): number {
  let n = 0
  for (const user of session.getUsers()) {
    if (user && user.displayName !== STUDIO_MONITOR) n++
  }
  return n
}

/** A failed join's reason, on one short line. */
function short(text: string): string {
  const t = (text || "").replace(/\s+/g, " ").trim()
  return t.length <= REASON_MAX ? t : t.slice(0, REASON_MAX - 1).trim() + "…"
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
