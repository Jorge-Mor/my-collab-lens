// UI Kit building blocks for the Lens's panels (here, the Spotify panel),
// taken from the dress Lens (github.com/Jorge-Mor/specs-hack, DressUI.ts).
// Composition follows Snap's CLAD reference for UI Kit 4.0
// (ls-clad, specs-prototype-builder/references/prototype/demo.ts):
//   - layout is Flex, never absolute positions; a child is placed by a
//     FlexItem on its own SceneObject;
//   - a panel is a Frame on a Canvas, its content a child lifted off the
//     plate so the two never share a depth;
//   - text is sized by role, calibrated for the 110 cm focal plane;
//   - everything is built in onAwake, because a Frame adopts the children
//     its host already has when it initializes.
// The display is additive: black is transparent and a filled plate adds
// light behind text, so groups are made with space and weight, not fills.
// Runs in SPECS 27 Preview (Lens Studio 5.25.0, UI Kit 4.0.0).
import { Button } from "UIKit.lspkg/Scripts/Components/Button/Button";
import { addContentToElement } from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory";
import { ElementContent, TextAlignment } from "UIKit.lspkg/Scripts/Components/Content/ElementContent";
import { Frame } from "UIKit.lspkg/Scripts/Components/Frame/Frame";
import { FlexItem } from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexItem";
import { FlexLayout } from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexLayout";
import { FlexAlign, FlexDirection, FlexJustify } from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexTypes";

export { FlexAlign, FlexDirection, FlexJustify };

// The SPECS focal plane, and the distance the type scale is calibrated for.
export const FOCAL_CM = 110;
// A Frame draws about 4 cm of chrome outside its inner size, on every side.
export const FRAME_CHROME = 8;

export const WHITE = new vec4(1, 1, 1, 1);
// Running text: just off full white, so headings still lead.
export const SOFT = new vec4(1, 1, 1, 0.84);
export const DIM = new vec4(1, 1, 1, 0.62);
// Warm accent for the maker's name and "exact match": saturated rather than
// bright, which is what reads as colour on an additive display.
export const GOLD = new vec4(1, 0.78, 0.45, 1);
export const ROSE = new vec4(1, 0.5, 0.45, 1);

// Text.size is the em height; CAPTION is the floor that stays readable on
// the glasses.
export interface Role {
  size: number;
  weight: number;
}
export const TITLE: Role = { size: 62, weight: 400 };
export const STRONG: Role = { size: 48, weight: 700 };
export const BODY: Role = { size: 39, weight: 500 };
export const CAPTION: Role = { size: 38, weight: 500 };
// Height in cm one line of a role needs, or its glyphs clip.
export const lineCm = (role: Role) => (role.size * 3.0) / 48;

const LIFT_LAYOUT = 0.02; // a nested container or item, to break depth ties
export const LIFT_CONTENT = 0.6; // content on a Frame's face
const LIFT_OVERLAY = 0.5; // anything drawn on top of an item

export function obj(parent: SceneObject, name: string, pos?: vec3): SceneObject {
  const so = global.scene.createSceneObject(name);
  so.setParent(parent);
  if (pos) so.getTransform().setLocalPosition(pos);
  return so;
}

// A text box w × h cm. One line by default; `wrap` fills the box with lines.
export function txt(
  host: SceneObject,
  s: string,
  role: Role,
  w: number,
  h: number,
  align: HorizontalAlignment,
  color: vec4,
  opts?: { wrap?: boolean; font?: Font },
): Text {
  const t = host.createComponent("Component.Text") as Text;
  t.text = s;
  t.depthTest = true;
  t.size = role.size;
  t.weight = role.weight;
  if (opts && opts.font) t.font = opts.font;
  t.layoutRect = Rect.create(-w / 2, w / 2, -h / 2, h / 2);
  t.horizontalOverflow = opts && opts.wrap ? HorizontalOverflow.Wrap : HorizontalOverflow.Ellipsis;
  t.verticalOverflow = VerticalOverflow.Truncate;
  t.horizontalAlignment = align;
  t.verticalAlignment = VerticalAlignment.Center;
  t.textFill.mode = TextFillMode.Solid;
  t.textFill.color = color; // an unset fill renders dim grey
  return t;
}

// A flex container that is itself an item of its parent. Its settings are
// applied once it has initialized, so they aren't overwritten by defaults.
export function flex(
  parent: SceneObject,
  dir: FlexDirection,
  w: number,
  h: number,
  gap = 0,
  justify = FlexJustify.Start,
  align = FlexAlign.Center,
  name = "Flex",
): SceneObject {
  const c = obj(parent, name, new vec3(0, 0, LIFT_LAYOUT));
  const f = c.createComponent(FlexLayout.getTypeName()) as FlexLayout;
  const i = c.createComponent(FlexItem.getTypeName()) as FlexItem;
  i.overrideWidth = w;
  i.overrideHeight = h;
  f.onInitialized.add(() => {
    f.width = w;
    f.height = h;
    f.direction = dir;
    if (dir === FlexDirection.Row) f.columnGap = gap;
    else f.rowGap = gap;
    f.justifyContent = justify;
    f.alignItems = align;
  });
  return c;
}

