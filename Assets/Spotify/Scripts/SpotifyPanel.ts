// A small Spotify panel: what is playing on the wearer's Spotify, and Back,
// Play/Pause and Next. It talks to the laptop's Spotify bridge through
// SpotifyClient and checks what is playing every few seconds, so changes
// made on the phone show up too. The music plays on the phone or laptop
// signed in to that account, not in the glasses.
//
// Scene: this sits on an empty object; it builds the panel (a UI Kit Frame)
// on a child, because a Frame keeps the facing it first appeared with and
// disables its own object when it closes. The panel opens to the wearer's
// left when the Lens starts; pinch its edge to move it.
import { ElementContent } from "UIKit.lspkg/Scripts/Components/Content/ElementContent";
import {
  BODY,
  CAPTION,
  DIM,
  FlexAlign,
  FlexDirection,
  FlexJustify,
  GOLD,
  LIFT_CONTENT,
  SOFT,
  STRONG,
  WHITE,
  button,
  flex,
  item,
  lineCm,
  obj,
  panelFrame,
  poseAhead,
  txt,
} from "./PanelKit";
import { SpotifyClient, SpotifyFailure } from "./SpotifyClient";

const W = 26;
const PAD = 1;
const GAP = 0.6;
const CAPTION_H = lineCm(CAPTION);
const TITLE_H = lineCm(STRONG);
const LINE_H = lineCm(BODY);
const BUTTON_H = 4.6;
const BUTTON_W = (W - 2) / 3;
const H = CAPTION_H + TITLE_H + LINE_H + BUTTON_H + LINE_H + GAP * 4;

type Command = "play" | "pause" | "next" | "previous";
// Seconds Spotify may take to report a device it has just started playing on.
const SPOTIFY_CATCH_UP = 5;

@component
export class SpotifyPanel extends BaseScriptComponent {
  @input client: SpotifyClient;
  @input camera: SceneObject;
  @input
  @hint("Seconds between checks of what is playing")
  pollSeconds: number = 3;
  @input
  @hint("Where the panel opens: cm ahead of the wearer…")
  distance: number = 90;
  @input
  @hint("…cm below their eyes…")
  drop: number = 10;
  @input
  @hint("…and cm to their left")
  aside: number = 30;

  private title: Text;
  private artist: Text;
  private status: Text;
  private playLabel: ElementContent;
  private playing = false;
  private busy = false;
  private checking = false;
  private sinceCheck = 0;
  // Until this time the panel keeps the play state the last tap set: Spotify
  // takes a few seconds to report a device it has just started playing on.
  private trustTapUntil = 0;

  onAwake() {
    const root = obj(this.getSceneObject(), "SpotifyFrame");
    const frame = panelFrame(root);
    const col = flex(obj(root, "Content", new vec3(0, 0, LIFT_CONTENT)), FlexDirection.Column, W, H, GAP, FlexJustify.Start, FlexAlign.Center, "Column");
    item(col, W, CAPTION_H, (c) => txt(c, "SPOTIFY", CAPTION, W, CAPTION_H, HorizontalAlignment.Left, GOLD), "SpotifyCaption");
    item(col, W, TITLE_H, (c) => (this.title = txt(c, "Connecting…", STRONG, W, TITLE_H, HorizontalAlignment.Left, WHITE)), "SpotifyTitle");
    item(col, W, LINE_H, (c) => (this.artist = txt(c, "", BODY, W, LINE_H, HorizontalAlignment.Left, SOFT)), "SpotifyArtist");
    item(col, W, BUTTON_H, (h) => {
      const row = flex(h, FlexDirection.Row, W, BUTTON_H, 1, FlexJustify.Center, FlexAlign.Center, "Controls");
      item(row, BUTTON_W, BUTTON_H, (c) => button(c, BUTTON_W, BUTTON_H, "Back", "Secondary", () => this.send("previous")), "SpotifyPrevious");
      item(row, BUTTON_W, BUTTON_H, (c) => {
        this.playLabel = button(c, BUTTON_W, BUTTON_H, "Play", "Primary", () => this.send(this.playing ? "pause" : "play")).label;
      }, "SpotifyPlay");
      item(row, BUTTON_W, BUTTON_H, (c) => button(c, BUTTON_W, BUTTON_H, "Next", "Secondary", () => this.send("next")), "SpotifyNext");
    }, "ControlsCell");
    item(col, W, LINE_H, (c) => (this.status = txt(c, "", BODY, W, LINE_H, HorizontalAlignment.Left, DIM)), "SpotifyStatus");
    frame.onInitialized.add(() => {
      frame.innerSize = new vec2(W + PAD * 2, H + PAD * 2);
      frame.syncScaleBaseline();
    });

    this.createEvent("OnStartEvent").bind(() => {
      const ahead = poseAhead(this.camera, this.distance, this.drop);
      const left = ahead.rotation.multiplyVec3(new vec3(-1, 0, 0));
      const t = this.getSceneObject().getTransform();
      t.setWorldPosition(ahead.position.add(left.uniformScale(this.aside)));
      t.setWorldRotation(ahead.rotation);
      this.check();
    });
    this.createEvent("UpdateEvent").bind(() => {
      this.sinceCheck += getDeltaTime();
      if (this.sinceCheck >= this.pollSeconds) this.check();
    });
  }

  private async send(command: Command) {
    if (this.busy) return;
    this.busy = true;
    this.status.text = "…";
    const result = await this.client[command]();
    this.busy = false;
    if (!result.ok) {
      this.status.text = (result as SpotifyFailure).message;
      print(`SpotifyPanel: ${command} refused: ${(result as SpotifyFailure).code}`);
      return;
    }
    print(`SpotifyPanel: ${command}`);
    this.status.text = "";
    if (command === "play" || command === "pause") {
      this.setPlaying(command === "play");
      this.trustTapUntil = getTime() + SPOTIFY_CATCH_UP;
    }
    // Spotify takes a moment to switch tracks or start a device; look again
    // shortly, and once more when it has caught up.
    for (const delay of [1.5, SPOTIFY_CATCH_UP + 0.5]) {
      const again = this.createEvent("DelayedCallbackEvent");
      again.bind(() => this.check());
      again.reset(delay);
    }
  }

  private async check() {
    this.sinceCheck = 0;
    if (this.checking) return;
    this.checking = true;
    const now = await this.client.nowPlaying();
    this.checking = false;
    if (!now.ok) {
      this.title.text = "Spotify";
      this.artist.text = "";
      this.status.text = (now as SpotifyFailure).message;
      this.setPlaying(false);
      return;
    }
    const settling = getTime() < this.trustTapUntil;
    if (!this.busy && this.status.text !== "…" && !settling) this.status.text = now.track ? "" : "Nothing playing. Pinch Play to resume.";
    if (now.track) {
      this.title.text = now.track.name;
      this.artist.text = `${now.track.artists}${now.device ? " · on " + now.device.name : ""}`;
    } else if (!settling) {
      this.title.text = "Spotify";
      this.artist.text = "";
    }
    if (!settling) this.setPlaying(now.playing);
  }

  private setPlaying(playing: boolean) {
    this.playing = playing;
    this.playLabel.text = playing ? "Pause" : "Play";
  }
}
