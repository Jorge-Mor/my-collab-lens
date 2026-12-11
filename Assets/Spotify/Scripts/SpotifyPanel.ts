// World-space Spotify controls: Log in, Previous, Play, Pause, Next, and a status line.
//
// At rest they are a row of small glass dots, like "•  •  •  •  •". As a fingertip comes near
// (or a hand's ray rests on one) the dots swell into round Specs buttons with icons, the one
// under the finger a little more; the status line shows while the hand is near, and for a
// few seconds after it changes. Lives on a scene-authored host object.
//
// Each button keeps its place as it swells: only its size changes, never its centre, so a
// finger aimed at a dot lands on that button (a row that spread out under the finger sent
// Pause presses to Play). Log in is not there while the laptop bridge plays, nor on a
// Together guest (the host's Spotify plays for them).

import {IK} from "InteractionKit.lspkg/IK";
import { Button } from "UIKit.lspkg/Scripts/Components/Button/Button";
import { ElementContent } from "UIKit.lspkg/Scripts/Components/Content/ElementContent";
import { addContentToElement } from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory";
import { createChildSceneObjectWithParentLayer } from "UIKit.lspkg/Scripts/Utility/SceneUtilities";
import { SpotifyController } from "./SpotifyController";
import { SpotifyLogin } from "./SpotifyLogin";
import { isTogetherGuest } from "../../Together/Scripts/TogetherRole";
import { coverBusy } from "../../InsideTheTrack/Scripts/CoverBusy";

// Sizes in cm.
const ORB = 4.4; // a button, grown (the host is scaled 0.55 in the scene: 2.4 cm)
const DOT = 0.28; // a dot at rest, as a part of ORB (0.7 cm, as placed)
const GAP = 1.2; // between grown buttons
// B5: one press per row per this long. A hand pulling back from a press can poke the next dot
// 0.1-0.2 s later (Pause also skipped to the next song); that second press is dropped.
const PRESS_GAP_S = 0.4;
const ICON = 0.5; // the icon, as a part of the button
const STATUS_ABOVE = 1.4; // the status line's middle, above the grown buttons' top

// A fingertip this near the row grows it fully; from this far it starts to grow.
const NEAR = 12;
const FAR = 30;
const MAGNIFY = 0.22; // the button nearest the finger grows this much more
const MAGNIFY_REACH = 6; // within this of the finger
const GROW_RATE = 9; // 1/s, easing
const STATUS_HOLD_S = 6; // a new status line shows this long, hand near or not

type Orb = { name: string; icon: Texture; tap: () => void };

@component
export class SpotifyPanel extends BaseScriptComponent {
  @input
  spotify: SpotifyController;

  @input
  login: SpotifyLogin;

