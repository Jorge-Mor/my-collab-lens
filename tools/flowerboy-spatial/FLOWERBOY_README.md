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

## Depth and parallax (v4, local only; not yet pushed)

- **Background at real distances:** each background element is moved back along the ray from the launch eye position and scaled up by the same factor (`pushBack()`). From the launch position the album composition is unchanged. When the wearer moves, each element shows the parallax of its real distance:
  - near flowers: about 1.3–2.6 m
  - figure: 1.95 m
  - hills: 3.6 m
  - clouds: 3.1–4.5 m
  - sky: 4.8 m
- **Field:** 640 flowers inside an irregular, noise-shaped outline. Centre z −45 cm; it extends from about +17 cm (near the wearer) to −110 cm.
- **Reveal order:** each flower's reveal threshold = 78% distance from the release point + 16% low-frequency clump noise + 8% jitter. The field therefore starts as one flower, becomes an irregular cluster, then spreads outward.
- **Sky:** 1.45× taller. It extends upward with the cover's own top row (the texture has no top fade any more) and uses an organic ellipse outline (`edgeParams.w = 2.2`).
- **Shader:** the outline and dissolve use the mesh-normalised `uv1`, so extending a layer's texture range doesn't distort them. `edgeParams.w` ≥ 1.5 sets the outline exponent.
- **Checkpoint:** the previous version is in `Tools/checkpoints/phase1_v3_3dfield/` (also the version on GitHub branch `feature/flowerboy-spatial-reveal`).

## Reference-matching pass (v5, local only; not yet pushed)

- **Source:** all layers and flower sprites are regenerated from the 640 px original (`tools/flowerboy-spatial/source/flower_boy_cover_640.jpg`). It aligns pixel-for-pixel with the 447 px tracing grid.
- **Depth:** the reference shows the hills rising directly behind the field and the sky right above them; the whole artwork moves almost as one unit. The v4 depths (3.6 / 4.8 m) are therefore reverted.
  - Hills at about −80 cm, sky at about −112 cm, clouds at −96 to −108 cm.
  - Field: about 200 × 65 cm. Figure at −34 cm.
- **Mountains:** complete silhouettes. The ridge descends to the ground at both ends, and the bottom is a grass skirt built from grass below the ridge, so no flower fragments remain. The shader no longer cuts the hills.
  - Hidden hill areas are filled by mirroring the neighbouring painted texture.
  - Hidden sky areas get the row's median colour, which matches the painted vertical gradient.
- **Sky:** back to the artwork's proportions (no upward extension). It reaches down behind the hill ends, so its bottom edge is never exposed. The outline is a round-noise ellipse with a long falloff.
- **Field:** 330 heads from 21 complete sprites, plus 230 grass tufts cut from the cover's grass.
  - The heads have varied size (smaller further back), turn, nod and lean, and clustered spacing with gaps.
  - Growth is smooth (ease-out, no overshoot), with a per-plant duration between 0.09 and 0.21 of field progress.
- **Shader:** at full field progress every plant is complete. This fixes the pale "ghost" rim plants whose thresholds were close to 1.
- **Checkpoint:** the previous version is in `Tools/checkpoints/phase1_v4_deep_backdrop/`.

## Sunflower sharpness pass (v6, local only; not yet pushed)

- **Causes of the pixelation on Specs:**
  1. **Too few real pixels:** most head sprites held only 27–60 real source pixels across a 6 cm head (5–10 px/cm). The figure has 15.8 px/cm. The atlas upscaled them 4×, which adds blur, not detail.
  2. **No mipmaps:** the atlas had no mipmaps and Medium compression, so flowers drawn small on screen aliased and shimmered.
- **Fix: sunflower atlas only; no other texture changes.**
  - **Source pixels:** cut at native resolution from the official 1500 px artwork (`tools/flowerboy-spatial/source/flower_boy_cover_1500.jpg`), which aligns exactly with the earlier sources. Detection still runs on the 640 px image, so the sprite list, order and proportions are identical. Every flower keeps its placement, size, orientation and timing.
  - **Alpha edges:** tighter (rim fade 0.93–1.02 R, blur 0.3 texel) for crisp petal silhouettes, with no added outlines.
  - **Import settings:** compression Low (highest quality) with mipmaps, and 10 px gutters between sprites.
  - **Sampling:** trilinear, set at runtime on the two flower meshes only.
- **Size:** the atlas is now 2048 × 512 (smaller than the previous 2048 × 1024).
- **Pipeline command:** `python3 tools/flowerboy-spatial/flowerboy_field.py tools/flowerboy-spatial/source/flower_boy_cover_640.jpg Assets/FlowerBoySpatialReveal/Textures Assets/FlowerBoySpatialReveal/Scripts tools/flowerboy-spatial/source/flower_boy_cover_1500.jpg`. Install only `flowers_atlas.png` and `FlowerBoyAtlas.ts`, not `ground.png`.
- **Checkpoint:** the approved v5 baseline is in `Tools/checkpoints/phase1_v5_approved/`.
