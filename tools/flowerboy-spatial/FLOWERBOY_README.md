# Flower Boy spatial artwork: offline pipeline

> Copied from the `yui_final` project. In this repo the assets live in `Assets/FlowerBoySpatialReveal/`, and the component is `FlowerBoySpatialReveal` (called `FlowerBoyWorld` in yui_final). For integration, see `Docs/FlowerBoySpatialReveal.md`. The checkpoints and captures mentioned below exist only in yui_final.

The lens loads the Flower Boy artwork as a spatial scene at launch: no phone, network, audio, gestures or particles.

## How it is built

1. `tools/flowerboy-spatial/flowerboy_preprocess.py` cuts the **original cover** into layers. Every pixel comes from the cover:
   - The hidden areas behind the figure, bees and clouds are filled by row-wise interpolation of neighbouring original pixels. Sky and hills are filled separately, along an interpolated ridge line.
   - The widening uses only original pixels: the sky's row colours, mirrored hills and mirrored flower rows.
   - Outputs: `sky`, `hills`, `cloud_a/b/c`, 7 complete bees, `figure` (includes the bee on his face) and `field_0..5`. Each field texture is one band of sunflower rows, already tiled to the field width.
2. `Assets/FlowerBoySpatialReveal/Scripts/FlowerBoySpatialReveal.ts` arranges the layers as textured quads in depth (cm, root-local):
   - sky at -76, clouds at -72, hills at -66;
   - bees between -64 and -14;
   - 9 sunflower rows standing on the ground between -62 and -4;
   - the figure at -28, standing among the rows.

   The root is placed 150 cm in front of the wearer and 55 cm below eye level, about 0.4 s after launch.
3. (v1 only, not transferred) Material: `FlowerBoyLayer.mat`; replaced by `FlowerBoyReveal.mat` in v2. It is Unlit, Normal blend, with depth write off and two-sided rendering. It is cloned once per layer, and layers are drawn back to front using render order.

## Reveal (v2)

The reveal follows the reference recording; the reference time is t + 7.6 s.

| t (s) | What happens |
|---|---|
| 0–0.6 | Cover-coloured particle cluster |
| 0.6–1.6 | Widens, then bursts into dust |
| 1.72 | Flowers pop in and the field unravels outward from the release point |
| 2.5 | The figure appears |
| 5.3 | Sparkle |
| 5.5–6.1 | The backdrop develops with a grainy dissolve, right to left |

- **Shader:** the per-pixel reveal is the code node in `Assets/FlowerBoySpatialReveal/Materials/FlowerBoyReveal.graphShader`. Its uniforms are `revealParams`, `noiseParams`, `edgeParams`, `tintColor` and `modeParams`. They are set per layer by `FlowerBoySpatialReveal.ts`.
- **After editing the shader's inputs:** rebind the shader to `FlowerBoyReveal.mat` and `FlowerBoyParticle.mat` (`material.passInfos = []; material.addPass(shader)`). Otherwise the material keeps its old uniform list, and runtime writes to new uniforms are silently ignored.
- **Testing:**
  - The reveal starts 1 s after launch and replays every `holdSeconds` while `autoReplay` is on.
  - `debugTime` (−1 = play normally) freezes the reveal at a given time, for frame-by-frame comparison.
  - Comparison captures are in `Tools/captures/`.
- **Checkpoint:** the static-layer version before the reveal is in `Tools/checkpoints/phase1_v1_static_layers/`.

## Regenerate

```bash
python3 tools/flowerboy-spatial/flowerboy_preprocess.py tools/flowerboy-spatial/source/<cover>.jpg /tmp/fb_out
cp /tmp/fb_out/*.png Assets/FlowerBoySpatialReveal/Textures/
```

The coordinates were traced on a 447 px cover and rescale automatically for a higher-resolution source of the same artwork. A square, uncropped, high-resolution original (at least 2000 px) is the single biggest quality upgrade available: the current source is 447 px.

If you change a row's head size, update `ROWS` in the Python script and `rows` in `FlowerBoySpatialReveal.ts` together.

## 3D field (v3)

- **Sunflowers:** `tools/flowerboy-spatial/flowerboy_field.py` detects complete sunflower heads in the cover (a dark centre ringed by petals, not cut by the cover edge or the figure's legs). It cuts each head with its own foliage into `flowers_atlas.png`, writes the uv rects to `Scripts/FlowerBoySpatialAtlas.ts`, and builds `ground.png` from a clean grass patch.
  - Rerun after changing the cover: `python3 tools/flowerboy-spatial/flowerboy_field.py <cover> Assets/FlowerBoySpatialReveal/Textures Assets/FlowerBoySpatialReveal/Scripts`
- **Field layout:** 430 individual flowers on an elliptical horizontal field (centre z −33 cm, 216 × 74 cm), each facing the launch eye position.
  - They sit in two meshes, behind and in front of the figure, sorted far to near.
  - Each flower carries its own reveal threshold (shader mode 2, uv1.x) and grows up out of the ground as the reveal reaches it.
- **Ground:** a real horizontal grass mesh with an organic outline. It materialises with the flowers.
- **Backdrop:** hills and sky are depth-displaced concave meshes. The tops lean back 16 cm for the hills and 12 cm for the sky, and the sides wrap forward around the field. Clouds sit at individual depths between −72 and −88 cm.
- **Outer edges:** the sky's outline is drawn by the shader (organic noise), not by a baked texture gradient.
- **Checkpoint:** the strip-based reveal before this change is in `Tools/checkpoints/phase1_v2_reveal_strips/`.