  private statusText: Text | null = null;
  private buttons: { name: string; t: Transform; content: ElementContent }[] = [];
  private lastPressAt = -10; // B5: the row's last press
  private shownButtons: { name: string; t: Transform; content: ElementContent }[] = []; // N6: set in showLogin, not every frame
  private loginShown: boolean | null = null;
  private hovered = 0;
  private grown = 0;
  private shownStatus = "";
  private statusUntil = 0;
  private statusAlpha = -1;
  private iconAlpha = -1;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => this.build());
    this.createEvent("UpdateEvent").bind(() => this.onUpdate());
  }

  private build(): void {
    if (!this.spotify || !this.login) {
      print("[SpotifyPanel] spotify/login input missing");
      return;
    }
    const root = this.sceneObject;

    const statusObj = createChildSceneObjectWithParentLayer("StatusText", root);
    statusObj.getTransform().setLocalPosition(new vec3(0, ORB / 2 + STATUS_ABOVE, 0));
    const text = statusObj.createComponent("Component.Text") as Text;
    text.text = "Spotify";
    text.size = 28;
    text.horizontalAlignment = HorizontalAlignment.Center;
    text.verticalAlignment = VerticalAlignment.Center;
    this.statusText = text;
    this.login.statusText = text;
    this.spotify.onStatus = (message: string) => this.setStatus(message);

    const rowObj = createChildSceneObjectWithParentLayer("ButtonRow", root);
    const orbs: Orb[] = [
      {
        name: "LoginButton",
        icon: requireAsset("../Icons/user.png") as Texture,
        tap: () => {
          this.login.startLogin();
          this.login.openCodeKeyboard();
        },
      },
      { name: "PreviousButton", icon: requireAsset("../Icons/skip-back.png") as Texture, tap: () => this.spotify.previous() },
      { name: "PlayButton", icon: requireAsset("../Icons/play.png") as Texture, tap: () => this.spotify.play() },
      { name: "PauseButton", icon: requireAsset("../Icons/pause.png") as Texture, tap: () => this.spotify.pause() },
      { name: "NextButton", icon: requireAsset("../Icons/skip-forward.png") as Texture, tap: () => this.spotify.next() },
    ];
    for (const orb of orbs) {
      this.buttons.push(this.addOrb(rowObj, orb));
    }
    this.shownButtons = this.buttons.filter((b) => b.t.getSceneObject().enabled);
    this.lay(0, null);
  }

  private addOrb(parent: SceneObject, orb: Orb): { name: string; t: Transform; content: ElementContent } {
    const object = createChildSceneObjectWithParentLayer(orb.name, parent);
    const button = object.createComponent(Button.getTypeName()) as Button;
    button.setVariant({ theme: "System3", shape: "Round", style: "Prism" });
    button.size = new vec3(ORB, ORB, 1);
    button.initialize();
    // Icons from the Specs iconography set (Icons package).
    const content = addContentToElement(object, { leadingIcon: orb.icon });
    content.leadingIconSize = ORB * ICON;
    button.onTriggerUp.add(() => {
      if (coverBusy()) {
        // A hand passing through the row as it pulls back from the cover, not a press.
        print(`[SpotifyPanel] ignored ${orb.name}: the cover is moving`);
        return;
      }
      const now = getTime();
      if (now - this.lastPressAt < PRESS_GAP_S) {
        print(`[SpotifyPanel] ignored ${orb.name}: ${(now - this.lastPressAt).toFixed(2)} s after the last press`);
        return;
      }
      this.lastPressAt = now;
      print(`[SpotifyPanel] pressed ${orb.name}`); // which button a pinch really hit
      orb.tap();
    });
    // A ray resting on a dot grows the row as a fingertip near it does.
    button.interactable.onHoverEnter.add(() => this.hovered++);
    button.interactable.onHoverExit.add(() => (this.hovered = Math.max(0, this.hovered - 1)));
    return { name: orb.name, t: object.getTransform(), content };
  }

  private onUpdate(): void {
    if (this.buttons.length === 0) return;
    const dt = Math.min(getDeltaTime(), 0.05);
    const finger = this.nearestFinger();
    let want = 0;
    if (this.hovered > 0) {
      want = 1;
    } else if (finger) {
      want = 1 - smoothstep(NEAR, FAR, finger.distance(this.sceneObject.getTransform().getWorldPosition()));
    }
    this.grown += (want - this.grown) * (1 - Math.exp(-GROW_RATE * dt));
    this.showLogin(!this.spotify.bridge && !isTogetherGuest());
    this.lay(this.grown, finger);
    this.updateStatus();
  }

  /** Log in only while it can do something here: no bridge, and not a Together guest. */
  private showLogin(shown: boolean): void {
    if (shown === this.loginShown) return;
    this.loginShown = shown;
    for (const b of this.buttons) {
      if (b.name === "LoginButton") b.t.getSceneObject().enabled = shown;
    }
    this.shownButtons = this.buttons.filter((b) => b.t.getSceneObject().enabled);
  }

  /**
   * The dots in a row, each sized for how grown the row is and how near the finger is to it.
   * Every button stays at its grown place, dot or not: a finger aimed at a dot hits that button.
   */
  private lay(grown: number, finger: vec3 | null): void {
    const shown = this.shownButtons;
    const n = shown.length;
    const step = ORB + GAP;
    for (let i = 0; i < n; i++) {
      const b = shown[i];
      b.t.setLocalPosition(new vec3((i - (n - 1) / 2) * step, 0, 0));
      let s = DOT + (1 - DOT) * grown;
      if (finger && grown > 0.01) {
        const near = 1 - Math.min(1, finger.distance(b.t.getWorldPosition()) / MAGNIFY_REACH);
        s *= 1 + MAGNIFY * near * grown;
      }
      b.t.setLocalScale(new vec3(s, s, s));
    }
    // The icons come in as the dots become buttons: at rest the dots are plain.
    const iconAlpha = smoothstep(0.3, 0.85, grown);
    if (Math.abs(iconAlpha - this.iconAlpha) > 0.01) {
      this.iconAlpha = iconAlpha;
      for (const b of this.buttons) b.content.opacity = iconAlpha;
    }
  }

  private updateStatus(): void {
    const text = this.statusText;
    if (!text) return;
    const now = getTime();
    if (text.text !== this.shownStatus) {
      this.shownStatus = text.text;
      this.statusUntil = now + STATUS_HOLD_S;
    }
    const alpha = Math.max(now < this.statusUntil ? 1 : 0, smoothstep(0.4, 0.9, this.grown));
    if (Math.abs(alpha - this.statusAlpha) > 0.01) {
      this.statusAlpha = alpha;
      const c = text.textFill.color;
      text.textFill.color = new vec4(c.r, c.g, c.b, alpha);
      text.getSceneObject().enabled = alpha > 0.01;
    }
  }

  /** The tracked index fingertip nearest the row, of a hand not holding the phone. */
  private nearestFinger(): vec3 | null {
    const here = this.sceneObject.getTransform().getWorldPosition();
    let best: vec3 | null = null;
    let bestD = Infinity;
    for (const side of ["left", "right"]) {
      const hand = IK.HandInputData.getHand(side as "left" | "right");
      if (!hand || !hand.isTracked() || hand.isPhoneInHand) continue;
      const tip = hand.indexTip.position;
      const d = tip.distance(here);
      if (d < bestD) {
        bestD = d;
        best = tip;
      }
    }
    return best;
  }

  private setStatus(message: string): void {
    if (this.statusText) this.statusText.text = message;
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
