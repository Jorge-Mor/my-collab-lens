// World-space Spotify control panel: Log in, Previous, Play, Pause, Next + a status line.
// Built with UIKit buttons in Flex layout. Lives on a scene-authored host object.

import { Button } from "UIKit.lspkg/Scripts/Components/Button/Button";
import { addContentToElement } from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory";
import { FlexLayout } from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexLayout";
import { FlexItem } from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexItem";
import { FlexDirection, FlexJustify, FlexAlign } from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexTypes";
import { createChildSceneObjectWithParentLayer } from "UIKit.lspkg/Scripts/Utility/SceneUtilities";
import { SpotifyController } from "./SpotifyController";
import { SpotifyLogin } from "./SpotifyLogin";

const PANEL_WIDTH = 36;
const PANEL_HEIGHT = 10;
const BUTTON_WIDTH = 6.4;
const BUTTON_HEIGHT = 3.4;

@component
export class SpotifyPanel extends BaseScriptComponent {
  @input
  spotify: SpotifyController;

  @input
  login: SpotifyLogin;

  private statusText: Text | null = null;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => this.build());
  }

  private build(): void {
    if (!this.spotify || !this.login) {
      print("[SpotifyPanel] spotify/login input missing");
      return;
    }
    const root = this.sceneObject;

    const column = root.createComponent(FlexLayout.getTypeName()) as FlexLayout;
    column.direction = FlexDirection.Column;
    column.width = PANEL_WIDTH;
    column.height = PANEL_HEIGHT;
    column.justifyContent = FlexJustify.Center;
    column.alignItems = FlexAlign.Center;
    column.rowGap = 1;

    // Status line
    const statusObj = createChildSceneObjectWithParentLayer("StatusText", root);
    const statusItem = statusObj.createComponent(FlexItem.getTypeName()) as FlexItem;
    statusItem.overrideWidth = PANEL_WIDTH;
    statusItem.overrideHeight = 3;
    statusItem.flexShrink = 0;
    const text = statusObj.createComponent("Component.Text") as Text;
    text.text = "Spotify";
    text.size = 36;
    text.horizontalAlignment = HorizontalAlignment.Center;
    this.statusText = text;
    this.login.statusText = text;
    this.spotify.onStatus = (message: string) => this.setStatus(message);

    // Button row
    const rowObj = createChildSceneObjectWithParentLayer("ButtonRow", root);
    const rowItem = rowObj.createComponent(FlexItem.getTypeName()) as FlexItem;
    rowItem.overrideWidth = PANEL_WIDTH;
    rowItem.overrideHeight = BUTTON_HEIGHT;
    rowItem.flexShrink = 0;
    const row = rowObj.createComponent(FlexLayout.getTypeName()) as FlexLayout;
    row.direction = FlexDirection.Row;
    row.width = PANEL_WIDTH;
    row.height = BUTTON_HEIGHT;
    row.justifyContent = FlexJustify.SpaceBetween;
    row.alignItems = FlexAlign.Center;

    this.addButton(rowObj, "LoginButton", "Log in", () => {
      this.login.startLogin();
      this.login.openCodeKeyboard();
    });
    this.addButton(rowObj, "PreviousButton", "Prev", () => this.spotify.previous());
    this.addButton(rowObj, "PlayButton", "Play", () => this.spotify.play());
    this.addButton(rowObj, "PauseButton", "Pause", () => this.spotify.pause());
    this.addButton(rowObj, "NextButton", "Next", () => this.spotify.next());

    row.refreshChildren();
    column.refreshChildren();
  }

  private addButton(parent: SceneObject, name: string, label: string, onTrigger: () => void): Button {
    const object = createChildSceneObjectWithParentLayer(name, parent);
    const item = object.createComponent(FlexItem.getTypeName()) as FlexItem;
    item.overrideWidth = BUTTON_WIDTH;
    item.overrideHeight = BUTTON_HEIGHT;
    item.flexShrink = 0;
    const button = object.createComponent(Button.getTypeName()) as Button;
    button.setVariant({ theme: "System3", shape: "Rectangle", style: "Primary" });
    button.size = new vec3(BUTTON_WIDTH, BUTTON_HEIGHT, 1);
    button.initialize();
    addContentToElement(object, { text: label });
    button.onTriggerUp.add(onTrigger);
    return button;
  }

  private setStatus(message: string): void {
    if (this.statusText) this.statusText.text = message;
  }
}
