/**
 * Together: the way into a shared session, and back out.
 *
 * The Lens starts alone, exactly as it always has: SyncKit's start mode is Off, so no
 * start menu stands in front of the cover. A small glass "Together" pill waits under the
 * Spotify controls (it rides with them under the cover, and hides with them while the
 * cover is on a phone). Pinch it and SyncKit joins a session; once the session is ready
 * the pill counts who is there, and pinching it again leaves.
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
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"

const LOG_TAG = "[Together]"

// In the Spotify row's own cm (the row is scaled 0.55 under the cover).
const PILL_WIDTH = 13
const PILL_HEIGHT = 4.4
const PILL_BELOW_ROW = 5.6 // the pill's middle, below the row's middle
const TEXT_SIZE = 34

const WORDS_IDLE = "Together"
const WORDS_JOINING = "Joining\u2026"
const WORDS_FAILED = "Couldn't join"
const FAILED_S = 3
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
  private failedFor = 0 // seconds left to show that the last join failed
  private shownWords = ""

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
    })
    session.onSessionLeft.add((reason: string) => {
      this.joining = false
      print(`${LOG_TAG} Left the session (${reason})`)
    })
    // Presence is quiet (D9): one line on the cover's label, nothing else.
    session.onUserJoinedSession.add((_s, user) => this.presence(`${nameOf(user)} is here`))
    session.onUserLeftSession.add((_s, user) => this.presence(`${nameOf(user)} left`))

    if (!this.host) {
      const panel = findSpotifyPanel()
      this.host = panel ? panel.getSceneObject() : this.sceneObject
    }
    const pill = createChildSceneObjectWithParentLayer("TogetherPill", this.host)
    pill.getTransform().setLocalPosition(new vec3(0, -PILL_BELOW_ROW, 0))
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
    const session = SessionController.getInstance()
    if (session.getIsReady()) {
      print(`${LOG_TAG} Leaving the session`)
      session.leaveSession()
      return
    }
    if (this.joining) {
      return
    }
    this.joining = true
    print(`${LOG_TAG} Joining a session`)
    session.startMultiplayer()
  }

  /** The words follow the session every frame: a late or missed event never leaves them stale. */
  private onUpdate(): void {
    if (!this.button) {
      return
    }
    this.failedFor = Math.max(0, this.failedFor - getDeltaTime())
    const session = SessionController.getInstance()
    if (session.getIsReady()) {
      const n = session.getUsers().length
      this.show(session.isSingleplayer() ? "Solo \u00b7 leave" : `Together \u00b7 ${n}`)
    } else if (this.joining) {
      this.show(WORDS_JOINING)
    } else {
      this.show(this.failedFor > 0 ? WORDS_FAILED : WORDS_IDLE)
    }
  }

  private presence(words: string): void {
    print(`${LOG_TAG} ${words}`)
    const track = findInScene<InsideTheTrackInteraction>(InsideTheTrackInteraction.getTypeName())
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
