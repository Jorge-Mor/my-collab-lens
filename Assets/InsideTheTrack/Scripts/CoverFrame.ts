/**
 * The cover's glass frame, lit the way Specs buttons are.
 *
 * UIKit draws every button as a BeveledPrism: a slab of dark glass whose bevel lights
 * up in a violet, blue and mint band while a hand is on it, with a streak of light
 * under the fingertip, laid along the knuckles. Here one sits behind the cover, a
 * little larger, so the cover looks held in a Specs button. UIKit's own driver
 * (BeveledPrismVisual) belongs to its Button; this is the part of it the cover needs:
 * the colours for resting, hovered and pinched, the streak, and a slow light running
 * round the rim while the cover waits to be pinched.
 *
 * A hand counts as on the cover when Interaction Kit says it hovers it, or when a
 * hand's index tip comes near it: a pinch in the air in front of the phone takes the
 * cover too, and that hand is never "hovering" for Interaction Kit. The hand holding
 * the phone does not count.
 */
import {IK} from "InteractionKit.lspkg/IK"
import {Interactor} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"
import {BeveledPrism} from "UIKit.lspkg/Scripts/Visuals/BeveledPrism/BeveledPrism"
import {
  PRISM_ACTIVE_COLORS,
  PRISM_HOVER_COLORS,
  PRISM_IDLE_COLORS,
  PrismStateColors,
} from "UIKit.lspkg/Scripts/Themes/System-3.0/Gradients/PrismPalette"
import {handFor} from "./PinchPoint"

// The glass, in the cover's own centimetres (the card is CARD_SIZE across at full size).
const MARGIN = 0.9 // glass showing round the cover
const BEVEL = 0.35 // the lit, rounded edge
const DEPTH = 0.5
const CORNER = 1.2
const GAP = 0.05 // between the glass's face and the cover's back

const HOVER_RATE = 12 // 1/s: the colours easing between resting, hovered and pinched
const NEAR_CM = 9 // a free index tip this near the glass's edge lights it
const RAY_TC = 0.09 // s: the streak's lag behind the finger, as in UIKit
const RAY_OFF = 100 // face units: a streak this far off the face is not drawn
const RAY_AXIS = new vec2(0.93969, -0.34202) // UIKit's resting slant, -20 degrees

// The light running round the rim while the cover waits. 0 turns it off.
const BECKON = 0.55
const BECKON_DEG_PER_S = 90
const BECKON_RATE = 4 // 1/s

// The glass shows with the cover: as the cover dims to a ghost (its pieces out, the room
// open; InsideTheTrack's GHOST_GLOW is 0.2) the glass is gone by GONE_AT, and below
// HIDE_BELOW it is not drawn at all. A hand coming to the ghost brings it back, so the way
// out shows as it is reached for.
const GONE_AT = 0.3 // the cover's light
const HIDE_BELOW = 0.03

/** What the cover is doing this frame. */
export interface FrameState {
  /** It can be pinched now. */
  pinchable: boolean
  /** It is pinched: its pieces are in the hand. */
  pressed: boolean
  /** The Interaction Kit interactor hovering it, if any. */
  hoverer: Interactor | null
  /** 0 to 1: how lit the cover itself is. The glass dims with it. */
  light: number
}

export class CoverFrame {
  private readonly prism: BeveledPrism
  private readonly obj: SceneObject
  private readonly t: Transform
  private drawn = true
  private readonly size: vec2
  private hover = 0
  private press = 0
  private shownHover = -1
  private shownPress = -1
  private shownLight = -1
  private beckon = 0
  private shownBeckon = -1
  private spin = 0
  private rayOn = false
  private readonly rayCenter = new vec2(RAY_OFF, RAY_OFF)
  private readonly rayAxis = new vec2(RAY_AXIS.x, RAY_AXIS.y)

  /** Behind `card`, whose face is `coverSize` across and faces +Z. */
  constructor(card: SceneObject, coverSize: number) {
    const obj = global.scene.createSceneObject("CoverFrame")
    this.obj = obj
    obj.setParent(card)
    obj.layer = card.layer
    this.t = obj.getTransform()
    this.t.setLocalPosition(new vec3(0, 0, -(DEPTH / 2 + BEVEL + GAP)))
    // The bevel rounds out beyond the size, so the size is the glass less its bevel.
    const inner = coverSize + 2 * MARGIN - 2 * BEVEL
    this.size = new vec2(inner, inner)
    this.prism = obj.createComponent(BeveledPrism.getTypeName()) as BeveledPrism
    this.prism.size = this.size
    this.prism.depth = DEPTH
    this.prism.cornerRadius = CORNER
    this.prism.bevelRadius = BEVEL
  }

  update(dt: number, s: FrameState): void {
    if (!this.prism.initialized) {
      return
    }
    const finger = s.pinchable && !s.pressed ? this.fingerOn(s.hoverer) : null
    const ease = 1 - Math.exp(-HOVER_RATE * dt)
    this.hover += ((finger !== null ? 1 : 0) - this.hover) * ease
    this.press += ((s.pressed ? 1 : 0) - this.press) * ease
    if (Math.abs(this.hover - this.shownHover) > 0.002 || Math.abs(this.press - this.shownPress) > 0.002) {
      this.shownHover = this.hover
      this.shownPress = this.press
      this.paint(mix(mix(PRISM_IDLE_COLORS, PRISM_HOVER_COLORS, this.hover), PRISM_ACTIVE_COLORS, this.press))
    }
    const lit = Math.max(0, Math.min(1, (s.light - GONE_AT) / (1 - GONE_AT)))
    const shown = Math.max(lit, this.hover)
    const drawn = shown > HIDE_BELOW
    if (drawn !== this.drawn) {
      this.drawn = drawn
      this.obj.enabled = drawn
    }
    if (Math.abs(shown - this.shownLight) > 0.002) {
      this.shownLight = shown
      this.prism.opacity = shown
    }
    this.updateRay(dt, finger)
    this.updateBeckon(dt, s.pinchable && !s.pressed && finger === null)
  }

