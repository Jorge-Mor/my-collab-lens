# Cuts the Dreamland cover (Glass Animals) into the pictures HeatWaves.ts stands in space:
# the wall behind everything, the things on the left, the things on the right, the pool,
# the head, the two titles, and one wave.
# Run: python3 cut_cover.py   (needs Pillow). It prints where each cut-out is on the cover,
# as left, bottom, right, top: the numbers HeatWaves.ts has for each piece.
import os
from PIL import Image, ImageDraw, ImageFilter, ImageMath, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'Assets', 'HeatWaves', 'Textures')
os.makedirs(OUT, exist_ok=True)
im = Image.open(os.path.join(HERE, 'dreamland_cover_1000.jpg')).convert('RGB')
W, H = im.size

HEAD = [(400,310),(420,300),(440,292),(463,283),(480,287),(500,282),(520,278),(547,273),(560,275),(567,293),
        (573,303),(588,312),(603,327),(627,347),(620,363),(623,390),(622,423),(617,450),(618,477),(613,513),
        (607,540),(593,545),(588,570),(577,600),(572,617),(553,633),(520,645),(487,648),(453,643),(420,630),
        (403,617),(405,603),(397,577),(388,550),(370,543),(367,517),(362,483),(370,463),(363,437),(355,397),
        (363,370),(378,347),(383,330)]

def polygon_mask(points, feather):
    m = Image.new('L', (W * 2, H * 2), 0)
    ImageDraw.Draw(m).polygon([(x * 2, y * 2) for x, y in points], fill=255)
    return m.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(feather))

def key_mask(box, sat_least):
    """Strongly coloured pixels inside `box`: the block letters, not the pale room behind them."""
    hsv = im.convert('HSV')
    s = hsv.getchannel('S').point(lambda v: 255 if v >= sat_least else 0)
    m = Image.new('L', (W, H), 0)
    m.paste(s.crop(box), box)
    # Close pinholes, drop specks, soften the edge.
    m = m.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))
    m = m.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    return m.filter(ImageFilter.GaussianBlur(1.2))

def cut(source, mask, name, pad=6):
    box = mask.point(lambda v: 255 if v > 8 else 0).getbbox()
    box = (max(0, box[0] - pad), max(0, box[1] - pad), min(W, box[2] + pad), min(H, box[3] + pad))
    out = source.crop(box).convert('RGBA')
    out.putalpha(mask.crop(box))
    out.save(f'{OUT}/{name}.png')
    print(name, 'on the cover', [round(box[0] / W, 3), round(1 - box[3] / H, 3), round(box[2] / W, 3), round(1 - box[1] / H, 3)])

head = polygon_mask(HEAD, 1.6)
top = key_mask((30, 70, 970, 225), 140)
bottom = key_mask((215, 845, 775, 965), 150)
cut(im, head, 'head')
cut(im, top, 'title_top')
cut(im, bottom, 'title_bottom')

# The room with the head and the titles taken out, filled from what is round them.
gone = ImageChops.lighter(ImageChops.lighter(head.filter(ImageFilter.MaxFilter(21)), top.filter(ImageFilter.MaxFilter(13))), bottom.filter(ImageFilter.MaxFilter(13)))
gone = gone.point(lambda v: 255 if v > 20 else 0)
keep = ImageChops.invert(gone)

def filled(R):
    """The kept pixels spread into the gaps, each gap pixel a weighted mean of what is kept within about R."""
    den = keep.filter(ImageFilter.GaussianBlur(R))
    chans = []
    for ch in im.split():
        num = ImageChops.multiply(ch, keep).filter(ImageFilter.GaussianBlur(R))
        chans.append(ImageMath.unsafe_eval('convert(min(float(n) * 255 / max(float(d), 1), 255), "L")', n=num, d=den))
    return Image.merge('RGB', chans), den

near, near_den = filled(34)
far, _ = filled(150)
# Near the gap's edge the fill follows what is right beside it; deep inside, only the far fill reaches.
reach = near_den.point(lambda v: min(255, max(0, (v - 30) * 4))).filter(ImageFilter.GaussianBlur(10))
fill = Image.composite(near, far, reach).filter(ImageFilter.GaussianBlur(6))
room = Image.composite(fill, im, gone.filter(ImageFilter.GaussianBlur(5)))

