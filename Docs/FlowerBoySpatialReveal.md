# Flower Boy spatial reveal: integration guide

This is a self-contained Flower Boy artwork. A cluster of particles in the cover's colours bursts, sunflowers grow up out of the ground one by one, the figure appears, and the hills, sky, clouds and bees develop behind them. It was built and tuned in the separate `yui_final` project and transferred here unchanged, except for:
- the class name: `FlowerBoyWorld` there, `FlowerBoySpatialReveal` here, because this repo already has a `FlowerBoyWorld` component;
- a small control API.

It does not touch or depend on any existing team code (Gemini, Spotify, hand tracking, gestures, particle transitions).

## What is in this branch

| Path | Contents |
|---|---|
| `Assets/FlowerBoySpatialReveal/Scripts/FlowerBoySpatialReveal.ts` | The component. It builds all geometry at runtime (MeshBuilder), drives the reveal and exposes the API. |
| `Assets/FlowerBoySpatialReveal/Scripts/FlowerBoySpatialAtlas.ts` | Generated uv rects for the 21 sunflower and 7 grass-tuft sprites. |
| `Assets/FlowerBoySpatialReveal/Materials/FlowerBoyReveal.graphShader` | Custom code-node shader. It handles the noise dissolve, ghost-to-colour transition, organic outer edges, round particles (mode 1) and per-flower reveal (mode 2). |
| `Assets/FlowerBoySpatialReveal/Materials/FlowerBoyReveal.mat`, `FlowerBoyParticle.mat` | Materials using that shader. Both have Normal blend, depth write off and two-sided rendering. They are cloned per layer at runtime. |
| `Assets/FlowerBoySpatialReveal/Textures/*` | Layers cut from the original cover: sky, hills, figure, clouds, bees, flower atlas, ground grass, and `cover.jpg` (used for the particle colours). |
| `tools/flowerboy-spatial/` | The offline pipeline that produced the textures (Python, PIL + numpy), its README, and the source cover. |

All `.meta` files are included, so asset IDs and texture import or compression settings are the same as in `yui_final`.

## Update: reference-matching and Specs sharpness pass

This update is the version tested on Specs, plus the sunflower sharpness fix. The control API and Inspector inputs are unchanged.

- **Composition:** matched to the reference footage.
  - The field is about 200 × 65 cm, with the figure in it at −34 cm.
  - The hills rise directly behind the field (about −80 cm) and the sky sits right above them (about −112 cm). Clouds and bees are at their own depths.
- **Mountains:** complete silhouettes that slope down to the ground at both ends. No shader cut, no flower fragments.
- **Sky:** the artwork's own proportions and gradient, with an organic, gradual outer falloff.
- **Sunflower field:**
  - 330 individual heads from 21 complete sprites, with varied size, turn, nod and lean.
  - 230 grass tufts cut from the cover's grass.
  - Smooth, staggered growth with no overshoot. Every plant is complete at the end of the reveal.
- **Source resolution:** all layers come from a 640 px copy of the original artwork. The sunflower atlas is cut at native resolution from the official 1500 px artwork. Both copies are in `tools/flowerboy-spatial/source/` and align pixel-for-pixel.
- **Specs rendering:**
  - The flower atlas uses Low compression (highest quality) with mipmaps.
  - The two flower meshes use trilinear sampling, set at runtime.
  - This removes the pixelation and shimmer seen on the device.
  - The atlas is 2048 × 512, half the previous size.

## Add it to a scene

1. Create an empty SceneObject, for example `FlowerBoySpatialReveal`, anywhere in the hierarchy. The script parents its content under itself.
2. Add a Script component and choose `FlowerBoySpatialReveal.ts`.
3. Set **camera** to `Camera Object`.
4. Inspector settings. Defaults reproduce `yui_final` exactly:

| Input | Default | Notes |
|---|---|---|
| `distance` | 150 | cm from the wearer to the front edge of the field (auto-placement) |
| `heightBelowEye` | 55 | cm below eye level (auto-placement) |
| `autoPlay` | true | **Set false** when your flow triggers it (see below) |
| `startDelay` | 1.0 | s after launch, autoPlay only |
| `autoReplay` | true | **Set false** for the real experience (true is for testing) |
| `holdSeconds` | 5 | pause before an auto-replay |
| `debugTime` | -1 | freezes the reveal at a time in seconds, for frame comparisons; leave at -1 |

## Control API

```ts
import { FlowerBoySpatialReveal } from "../../FlowerBoySpatialReveal/Scripts/FlowerBoySpatialReveal"

@component
export class MyFlow extends BaseScriptComponent {
  @input reveal: FlowerBoySpatialReveal   // wire the component in the Inspector

  onRelease(releaseWorldPos: vec3) {
    // the particle cluster forms at releaseWorldPos; the field's ground lies 14 cm below it
    this.reveal.playAt(releaseWorldPos)
  }
}
```

| Method | Effect |
|---|---|
| `play()` | Places the artwork in front of the wearer if it isn't placed yet, then runs the reveal from the particle cluster |
| `playAt(worldPoint, wearerPos?)` | Puts the release point (cluster centre) at `worldPoint`, facing away from `wearerPos` (default: camera), then runs the reveal |
| `replay()` | Restarts the reveal at the current placement |
| `hide()` | Hides everything and stops; `replay()` / `play()` brings it back |
| `reset()` | Returns to the un-revealed state; the next `play()` places it again |
| `isPlaying()`, `isComplete()` | State queries |
| `onRevealComplete` | Optional callback, fired once when the reveal reaches its final state (about 6.6 s) |

**Handing over from the existing particle transformation:**
1. Turn off `autoPlay` and `autoReplay`.
2. When your cover-particle cloud is released, hide your own particles and call `playAt(releasePoint)`.
3. The built-in cluster then takes over at the same spot: it widens, bursts into dust, and the field grows outward from that point.

**Placement height:** the field ground is 14 cm below the release point. If you know the table height, pass `new vec3(x, tableY + 14, z)`.

## Timeline (seconds after `play`)

The matching time in the reference recording is t + 7.6 s.

| t (s) | What happens |
|---|---|
| 0–0.6 | Cover-coloured particle cluster |
| 0.6–1.6 | Widens, then bursts into dust |
| 1.72 | First flower; the field and grass then grow outward from the release point |
| 2.5 | The figure dissolves in, head first |
| 5.3 | Sparkle dust |
| 5.5–6.1 | Hills, sky, clouds and bees develop with a grainy dissolve, right to left |
| 6.6 | Complete |

## Notes and gotchas

- **Shader edits:** if you change the shader's inputs, rebind it to both materials (Editor API: `material.passInfos = []; material.addPass(shader)`). Otherwise runtime writes to new uniforms are silently ignored.
- **Additive display:** on Specs, black is transparent. The dark greens (ground and hills) look faint compared with the Vision Pro reference footage. The original colours are kept on purpose; changing that is an open design decision.
- **Cover resolution:** the source cover is only 447 px, so a higher-resolution original improves every layer. Rerun both scripts in `tools/flowerboy-spatial/`; see their README.
- **Performance:** 21 textured layers plus 2 flower meshes (555 quads). Flower vertices are rewritten each frame only while the field is growing (about 1.7 s), and particle vertices only while particles are visible.
