# Object detection: what Snap already ships

Ready-made pieces for finding a real object (for us: the phone) with the Specs, pulled
in so we don't write our own. Two are in use: `PhoneFinder.ts` runs the Household
Objects model on a strip of the camera's picture cut with Crop Camera Texture, and
reads its answer the way the Object Detection package does. The rest is not wired in.

## Installed in the project (Asset Library)

| What | Where | What it does |
|---|---|---|
| Household Objects Detection Model | `Assets/household objects detection model.onnx` | On-device model. One class, "household object", which covers a cell phone, but also cups, books, remotes and 30 other things: it says where such a thing is on screen, not which one it is. |
| Object Detection | `Packages/Object Detection.lspkg` | Template that runs a one-class detection model on the camera and puts a box on each hit. |
| Multi-Object Detection | `Packages/Multi-Object Detection.lspkg` | The same for several classes. Its own model only knows four kinds of berries; it is meant for a model you bring. |
| World Query Module | `Packages/WorldQueryHit.lspkg` | Hit test against real surfaces: turns a point on screen into a place in the room. |
| Marker Tracking Helper | `Packages/MarkerTrackingHelper.lspkg` | Helpers for tracking a known picture (what `PhoneCover.ts` does by hand). |
| Crop Camera Texture | `Packages/CropCameraTexture.lspkg` | Cuts a region out of the camera picture, to send only that to a model. |

## Sample code (scripts only, not compiled into the Lens)

These live outside `Assets/` on purpose: they import Interaction Kit under another name
and would not compile here as they are. The whole sample projects are in the linked repos.

| Sample | Folder | What it does |
|---|---|---|
| [SnapML Starter](https://github.com/Snapchat/Spectacles-Sample/tree/main/SnapML%20Starter) | `SnapML Starter/` | Runs a YOLOv7 model on the glasses (`MLSpatializer`, `YOLODetectionProcessor`) and places each hit in the room, from depth (`DepthCache`, `DepthCacheSpatializer`) or by hit test (`WorldQueryModuleSpatializer`). Its model (`Monitor.onnx`, 23 MB, not copied) only knows monitors and TVs. A phone needs a model trained or exported for it. |
| [Depth Cache](https://github.com/specs-devs/samples/tree/main/Depth%20Cache) | `Depth Cache/` | Asks Gemini, through the Remote Service Gateway we already use, where the things named in a prompt are in the camera picture, and turns those pixels into places in the room with the depth kept from that same frame (`DepthCache`). Any object can be named, no model to train; an answer takes a few seconds. |
| [Crop](https://github.com/specs-devs/samples/tree/main/Crop) | `Crop/` | The wearer frames a region with a hand gesture; that crop goes to a vision model. |

## Already on the glasses, no package needed

- Marker tracking of a known picture (`MarkerTrackingComponent`): `PhoneCover.ts` uses it on the album's cover.
- "Phone in hand": the gesture model says when a hand is holding a phone (`GestureModule.getIsPhoneInHandBeginEvent`, or `onPhoneInHandBegin` on an Interaction Kit hand). The Lens uses it only to ignore that hand's pinch.