# Parts of the room, each to stand at its own depth. The things in the room are
# pale on a pale wall and can't be cut out by their colour, so each part is a
# patch of the room that fades out toward its edges.
def region(box, name):
    # The fade has to be over before the cover ends, or the cover's own edge shows as a cut.
    inside = (max(box[0] + 46, 72), max(box[1] + 46, 72), min(box[2] - 46, W - 72), min(box[3] - 46, H - 72))
    patch = Image.new('L', (W, H), 0)
    ImageDraw.Draw(patch).rounded_rectangle(inside, radius=40, fill=255)
    patch = patch.filter(ImageFilter.GaussianBlur(24))
    cut(room, patch, name, pad=0)
    return patch

left = region((-30, 190, 380, 720), 'left')
right = region((590, -30, 1030, 760), 'right')
pool = region((110, 585, 980, 900), 'pool')

# The wall behind everything, three times as wide as the cover. So that the fade of
# each part doesn't show, the wall is made of the parts themselves: each is laid
# where the Lens stands it, the gaps are filled from what is round them, and the
# whole is blurred. Behind a part the wall is then that part, out of focus.
# Where and how big: the same numbers as PIECES in HeatWaves.ts (x, y, grow), in cover heights.
WALL_WIDE, WALL_TALL, Q = 3.0, 1.25, 250  # Q: pixels to a cover height while working
STANDS = [(left, -0.62, 0.05, 1.15), (right, 0.62, 0.1, 1.15), (pool, 0.03, -0.31, 1.1)]
# Behind the head, the middle of the room, where it is on the cover.
middle = Image.new('L', (W, H), 0)
ImageDraw.Draw(middle).rectangle((330, 120, 670, 620), fill=255)
STANDS.append((middle.filter(ImageFilter.GaussianBlur(40)), 0.0, 0.13, 1.0))

canvas = Image.new('RGB', (int(WALL_WIDE * Q), int(WALL_TALL * Q)), (0, 0, 0))
known = Image.new('L', canvas.size, 0)
for mask, x, y, grow in STANDS:
    box = mask.point(lambda v: 255 if v > 8 else 0).getbbox()
    size = (max(1, int((box[2] - box[0]) / W * grow * Q)), max(1, int((box[3] - box[1]) / H * grow * Q)))
    part = room.crop(box).resize(size, Image.LANCZOS)
    alpha = mask.crop(box).resize(size, Image.LANCZOS)
    at = (int((x + WALL_WIDE / 2) * Q - size[0] / 2), int((WALL_TALL / 2 - y) * Q - size[1] / 2))
    # The part's own colours wherever it is at all; how much each pixel counts is its fade.
    canvas.paste(part, at, alpha.point(lambda v: 255 if v > 0 else 0))
    known.paste(ImageChops.lighter(known.crop((at[0], at[1], at[0] + size[0], at[1] + size[1])), alpha), at)

def spread(R):
    den = known.filter(ImageFilter.GaussianBlur(R))
    chans = []
    for ch in canvas.split():
        num = ImageChops.multiply(ch, known).filter(ImageFilter.GaussianBlur(R))
        chans.append(ImageMath.unsafe_eval('convert(min(float(n) * 255 / max(float(d), 1), 255), "L")', n=num, d=den))
    return Image.merge('RGB', chans), den

close, close_den = spread(30)
wide, _ = spread(170)
reached = close_den.point(lambda v: min(255, max(0, (v - 24) * 4))).filter(ImageFilter.GaussianBlur(12))
wall = Image.composite(close, wide, reached).filter(ImageFilter.GaussianBlur(9)).resize((1536, 640), Image.LANCZOS)
# It melts away toward its own edges, well outside where the parts stand.
melt = Image.new('L', wall.size, 0)
ImageDraw.Draw(melt).rounded_rectangle((150, 96, wall.width - 150, wall.height - 96), radius=110, fill=255)
wall.putalpha(melt.filter(ImageFilter.GaussianBlur(52)))
wall.save(f'{OUT}/wall.png')

# A wave from end to end: a bright core in a soft glow, see-through at both edges and fading out at both ends.
WAVE_W, WAVE_H = 256, 64
wave = Image.new('RGBA', (WAVE_W, WAVE_H))
px = wave.load()
for y in range(WAVE_H):
    d = abs(y - (WAVE_H - 1) / 2) / ((WAVE_H - 1) / 2)
    core = max(0.0, 1 - d / 0.16)
    glow = max(0.0, 1 - d) ** 2.4
    a = min(1.0, core + 0.55 * glow)
    r, g, b = 255, int(92 + 150 * core), int(196 + 50 * core)
    for x in range(WAVE_W):
        end = min(1.0, min(x, WAVE_W - 1 - x) / (0.2 * WAVE_W))
        px[x, y] = (r, g, b, int(255 * a * end * end * (3 - 2 * end)))
wave.save(f'{OUT}/wave.png')
im.save(f'{OUT}/cover.jpg', quality=92)
