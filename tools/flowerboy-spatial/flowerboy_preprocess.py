"""
Flower Boy - offline layer decomposition of the ORIGINAL cover artwork.

Every output pixel comes from the source cover. Nothing is generated:
  * hidden regions (behind the figure / bees / clouds) are filled by
    row-wise interpolation of neighbouring original pixels,
  * width extensions reuse original pixels (edge colour of the sky gradient,
    mirrored hills, mirrored flower rows).

Usage:  python3 -I Tools/flowerboy_preprocess.py <cover.jpg> <out_dir>
Writes PNG layers + layout.json (cover-pixel geometry the Lens script uses).
Coordinates below are in ORIGINAL cover pixels of a 447x447 source; they are
rescaled automatically if a higher-resolution original is supplied.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REF = 447.0  # resolution the hand-authored coordinates were traced on

src_path, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
out_dir.mkdir(parents=True, exist_ok=True)

src = Image.open(src_path).convert("RGB")
# Work at >= 3x of the traced resolution so feathered alpha edges are smooth.
WORK = max(src.width, int(REF * 3))
S = WORK / REF  # traced px -> working px
img = np.asarray(src.resize((WORK, WORK), Image.LANCZOS)).astype(np.float32)
H = W = WORK


def s(v):
    return int(round(v * S))


def poly_mask(points, feather=1.0):
    m = Image.new("L", (W, H), 0)
    ImageDraw.Draw(m).polygon([(x * S, y * S) for x, y in points], fill=255)
    if feather > 0:
        m = m.filter(ImageFilter.GaussianBlur(feather * S))
    return np.asarray(m).astype(np.float32) / 255.0


def rect_mask(boxes, grow=0):
    m = np.zeros((H, W), bool)
    for x0, y0, x1, y1 in boxes:
        m[max(0, s(y0 - grow)):s(y1 + grow), max(0, s(x0 - grow)):s(x1 + grow)] = True
    return m


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


MAX_DIM = {"sky": 2048, "hills": 4096}


def save_rgba(name, rgb, alpha):
    a = np.clip(alpha * 255, 0, 255).astype(np.uint8)
    out = Image.fromarray(np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), a]), "RGBA")
    cap = MAX_DIM.get(name, 4096)
    if max(out.size) > cap:
        k = cap / max(out.size)
        out = out.resize((max(1, int(out.width * k)), max(1, int(out.height * k))), Image.LANCZOS)
    out.save(out_dir / f"{name}.png", optimize=True)


# --------------------------------------------------------------------------
# 1. Element geometry, traced on the 447 px cover
# --------------------------------------------------------------------------
FIGURE = [  # Tyler incl. the bee on his face, back-to-viewer; clockwise
    (188, 104), (197, 98), (205, 92), (214, 87), (226, 85), (238, 86), (249, 90),
    (256, 97), (259, 106), (257, 115), (253, 121), (252, 134), (251, 146),
    (256, 154), (264, 160), (271, 170), (276, 186), (278, 205), (279, 232),
    (278, 260), (279, 285), (277, 302), (274, 312), (266, 318), (265, 340),
    (267, 362), (269, 384), (271, 410), (273, 447), (190, 447), (192, 420),
    (192, 398), (190, 376), (190, 352), (191, 334), (192, 322), (186, 314),
    (185, 300), (188, 288), (192, 272), (194, 266), (183, 262), (172, 255),
    (168, 244), (170, 232), (175, 221), (179, 210), (184, 199), (190, 189),
    (197, 178), (203, 168), (200, 158), (195, 150), (191, 140), (189, 128),
    (189, 116),
]
CLOUDS = {
    "cloud_a": (16, 50, 168, 148),
    "cloud_b": (133, 28, 230, 78),
    "cloud_c": (276, 120, 430, 230),
}
BEES = {  # complete bees only; bees cropped by the cover edge are left out
    "bee_top": (33, 2, 80, 44),
    "bee_top_right": (281, 16, 352, 78),
    "bee_big": (10, 158, 124, 267),
    "bee_elbow": (148, 158, 197, 217),
    "bee_small_right": (313, 227, 354, 257),
    "bee_right_edge": (398, 133, 447, 182),
    "bee_hip": (261, 226, 310, 296),
}
PARTIAL_BEES = [(0, 38, 30, 102), (326, 0, 402, 27)]
SKY_BOTTOM = 352          # sky reaches the hills base, so where the hills slope down no sky edge is exposed
HILLS = (236, 352)        # rows of the hills layer
LEGS = (186, 274)         # columns of the figure's legs inside the field band

fig_alpha = poly_mask(FIGURE, feather=0.6)
fig_hard = poly_mask(FIGURE, feather=0) > 0.5

# --------------------------------------------------------------------------
# 2. Background plate: remove figure / bees / clouds by row interpolation
# --------------------------------------------------------------------------
hole = rect_mask(list(CLOUDS.values()) + list(BEES.values()) + PARTIAL_BEES, grow=2)
dil = np.asarray(Image.fromarray((fig_hard * 255).astype(np.uint8)).filter(
    ImageFilter.MaxFilter(int(S * 10) | 1))) > 0
hole |= dil
hole[s(HILLS[1]):, :] = False  # never inpaint the flower field rows


def classify_sky(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return (r > 150) & (r - g > 55) & (b < 120)


# ridge line (first non-sky row per column) measured on visible pixels only,
# interpolated across columns where the figure / bees hide it
sky_cls = classify_sky(img)
ridge = np.full(W, np.nan)
r0, r1 = s(230), s(HILLS[1])
for x in range(W):
    prev_visible_sky = False
    for y in range(r0, r1):
        if hole[y, x]:
            prev_visible_sky = False
            continue
        if not sky_cls[y, x]:
            if prev_visible_sky:  # ridge only counts directly under visible sky
                ridge[x] = y
            break
        prev_visible_sky = True
ok = ~np.isnan(ridge)
ridge = np.interp(np.arange(W), np.arange(W)[ok], ridge[ok])
ridge = np.convolve(np.pad(ridge, s(3), mode="edge"), np.ones(s(6)) / s(6), mode="same")[s(3):-s(3)]
is_skyzone = np.arange(H)[:, None] < ridge[None, :]


def row_fill(rgb, mask):
    out = rgb.copy()
    xs = np.arange(W)
    for y in range(H):
        m = mask[y]
        if not m.any():
            continue
        for zone in (is_skyzone[y], ~is_skyzone[y]):
            tgt = m & zone
            known = (~m) & zone
            if not tgt.any() or known.sum() < 2:
                continue
            for c in range(3):
                out[y, tgt, c] = np.interp(xs[tgt], xs[known], rgb[y, known, c])
    return out


plate = row_fill(img, hole)


def refine_plate(plate):
    """Sky holes -> the row's median sky colour (the painted sky is a vertical gradient).
    Hill holes -> mirror the neighbouring painted hill texture into the gap (no streaks)."""
    out = plate.copy()
    for y in range(s(HILLS[1])):
        m = hole[y]
        if not m.any():
            continue
        skyrow = is_skyzone[y]
        known_sky = (~m) & skyrow
        if known_sky.sum() > 4:
            med = np.median(img[y, known_sky], axis=0)
            out[y, m & skyrow] = med
        hillrow = (~skyrow) & m
        if hillrow.any():
            xs_ = np.where(hillrow)[0]
            # contiguous spans
            spans = np.split(xs_, np.where(np.diff(xs_) > 1)[0] + 1)
            for sp in spans:
                a, b = sp[0], sp[-1]
                n = b - a + 1
                for k in range(n):
                    if k < n / 2:  # left half mirrors the hill left of the gap
                        src = a - 1 - k
                    else:  # right half mirrors the hill right of the gap
                        src = b + 1 + (n - 1 - k)
                    src = min(max(src, 0), W - 1)
                    if hole[y, src] or skyrow[src]:
                        continue
                    out[y, a + k] = img[y, src]
    return out


plate = refine_plate(plate)
# soften the interpolated rows vertically so streaks disappear
blur = np.asarray(Image.fromarray(plate.astype(np.uint8)).filter(
    ImageFilter.GaussianBlur(S * 0.6))).astype(np.float32)
plate = np.where(hole[..., None], blur, plate)

# --------------------------------------------------------------------------
# 3. Cut-outs (alpha = difference from the clean plate inside each box)
# --------------------------------------------------------------------------
layout = {"source_px": REF, "elements": {}}
diff = np.abs(img - plate).max(axis=2)


cloud_union = np.zeros((H, W), np.float32)
CLOUD_EXCLUDE = {"cloud_a": (128, 20, 240, 79)}  # tip of cloud_b inside cloud_a's box


def finish(name, box, a, unmix=True):
    x0, y0, x1, y1 = [s(v) for v in box]
    a = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(
        ImageFilter.GaussianBlur(S * 0.35))).astype(np.float32) / 255
    fy = smoothstep(0, S * 3, np.minimum(np.arange(y1 - y0), np.arange(y1 - y0)[::-1]))
    fx = smoothstep(0, S * 3, np.minimum(np.arange(x1 - x0), np.arange(x1 - x0)[::-1]))
    a = a * fy[:, None] * fx[None, :]
    fg, bg = img[y0:y1, x0:x1], plate[y0:y1, x0:x1]
    # un-mix the sky colour out of semi-transparent edge pixels (no orange halo)
    aa = np.clip(a, 0.15, 1)[..., None]
    clean = np.clip((fg - (1 - aa) * bg) / aa, 0, 255)
    rgb = np.where((a > 0.02)[..., None], clean, fg) if unmix else fg
    save_rgba(name, rgb, a)
    layout["elements"][name] = {"box": list(box), "kind": "cutout"}
    return a


for n, (x0, y0, x1, y1) in CLOUDS.items():
    X0, Y0, X1, Y1 = s(x0), s(y0), s(x1), s(y1)
    reg = img[Y0:Y1, X0:X1]
    # painted clouds are cream / lilac; the sky has almost no blue
    a = smoothstep(62, 105, reg[..., 2]) * smoothstep(140, 180, reg[..., 0])
    a = a * smoothstep(12, 34, diff[Y0:Y1, X0:X1]) * (1 - fig_alpha[Y0:Y1, X0:X1])
    others = PARTIAL_BEES + [CLOUD_EXCLUDE[n]] if n in CLOUD_EXCLUDE else PARTIAL_BEES
    for bx0, by0, bx1, by1 in others:
        a[max(0, s(by0) - Y0):max(0, s(by1) - Y0), max(0, s(bx0) - X0):max(0, s(bx1) - X0)] = 0
    a = finish(n, (x0, y0, x1, y1), a, unmix=False)
    cloud_union[Y0:Y1, X0:X1] = np.maximum(cloud_union[Y0:Y1, X0:X1], a)

for n, (x0, y0, x1, y1) in BEES.items():
    X0, Y0, X1, Y1 = s(x0), s(y0), s(x1), s(y1)
    a = smoothstep(28, 70, diff[Y0:Y1, X0:X1])
    a = a * (1 - fig_alpha[Y0:Y1, X0:X1]) * (1 - cloud_union[Y0:Y1, X0:X1])
    finish(n, (x0, y0, x1, y1), a)

# Figure (original pixels, polygon alpha)
xs_ = [p[0] for p in FIGURE]
ys_ = [p[1] for p in FIGURE]
fbox = (min(xs_) - 3, min(ys_) - 3, max(xs_) + 3, 447)
x0, y0, x1, y1 = [s(v) for v in fbox]
fa = fig_alpha[y0:y1, x0:x1].copy()
skyish = classify_sky(img[y0:y1, x0:x1]).astype(np.float32)
skyish[s(330) - y0:] = 0
skyish = np.asarray(Image.fromarray((skyish * 255).astype(np.uint8)).filter(
    ImageFilter.GaussianBlur(S * 0.5))).astype(np.float32) / 255
fa = fa * (1 - skyish)
save_rgba("figure", img[y0:y1, x0:x1], fa)
layout["elements"]["figure"] = {"box": list(fbox), "kind": "figure"}

# --------------------------------------------------------------------------
# 4. Sky (clean plate, widened with the original edge colours)
# --------------------------------------------------------------------------
EXT = 1  # cover widths added on EACH side -> sky is 3 cover widths wide
sky = plate[:s(SKY_BOTTOM)].copy()
for x in range(W):
    ry = int(ridge[x]) - s(2)
    if ry < sky.shape[0]:
        sky[ry:, x] = sky[max(ry - 1, 0), x]
# the painted sky is a vertical gradient: extend with each row's mean colour
row_mean = sky.mean(axis=1, keepdims=True)
edge_l = edge_r = row_mean
ext_w = W * EXT
left = np.repeat(edge_l, ext_w, axis=1)
right = np.repeat(edge_r, ext_w, axis=1)
wide = np.concatenate([left, sky, right], axis=1)
# blend the seams over 30 px so the edge colour flows out of the painting
bw = s(90)
for i in range(bw):
    t = i / bw
    t = t * t * (3 - 2 * t)
    li, ri = ext_w + i, ext_w + W - 1 - i  # blend INSIDE the painting toward the row mean
    wide[:, li] = row_mean[:, 0] * (1 - t) + sky[:, i] * t
    wide[:, ri] = row_mean[:, 0] * (1 - t) + sky[:, W - 1 - i] * t
sh, sw = wide.shape[:2]
# only a thin safety fade: the organic outer boundary is drawn by the reveal shader
ay = smoothstep(0, sh * 0.03, np.arange(sh))
ax = smoothstep(0, sw * 0.03, np.minimum(np.arange(sw), np.arange(sw)[::-1]))
save_rgba("sky", wide, ay[:, None] * ax[None, :])
layout["elements"]["sky"] = {"box": [-REF * EXT, 0, REF * (EXT + 1), SKY_BOTTOM], "kind": "sky"}

# --------------------------------------------------------------------------
# 5. Hills (clean plate rows, alpha = below the ridge), mirrored wider
# --------------------------------------------------------------------------
HILLS_CUT = 322  # below this the cover's field begins; it is rebuilt as a grass skirt
hp = plate[s(HILLS[0]):s(HILLS_CUT)].copy()
# remove any sunflower pixels that reach into the band (right side) by row interpolation of grass
r_, g_, b_ = hp[..., 0], hp[..., 1], hp[..., 2]
lum_ = 0.299 * r_ + 0.587 * g_ + 0.114 * b_
flowerish = ((r_ > 150) & (g_ > 80) & (b_ < 100) & (r_ - b_ > 90)) | ((lum_ < 45) & (r_ > g_))
flowerish &= (np.arange(hp.shape[0])[:, None] > (ridge[None, :] - s(HILLS[0]) + S * 6))
flowerish = np.asarray(Image.fromarray((flowerish * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(int(S * 2) | 1))) > 0
xs = np.arange(W)
for yy_ in range(hp.shape[0]):
    m_ = flowerish[yy_]
    if m_.any() and (~m_).sum() > 2:
        for c in range(3):
            hp[yy_, m_, c] = np.interp(xs[m_], xs[~m_], hp[yy_, ~m_, c])
# grass skirt: continue the lowest grass rows downward (mirrored, so it is seamless)
skirt_h = s(HILLS[1] - HILLS_CUT)
skirt = np.zeros((skirt_h, W, 3), np.float32)
hr0 = ridge - s(HILLS[0])
for x in range(W):
    top = int(min(hp.shape[0] - 4, hr0[x] + S * 6))
    col = hp[top:, x]  # grass only (below the ridge)
    reps = np.concatenate([col[::-1], col] * (skirt_h // max(1, 2 * len(col)) + 2))
    skirt[:, x] = reps[:skirt_h]
hp = np.concatenate([hp, skirt], axis=0)
H_band = hp.shape[0]
hr = ridge - s(HILLS[0])
# three cover widths: mirrored copies continue the slopes seamlessly
tile = np.concatenate([hp[:, ::-1], hp, hp[:, ::-1]], axis=1)
ridge3 = np.concatenate([hr[::-1], hr, hr[::-1]])
tw = tile.shape[1]
# complete mountain silhouettes: towards both ends the ridge descends to the ground
endness = smoothstep(0.62, 0.98, np.abs(np.arange(tw) - tw / 2) / (tw / 2))
ridge_mod = ridge3 + (H_band - S * 2 - ridge3) * endness
yy = np.arange(H_band)[:, None]
atile = smoothstep(ridge_mod[None, :] - S * 0.5, ridge_mod[None, :] + S * 1.5, yy)
save_rgba("hills", tile, atile)
layout["elements"]["hills"] = {"box": [-REF, HILLS[0], REF * 2, HILLS[1]], "kind": "hills"}

# --------------------------------------------------------------------------
# 6. Sunflower rows: thin bands of the field, legs removed, mirror-tiled
# --------------------------------------------------------------------------
# (top, bottom, use_left_block, head_px, head_cm)
# head_px = typical head diameter in the band; head_cm = its size in the Lens.
# Keep in sync with FIELD_ROWS in Assets/FlowerBoy/Scripts/FlowerBoyWorld.ts.
FIELD_W_CM = 190
ROWS = [
    (326, 356, False, 9, 3.0),
    (338, 372, False, 14, 3.4),
    (352, 396, True, 21, 3.9),
    (368, 420, True, 30, 4.6),
    (384, 447, True, 42, 5.2),
    (402, 447, True, 56, 5.8),
]


def petal_mask(band):
    r, g, b = band[..., 0], band[..., 1], band[..., 2]
    return (r > 165) & (g > 85) & (b < 95) & (r - b > 100)


rows_meta = []
for i, (t, btm, use_left, head, head_cm) in enumerate(ROWS):
    band = img[s(t):s(btm)]
    blocks = [band[:, s(LEGS[1]):]]
    if use_left:
        blocks.insert(0, band[:, :s(LEGS[0])])
    strip = np.concatenate(blocks, axis=1)
    pm = petal_mask(strip)
    hgt, wid = pm.shape
    top = np.full(wid, hgt, float)
    for x in range(wid):
        c = np.where(pm[:, max(0, x - 2):x + 3].any(axis=1))[0]
        if len(c):
            top[x] = c[0]
    top = np.minimum(top, hgt * 0.55)            # foliage below always opaque
    top = np.convolve(top, np.ones(5) / 5, mode="same")
    a = smoothstep(top[None, :] - S * 1.0, top[None, :] + S * 1.0, np.arange(hgt)[:, None])
    # mirror-tile to exactly the field width, with a per-row phase so rows never line up
    need = int(FIELD_W_CM / (head_cm / head) * S)
    n_rep = need // wid + 3
    reps = [strip if k % 2 == 0 else strip[:, ::-1] for k in range(n_rep)]
    areps = [a if k % 2 == 0 else a[:, ::-1] for k in range(n_rep)]
    big, abig = np.concatenate(reps, axis=1), np.concatenate(areps, axis=1)
    phase = int((i * 0.37 % 1) * wid)
    big, abig = big[:, phase:phase + need], abig[:, phase:phase + need]
    bw_ = big.shape[1]
    ax = smoothstep(0, bw_ * 0.12, np.minimum(np.arange(bw_), np.arange(bw_)[::-1]))
    # lower part of every row fades out so overlapping rows read as one carpet;
    # the front row dissolves into the table
    lo = 0.45 if i == len(ROWS) - 1 else 0.62
    ay = 1 - smoothstep(hgt * lo, hgt, np.arange(hgt)) * (1.0 if i == len(ROWS) - 1 else 0.85)
    abig = abig * ay[:, None]
    save_rgba(f"field_{i}", big, abig * ax[None, :])
    rows_meta.append({"name": f"field_{i}", "src_w": bw_ / S, "src_h": hgt / S, "head_px": head})
layout["field_rows"] = rows_meta

(out_dir / "layout.json").write_text(json.dumps(layout, indent=1))
print("wrote", sorted(p.name for p in out_dir.glob("*.png")))