// One laid-out child of a flex container, w × h cm.
export function item(parent: SceneObject, w: number, h: number, build: (o: SceneObject) => void, name = "Item"): SceneObject {
  const child = obj(parent, name, new vec3(0, 0, LIFT_LAYOUT));
  const i = child.createComponent(FlexItem.getTypeName()) as FlexItem;
  i.overrideWidth = w;
  i.overrideHeight = h;
  i.flexGrow = 0;
  i.flexShrink = 0;
  build(child);
  return child;
}

export type ButtonStyle = "Primary" | "Secondary" | "Ghost";

// A UI Kit button on `host` (an item). Its label is a companion
// ElementContent, so it takes the theme's colours for hover, press and
// inactive; set label.text to change it. The variant has to be set before
// the button initializes.
export function button(
  host: SceneObject,
  w: number,
  h: number,
  label: string,
  style: ButtonStyle,
  onTap: () => void,
  opts?: { shape?: "Rectangle" | "Capsule"; icon?: Texture; role?: Role },
): { button: Button; label: ElementContent } {
  const b = host.createComponent(Button.getTypeName()) as Button;
  b.setVariant({ theme: "System3", shape: (opts && opts.shape) || "Capsule", style: style });
  b.size = new vec3(w, h, 1);
  const content = addContentToElement(host, {
    text: label,
    textSize: ((opts && opts.role) || BODY).size,
    textAlignment: TextAlignment.Center,
    leadingIcon: opts && opts.icon ? opts.icon : undefined,
  });
  if (opts && opts.icon) content.leadingIconSize = h * 0.5;
  b.playAudio = true; // UI Kit's own click
  b.onTriggerUp.add(onTap);
  return { button: b, label: content };
}

// An image w × h cm on `host` (an item): the layout reads an Image's local
// scale as its size. Each image clones the material so they don't share a
// texture. It tests depth but doesn't write it, so its transparent parts
// never punch holes in what is drawn after it.
export function image(host: SceneObject, w: number, h: number, material: Material, texture?: Texture): Image {
  const img = host.createComponent("Component.Image") as Image;
  const mat = material.clone();
  mat.mainPass.depthTest = true;
  mat.mainPass.depthWrite = false;
  if (texture) mat.mainPass.baseTex = texture;
  img.clearMaterials();
  img.addMaterial(mat);
  img.stretchMode = StretchMode.Fit;
  host.getTransform().setLocalScale(new vec3(w, h, 1));
  return img;
}

// A movable panel: a Frame on a Canvas that keeps facing the wearer. The
// caller parents its content to `root` straight away and sets the inner
// size in frame.onInitialized.
export function panelFrame(root: SceneObject): Frame {
  root.createComponent("Component.Canvas");
  const frame = root.createComponent(Frame.getTypeName()) as Frame;
  frame.autoShowHide = false; // or the Frame fades itself out when not hovered
  frame.autoScaleContent = false; // or sizing it from script shrinks the content
  frame.allowScaling = false;
  frame.allowTranslation = true; // pinch its edge to move it
  // Facing the wearer at rest needs these private inputs, read at init.
  const bb = frame as unknown as { xAlways: boolean; yAlways: boolean; yBufferDegrees: number };
  bb.yAlways = true;
  bb.xAlways = false;
  bb.yBufferDegrees = 8;
  return frame;
}

// Where a panel opens: `distance` cm ahead of the wearer at eye height less
// `drop`, facing them. The view direction is flattened so a tilted head
// doesn't tilt the panel.
export function poseAhead(camera: SceneObject, distance: number, drop: number, fallback?: vec3): { position: vec3; rotation: quat } {
  const cam = camera.getTransform();
  const look = cam.back; // the camera looks down its local -Z
  let fwd = new vec3(look.x, 0, look.z);
  if (fwd.length < 0.1 && fallback) fwd = new vec3(fallback.x, 0, fallback.z);
  if (fwd.length < 0.1) fwd = new vec3(0, 0, -1);
  fwd = fwd.normalize();
  return {
    position: cam.getWorldPosition().add(fwd.uniformScale(distance)).add(new vec3(0, -drop, 0)),
    rotation: quat.lookAt(fwd.uniformScale(-1), vec3.up()),
  };
}
