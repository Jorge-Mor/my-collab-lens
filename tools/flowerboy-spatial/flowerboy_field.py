"""
Flower Boy - individual sunflowers + grass ground, cut from the ORIGINAL cover.

* Detects sunflower heads (dark centre ringed by yellow petals) in the cover's field.
* Keeps only COMPLETE heads (not cut by the cover edge or the figure's legs).
* Each sprite = the whole head + the original leaves/stems below it (keyed to green),
  with a soft organic fringe. Pixels are the cover's own pixels.
* Packs the sprites into one atlas and writes FlowerBoyAtlas.ts (uv rects).
* Builds a grass texture for the horizontal ground from the cover's grass area.

Usage: python3 Tools/flowerboy_field.py <cover.jpg> <textures_dir> <scripts_dir> [pixel_source.jpg]

If pixel_source is given (a higher-resolution copy of the SAME artwork), detection still runs on
<cover.jpg> (so the sprite list, order and proportions stay identical) but sprite pixels are cut
from pixel_source at its native resolution.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

src_path, tex_dir, ts_dir = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
pix_path = Path(sys.argv[4]) if len(sys.argv) > 4 else None
REF = 447.0
U = 4  # sprite raster scale relative to the 447 px grid (replaced by the native scale of pixel_source)

src = Image.open(src_path).convert("RGB")
k = src.width / REF
base = np.asarray(src.resize((447, 447), Image.LANCZOS)).astype(np.float32)
H = W = 447
r, g, b = base[..., 0], base[..., 1], base[..., 2]
lum = 0.299 * r + 0.587 * g + 0.114 * b
dark = (lum < 75) & (r >= g * 0.85)
petal = (r > 165) & (g > 85) & (b < 95) & (r - b > 100)
LEGS = (188, 272)

# ---- detect heads -----------------------------------------------------------
m = dark.copy()
m[:322] = False
m[:, LEGS[0]:LEGS[1]] = False
lab = np.zeros((H, W), int)
heads = []
cur = 0
yy, xx = np.mgrid[0:H, 0:W]
for y in range(H):
    for x in range(W):
        if m[y, x] and lab[y, x] == 0:
            cur += 1
            st = [(y, x)]
            lab[y, x] = cur
            pts = []
            while st:
                cy, cx = st.pop()
                pts.append((cy, cx))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and lab[ny, nx] == 0:
                        lab[ny, nx] = cur
                        st.append((ny, nx))
            a = np.array(pts)
            if len(a) < 6:
                continue
            cy, cx = a.mean(0)
            ry, rx = np.ptp(a[:, 0]) + 1, np.ptp(a[:, 1]) + 1
            if max(rx, ry) > 2.6 * min(rx, ry):
                continue
            rc = np.sqrt(len(a) / np.pi)
            R = rc * 2.3
            d = np.sqrt((yy - cy) ** 2 + (xx - cx) ** 2)
            ring = (d > rc * 1.2) & (d < R)
            if not ring.any() or petal[ring].mean() < 0.4:
                continue
            # complete heads only
            if cx - R < 1 or cx + R > W - 1 or cy + R > H - 1:
                continue
            if cx + R > LEGS[0] and cx - R < LEGS[1]:
                continue
            if R < 9.5:
                continue
            heads.append((cx, cy, R))

heads.sort(key=lambda h: -h[2])
print("complete heads:", len(heads))

# ---- cut sprites -------------------------------------------------------------
# sprite pixels come from the highest-resolution source available, at its native resolution
if pix_path is not None:
    pix = Image.open(pix_path).convert("RGB")
    U = pix.width / REF  # e.g. 1500 / 447 = 3.36 texels per grid px: native, never upsampled
    big = pix.resize((int(round(W * U)), int(round(H * U))), Image.LANCZOS)
else:
    big = src.resize((W * U, H * U), Image.LANCZOS)
bigA = np.asarray(big).astype(np.float32)
sprites = []
for cx, cy, R in heads:
    x0, x1 = cx - R * 1.12, cx + R * 1.12
    y0, y1 = cy - R * 1.12, min(H - 0.5, cy + R * 2.1)
    X0, X1, Y0, Y1 = int(round(x0 * U)), int(round(x1 * U)), int(round(y0 * U)), int(round(y1 * U))
    rgb = bigA[Y0:Y1, X0:X1]
    h, w = rgb.shape[:2]
    py, px = np.mgrid[0:h, 0:w]
    fy = (py + Y0) / U
    fx = (px + X0) / U
    d = np.sqrt((fx - cx) ** 2 + (fy - cy) ** 2) / R
    rr, gg, bb = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    pet = ((rr > 150) & (gg > 75) & (bb < 110) & (rr - bb > 80)).astype(np.float32)
    core = (d < 0.62).astype(np.float32)
    # head: solid core + petals out to the rim, soft rim
    head = np.maximum(core, pet * (d < 1.0)) * (1 - np.clip((d - 0.93) / 0.09, 0, 1))
    # leaves / stems below the head: dark-green foliage only (no neighbouring petals),
    # tapering and fading downward
    below = (fy > cy + R * 0.3).astype(np.float32)
    lum_px = 0.299 * rr + 0.587 * gg + 0.114 * bb
    foliage = (1 - pet) * np.clip((gg - rr * 0.8 + 20) / 35, 0, 1) * np.clip((140 - lum_px) / 60, 0, 1)
    taper = np.clip(1 - np.abs(fx - cx) / (R * (0.45 + 0.35 * np.clip((fy - cy) / R, 0, 1))), 0, 1)
    fade = 1 - np.clip((fy - (cy + R)) / (R * 0.9), 0, 1)
    leaves = below * foliage * taper * fade
    a = np.maximum(head, leaves)
    a = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(U * 0.3))).astype(np.float32) / 255
    sprites.append({"rgb": rgb, "a": a, "R": R, "cx": cx - x0, "cy": cy - y0, "w": x1 - x0, "h": y1 - y0})

for s_ in sprites:
    s_["kind"] = 0

# ---- grass tufts: patches of the cover's own grass with an organic, blade-like top
rng = np.random.default_rng(7)
TUFTS = [(8, 302), (30, 306), (55, 300), (80, 312), (12, 318), (100, 318), (40, 322)]
for i, (tx, ty) in enumerate(TUFTS):
    tw_, th_ = 30.0, 18.0
    X0, Y0 = int(round(tx * U)), int(round(ty * U))
    rgb = bigA[Y0:Y0 + int(th_ * U), X0:X0 + int(tw_ * U)]
    h, w = rgb.shape[:2]
    nx = (np.arange(w) / (w - 1)) * 2 - 1
    ny = (np.arange(h) / (h - 1))  # 0 top .. 1 bottom
    # jagged top profile: many thin blades
    prof = 0.15 + 0.35 * np.abs(np.sin(np.arange(w) / (U * (1.3 + 0.4 * (i % 3))) + i)) + 0.25 * (1 - np.cos(nx * np.pi)) / 2
    prof += rng.normal(0, 0.04, w)
    prof = np.convolve(prof, np.ones(3) / 3, mode="same")
    top = smooth = np.clip((ny[:, None] - prof[None, :]) / 0.08, 0, 1)
    side = np.clip((1 - np.abs(nx)) / 0.35, 0, 1)[None, :]
    bottom = np.clip((1 - ny[:, None]) / 0.12, 0, 1)
    a = top * side * bottom
    sprites.append({"rgb": rgb, "a": a, "R": tw_ / 2, "cx": tw_ / 2, "cy": th_ * 0.5, "w": tw_, "h": th_, "kind": 1})

# ---- pack atlas (shelf) ------------------------------------------------------
AW = 2048
pad = 10  # generous gutters so mipmap levels do not bleed neighbouring sprites
x = y = shelf = 0
for s in sprites:
    h, w = s["a"].shape
    if x + w + pad > AW:
        x = 0
        y += shelf + pad
        shelf = 0
    s["ax"], s["ay"] = x, y
    x += w + pad
    shelf = max(shelf, h)
AH = 1
while AH < y + shelf + pad:
    AH *= 2
atlas = np.zeros((AH, AW, 4), np.uint8)
for s in sprites:
    h, w = s["a"].shape
    atlas[s["ay"]:s["ay"] + h, s["ax"]:s["ax"] + w, :3] = np.clip(s["rgb"], 0, 255).astype(np.uint8)
    atlas[s["ay"]:s["ay"] + h, s["ax"]:s["ax"] + w, 3] = (s["a"] * 255).astype(np.uint8)
Image.fromarray(atlas, "RGBA").save(tex_dir / "flowers_atlas.png", optimize=True)

lines = []
for s in sprites:
    h, w = s["a"].shape
    u0, u1 = s["ax"] / AW, (s["ax"] + w) / AW
    v1, v0 = 1 - s["ay"] / AH, 1 - (s["ay"] + h) / AH  # texture v is bottom-up
    # w/h in head radii; headY = head centre height above the sprite bottom, in radii
    lines.append(
        f"  [{u0:.5f}, {v0:.5f}, {u1:.5f}, {v1:.5f}, {s['w'] / s['R']:.3f}, {s['h'] / s['R']:.3f}, {(s['h'] - s['cy']) / s['R']:.3f}, {s['R']:.1f}, {s['kind']}],"
    )
(ts_dir / "FlowerBoyAtlas.ts").write_text(
    "// Generated by Tools/flowerboy_field.py - do not edit by hand.\n"
    "// Each sprite: [u0, v0, u1, v1, width/R, height/R, headCentreY/R, R in cover px, kind (0 flower, 1 grass tuft)]\n"
    "export const FLOWER_SPRITES: number[][] = [\n" + "\n".join(lines) + "\n]\n"
)
print("atlas", AW, AH, "sprites", len(sprites))

# ---- grass for the horizontal ground ----------------------------------------
gx0, gx1, gy0, gy1 = 2, 62, 300, 330  # clean grass on the left slope (no road / vehicle)
grass = bigA[int(round(gy0 * U)):int(round(gy1 * U)), int(round(gx0 * U)):int(round(gx1 * U))]
tile = grass  # one original patch, stretched over the ground (no repeat pattern)
Image.fromarray(np.clip(tile, 0, 255).astype(np.uint8)).save(tex_dir / "ground.png", optimize=True)
print("ground", tile.shape)
