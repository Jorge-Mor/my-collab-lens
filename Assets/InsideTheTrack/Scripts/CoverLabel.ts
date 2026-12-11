/**
 * The label above the cover: a Specs glass pill with the song on it and, under that, what
 * to do. It is a child of the cover's deck, so while the cover rides on a phone the label
 * is pinned to that phone, as the label of an app on a phone would be.
 *
 * The glass is UIKit's BeveledPrism, as on every Specs button, at its resting colours. It
 * is sized to the words each time they change, and is not drawn while there are none.
 */
import {BeveledPrism} from "UIKit.lspkg/Scripts/Visuals/BeveledPrism/BeveledPrism"
import {PRISM_IDLE_COLORS} from "UIKit.lspkg/Scripts/Themes/System-3.0/Gradients/PrismPalette"

// In cm, in the deck's own space.
const PAD_X = 1.3 // glass beside the words
const PAD_Y = 0.75 // glass above and below them
const LINE_GAP = 0.3 // between the song and what to do
const DEPTH = 0.3
const BEVEL = 0.22
const BEHIND = 0.35 // the glass's face, this far behind the words
const MIN_WIDTH = 6

const TITLE_SIZE = 22
const TITLE_COLOR = new vec4(1, 1, 1, 0.62)
const HINT_COLOR = new vec4(1, 1, 1, 1)
const TITLE_MAX = 40 // characters; a longer song is cut short
// Compact, inside the room: the words alone, a little smaller, so the world is not covered.
const COMPACT_SCALE = 0.8

export class CoverLabel {
  /** Its bottom edge, at the middle; place this. */
  readonly root: SceneObject
  private readonly rootT: Transform
  private readonly glassT: Transform
  private readonly prism: BeveledPrism
  private readonly title: Text
  private readonly hint: Text
  private titleWords = ""
  private shownTitle: string | null = null
  private shownHint: string | null = null
  private settle = 0
  private painted = false
  private tall = 0
  private small = false

  /** `hint` is the cover's hint, which the caller keeps writing; it moves into the label. */
  constructor(deck: SceneObject, hint: Text) {
    this.root = global.scene.createSceneObject("CoverLabel")
    this.root.setParent(deck)
    this.root.layer = deck.layer
    this.rootT = this.root.getTransform()

    const glass = global.scene.createSceneObject("LabelGlass")
    glass.setParent(this.root)
    glass.layer = deck.layer
    this.glassT = glass.getTransform()
    this.prism = glass.createComponent(BeveledPrism.getTypeName()) as BeveledPrism
    this.prism.depth = DEPTH
    this.prism.bevelRadius = BEVEL
    this.prism.size = new vec2(MIN_WIDTH, 1)
    this.prism.cornerRadius = 0.5

    const titleObj = global.scene.createSceneObject("LabelSong")
    titleObj.setParent(this.root)
    titleObj.layer = deck.layer
    this.title = titleObj.createComponent("Component.Text")
    this.title.size = TITLE_SIZE
    this.title.horizontalAlignment = HorizontalAlignment.Center
    this.title.verticalAlignment = VerticalAlignment.Center
    this.title.textFill.color = TITLE_COLOR

    this.hint = hint
    hint.getSceneObject().setParent(this.root)
    hint.textFill.color = HINT_COLOR
    // The words are drawn after the glass, so the glass never dims them, and over whatever
    // stands nearer: inside the room the picture of the world is nearer than the cover.
    this.title.renderOrder = 1
    hint.renderOrder = 1
    this.title.depthTest = false
    hint.depthTest = false
  }

  /** The song, shown as one line: "Title · Artist", without any "(feat. …)", cut short if long. */
  setSong(title: string, artist: string): void {
    const bare = (title || "").replace(/\s*[(\[](feat|ft|with)\.?\s[^)\]]*[)\]]/gi, "").trim()
    const words = artist ? `${bare}  ·  ${artist}` : bare
    this.titleWords = words.length > TITLE_MAX ? words.substring(0, TITLE_MAX - 1).trimEnd() + "…" : words
  }

  /** Compact: the hint alone, a little smaller. For inside the room. */
  set compact(value: boolean) {
    if (value !== this.small) {
      this.small = value
      const s = value ? COMPACT_SCALE : 1
      this.rootT.setLocalScale(new vec3(s, s, s))
    }
  }

  /** How tall the label stands, in cm, as placed; 0 while it is not drawn. */
  get height(): number {
    return this.tall * (this.small ? COMPACT_SCALE : 1)
  }

  update(): void {
    if (!this.painted && this.prism.initialized) {
      this.painted = true
      const pass = this.prism.renderMeshVisual.mainPass
      const c = PRISM_IDLE_COLORS
      pass.master0 = c.master0
      pass.master1 = c.master1
      pass.master2 = c.master2
      pass.accent0 = c.accent0
      pass.accent1 = c.accent1
      pass.accent2 = c.accent2
      pass.accent3 = c.accent3
      this.prism.renderMeshVisual.renderOrder = 0
      this.settle = 0 // lay out again now that the glass can take a size
    }
    const hintWords = this.hint.text
    const titleWords = this.small ? "" : this.titleWords
    if (hintWords !== this.shownHint || titleWords !== this.shownTitle) {
      this.shownHint = hintWords
      this.shownTitle = titleWords
      this.title.text = hintWords ? titleWords : ""
      // Text is measured once it has been laid out: measure for a few frames after a change.
      this.settle = 0
    }
    if (this.settle < 3) {
      this.settle++
      this.layout()
    }
    // The glass is drawn whenever there are words. (Inside the room, the words went undrawn
    // whenever the glass was not: switched off, or shrunk away.)
    const glassOn = this.tall > 0
    const glassObj = this.glassT.getSceneObject()
    if (glassObj.enabled !== glassOn) {
      glassObj.enabled = glassOn
    }
  }

  private layout(): void {
    const hasHint = this.hint.text.length > 0
    if (!hasHint) {
      this.tall = 0
      return
    }
    const hasTitle = this.title.text.length > 0
    const hb = this.hint.getBoundingBox()
    const tb = this.title.getBoundingBox()
    const hintW = hb.right - hb.left
    const hintH = hb.top - hb.bottom
    const titleW = hasTitle ? tb.right - tb.left : 0
    const titleH = hasTitle ? tb.top - tb.bottom : 0
    const width = Math.max(MIN_WIDTH, Math.max(hintW, titleW) + 2 * PAD_X)
    const height = 2 * PAD_Y + hintH + (hasTitle ? LINE_GAP + titleH : 0)
    this.tall = height

    // Each line's box centred where it belongs, whatever its own origin.
    const hintMid = PAD_Y + hintH / 2
    this.hint.getTransform().setLocalPosition(new vec3(-(hb.left + hb.right) / 2, hintMid - (hb.top + hb.bottom) / 2, 0))
    if (hasTitle) {
      const titleMid = PAD_Y + hintH + LINE_GAP + titleH / 2
      this.title.getTransform().setLocalPosition(new vec3(-(tb.left + tb.right) / 2, titleMid - (tb.top + tb.bottom) / 2, 0))
    }

    // The bevel rounds out beyond the size: the size is the glass less its bevel.
    const inner = new vec2(Math.max(0.1, width - 2 * BEVEL), Math.max(0.1, height - 2 * BEVEL))
    this.glassT.setLocalPosition(new vec3(0, height / 2, -(BEHIND + DEPTH / 2 + BEVEL)))
    if (this.prism.initialized) {
      this.prism.size = inner
      this.prism.cornerRadius = Math.min(inner.x, inner.y) / 2
    }
  }
}