  /** Where a finger is on the glass, with its hand; null if none is. */
  private fingerOn(hoverer: Interactor | null): {at: vec3; hand: TrackedHand | null} | null {
    if (hoverer) {
      const at = hoverer.targetHitPosition
      if (at) {
        return {at, hand: handFor(hoverer)}
      }
    }
    const middle = this.t.getWorldPosition()
    const reach = NEAR_CM + (this.size.x / 2 + BEVEL) * this.t.getWorldScale().x
    for (const side of ["left", "right"]) {
      const hand = IK.HandInputData.getHand(side as "left" | "right")
      if (!hand || !hand.isTracked() || hand.isPhoneInHand) {
        continue
      }
      const tip = hand.indexTip.position
      if (tip.distance(middle) < reach) {
        return {at: tip, hand}
      }
    }
    return null
  }

  /** The streak follows the finger across the glass, slanted along the knuckles (UIKit's updateRay). */
  private updateRay(dt: number, finger: {at: vec3; hand: TrackedHand | null} | null): void {
    if (finger === null) {
      if (this.rayOn) {
        this.rayOn = false
        this.rayCenter.x = RAY_OFF
        this.rayCenter.y = RAY_OFF
        this.prism.setRayCenter(this.rayCenter)
      }
      return
    }
    const toLocal = this.t.getInvertedWorldTransform()
    const local = toLocal.multiplyPoint(finger.at)
    const x = clampHalf(local.x / this.size.x)
    const y = clampHalf(local.y / this.size.y)
    let ax = this.rayAxis.x
    let ay = this.rayAxis.y
    const hand = finger.hand
    if (hand && hand.isTracked()) {
      const across = toLocal.multiplyDirection(hand.indexKnuckle.position.sub(hand.pinkyKnuckle.position))
      const planar = Math.sqrt(across.x * across.x + across.y * across.y)
      if (planar > 1e-3) {
        ax = across.x / planar
        ay = across.y / planar
      }
    }
    // The streak looks the same either way along its axis: take the nearer way round.
    if (ax * this.rayAxis.x + ay * this.rayAxis.y < 0) {
      ax = -ax
      ay = -ay
    }
    if (this.rayOn) {
      const k = 1 - Math.exp(-dt / RAY_TC)
      this.rayCenter.x += (x - this.rayCenter.x) * k
      this.rayCenter.y += (y - this.rayCenter.y) * k
      ax = this.rayAxis.x + (ax - this.rayAxis.x) * k
      ay = this.rayAxis.y + (ay - this.rayAxis.y) * k
    } else {
      // Arriving: the streak appears under the finger rather than sliding in.
      this.rayOn = true
      this.rayCenter.x = x
      this.rayCenter.y = y
    }
    const length = Math.sqrt(ax * ax + ay * ay)
    if (length > 1e-3) {
      this.rayAxis.x = ax / length
      this.rayAxis.y = ay / length
    }
    this.prism.setRayCenter(this.rayCenter)
    this.prism.setRayAxis(this.rayAxis)
  }

  private updateBeckon(dt: number, waiting: boolean): void {
    this.beckon += ((waiting ? BECKON : 0) - this.beckon) * (1 - Math.exp(-BECKON_RATE * dt))
    if (this.beckon > 0.002) {
      this.spin = (this.spin + BECKON_DEG_PER_S * dt) % 360
      this.prism.setEdgeHighlightAngle(this.spin)
    }
    if (Math.abs(this.beckon - this.shownBeckon) > 0.002) {
      this.shownBeckon = this.beckon
      this.prism.setEdgeHighlightStrength(this.beckon > 0.002 ? this.beckon : 0)
    }
  }

  private paint(c: PrismStateColors): void {
    const pass = this.prism.renderMeshVisual.mainPass
    pass.master0 = c.master0
    pass.master1 = c.master1
    pass.master2 = c.master2
    pass.accent0 = c.accent0
    pass.accent1 = c.accent1
    pass.accent2 = c.accent2
    pass.accent3 = c.accent3
  }
}

/** The colours between two of UIKit's prism states (TogetherHead's dot lights with them too, P6b). */
export function mix(a: PrismStateColors, b: PrismStateColors, t: number): PrismStateColors {
  if (t <= 0) {
    return a
  }
  if (t >= 1) {
    return b
  }
  return {
    master0: vec4.lerp(a.master0, b.master0, t),
    master1: vec4.lerp(a.master1, b.master1, t),
    master2: vec4.lerp(a.master2, b.master2, t),
    accent0: vec4.lerp(a.accent0, b.accent0, t),
    accent1: vec4.lerp(a.accent1, b.accent1, t),
    accent2: vec4.lerp(a.accent2, b.accent2, t),
    accent3: vec4.lerp(a.accent3, b.accent3, t),
  }
}

function clampHalf(v: number): number {
  return v < -0.5 ? -0.5 : v > 0.5 ? 0.5 : v
}
