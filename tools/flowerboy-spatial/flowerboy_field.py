"""
Flower Boy - individual sunflowers + grass ground, cut from the ORIGINAL cover.

* Detects sunflower heads (dark centre ringed by yellow petals) in the cover's field.
* Keeps only COMPLETE heads (not cut by the cover edge or the figure's legs).
* Each sprite = the whole head + the original leaves/stems below it (keyed to green),
  with a soft organic fringe. Pixels are the cover's own pixels.
* Packs the sprites into one atlas and writes FlowerBoyAtlas.ts (uv rects).
* Builds a grass texture for the horizontal ground from the cover's grass area.

Usage: python3 Tools/flowerboy_field.py <cover.jpg> <textures_dir> <scripts_dir>
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

src_path, tex_dir, ts_dir = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
REF = 447.0
U = 4  # upscale used for the sprite pixels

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
big = Image.fromarray(base.astype(np.uint8)).resize((W * U, H * U), Image.LANCZOS)
bigA = np.asarray(big).astype(np.float32)
sprites = []
for cx, cy, R in heads:
    x0, x1 = cx - R * 1.12, cx + R * 1.12
    y0, y1 = cy - R * 1.12, min(H - 0.5, cy + R * 2.1)
    X0, X1, Y0, Y1 = int(x0 * U), int(x1 * U), int(y0 * U), int(y1 * U)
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
    head = np.maximum(core, pet * (d < 1.0)) * (1 - np.clip((d - 0.9) / 0.15, 0, 1))
    # leaves / stems below the head: dark-green foliage only (no neighbouring petals),
    # tapering and fading downward
    below = (fy > cy + R * 0.3).astype(np.float32)
    lum_px = 0.299 * rr + 0.587 * gg + 0.114 * bb
    foliage = (1 - pet) * np.clip((gg - rr * 0.8 + 20) / 35, 0, 1) * np.clip((140 - lum_px) / 60, 0, 1)
    taper = np.clip(1 - np.abs(fx - cx) / (R * (0.45 + 0.35 * np.clip((fy - cy) / R, 0, 1))), 0, 1)
    fade = 1 - np.clip((fy - (cy + R)) / (R * 0.9), 0, 1)
    leaves = below * foliage * taper * fade
    a = np.maximum(head, leaves)
    a = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(U * 0.5))).astype(np.float32) / 255
    sprites.append({"rgb": rgb, "a": a, "R": R, "cx": cx - x0, "cy": cy - y0, "w": x1 - x0, "h": y1 - y0})

# ---- pack atlas (shelf) ------------------------------------------------------
AW = 2048
pad = 4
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
        f"  [{u0:.5f}, {v0:.5f}, {u1:.5f}, {v1:.5f}, {s['w'] / s['R']:.3f}, {s['h'] / s['R']:.3f}, {(s['h'] - s['cy']) / s['R']:.3f}, {s['R']:.1f}],"
    )
(ts_dir / "FlowerBoyAtlas.ts").write_text(
    "// Generated by Tools/flowerboy_field.py - do not edit by hand.\n"
    "// Each sprite: [u0, v0, u1, v1, width/R, height/R, headCentreY/R, R in cover px]\n"
    "export const FLOWER_SPRITES: number[][] = [\n" + "\n".join(lines) + "\n]\n"
)
print("atlas", AW, AH, "sprites", len(sprites))

# ---- grass for the horizontal ground ----------------------------------------
gx0, gx1, gy0, gy1 = 2, 62, 300, 330  # clean grass on the left slope (no road / vehicle)
grass = bigA[gy0 * U:gy1 * U, gx0 * U:gx1 * U]
tile = grass  # one original patch, stretched over the ground (no repeat pattern)
Image.fromarray(np.clip(tile, 0, 255).astype(np.uint8)).save(tex_dir / "ground.png", optimize=True)
print("ground", tile.shape)
