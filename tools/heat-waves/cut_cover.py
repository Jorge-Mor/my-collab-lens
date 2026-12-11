# Cuts the Dreamland cover (Glass Animals) into the pictures HeatWaves.ts stands in space:
# the head, the room's things one by one, the two titles, a wall in the cover's
# colours to stand behind them all, and one wave.
#
# Run on a Mac:  python3 cut_cover.py     (needs Pillow, and Swift for ../cover-cut/masks.swift)
# masks.swift asks macOS for what stands out of a picture: every thing here is cut
# that way, from a close-up of it. It prints where each cut-out is on the cover, as
# left, bottom, right, top from the bottom left: the numbers HeatWaves.ts has for each piece.
import glob
import os
import subprocess
import tempfile
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageMath

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'Assets', 'HeatWaves', 'Textures')
os.makedirs(OUT, exist_ok=True)
cover = Image.open(os.path.join(HERE, 'dreamland_cover_1000.jpg')).convert('RGB')
W, H = cover.size
work = tempfile.mkdtemp()


def stands_out(picture):
    """The mask of the biggest thing macOS finds standing out of `picture`, the picture's size."""
    path = os.path.join(work, 'in.png')
    picture.save(path)
    for old in glob.glob(os.path.join(work, 'thing_*.png')):
        os.remove(old)
    subprocess.run(['swift', os.path.join(HERE, '..', 'cover-cut', 'masks.swift'), path, work, 'things'], check=True, capture_output=True)
    found = [Image.open(f).convert('L').resize(picture.size, Image.LANCZOS) for f in glob.glob(os.path.join(work, 'thing_*.png'))]
    return max(found, key=lambda m: m.histogram()[255])


def cut(mask, name, pad=4):
    box = mask.point(lambda v: 255 if v > 128 else 0).getbbox()
    box = (max(0, box[0] - pad), max(0, box[1] - pad), min(W, box[2] + pad), min(H, box[3] + pad))
    out = cover.crop(box).convert('RGBA')
    out.putalpha(mask.crop(box))
    out.save(f'{OUT}/{name}.png')
    print(f'{name}: on the cover', [round(box[0] / W, 3), round(1 - box[3] / H, 3), round(box[2] / W, 3), round(1 - box[1] / H, 3)])


def key_mask(box, sat_least):
    """Strongly coloured pixels inside `box`: the block letters, not the pale room behind them."""
    s = cover.convert('HSV').getchannel('S').point(lambda v: 255 if v >= sat_least else 0)
    m = Image.new('L', (W, H), 0)
    m.paste(s.crop(box), box)
    # Close pinholes, drop specks, soften the edge.
    m = m.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))
    m = m.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    return m.filter(ImageFilter.GaussianBlur(1.2))


# The head: what stands out of the whole cover.
head = stands_out(cover)
cut(head, 'head')

# The room's things, each found in a close-up of it, enlarged.
CLOSE_UPS = {
    'pool': (110, 620, 800, 880),
    'computer': (820, 420, 1000, 720),
    'bowl': (590, 545, 730, 700),
    'car': (215, 440, 325, 530),
    'cloud': (30, 455, 210, 620),
    'tape': (760, 500, 850, 700),
    'frame': (870, 200, 960, 410),
}
for name, box in CLOSE_UPS.items():
    times = 4 if box[2] - box[0] < 200 else 2
    close = cover.crop(box).resize(((box[2] - box[0]) * times, (box[3] - box[1]) * times), Image.LANCZOS)
    mask = Image.new('L', (W, H), 0)
    mask.paste(stands_out(close).resize((box[2] - box[0], box[3] - box[1]), Image.LANCZOS), box)
    cut(mask, name)

top = key_mask((30, 70, 970, 225), 140)
bottom = key_mask((215, 845, 775, 965), 150)
cut(top, 'title_top')
cut(bottom, 'title_bottom')

# The wall: the room's colours and nothing else, three covers wide, melting away at
# its edges. The head and the titles are taken out first, or their colours would
# stain it; then all of it is blurred until only the colours are left.
gone = ImageChops.lighter(ImageChops.lighter(head.filter(ImageFilter.MaxFilter(21)), top.filter(ImageFilter.MaxFilter(13))), bottom.filter(ImageFilter.MaxFilter(13)))
keep = ImageChops.invert(gone.point(lambda v: 255 if v > 20 else 0))
den = keep.filter(ImageFilter.GaussianBlur(150))
chans = []
for ch in cover.split():
    num = ImageChops.multiply(ch, keep).filter(ImageFilter.GaussianBlur(150))
    chans.append(ImageMath.unsafe_eval('convert(min(float(n) * 255 / max(float(d), 1), 255), "L")', n=num, d=den))
wall = Image.merge('RGB', chans).resize((1536, 640), Image.LANCZOS).filter(ImageFilter.GaussianBlur(40))
melt = Image.new('L', wall.size, 0)
ImageDraw.Draw(melt).rounded_rectangle((170, 110, wall.width - 170, wall.height - 110), radius=130, fill=255)
wall.putalpha(melt.filter(ImageFilter.GaussianBlur(60)))
wall.save(f'{OUT}/wall.png')

# A wave from end to end: a thin bright line in a faint glow, fading out at both ends.
WAVE_W, WAVE_H = 256, 64
wave = Image.new('RGBA', (WAVE_W, WAVE_H))
px = wave.load()
for y in range(WAVE_H):
    d = abs(y - (WAVE_H - 1) / 2) / ((WAVE_H - 1) / 2)
    core = max(0.0, 1 - d / 0.14)
    glow = max(0.0, 1 - d) ** 3
    a = min(1.0, core + 0.35 * glow)
    r, g, b = 255, int(96 + 140 * core), int(200 + 45 * core)
    for x in range(WAVE_W):
        end = min(1.0, min(x, WAVE_W - 1 - x) / (0.22 * WAVE_W))
        px[x, y] = (r, g, b, int(255 * a * end * end * (3 - 2 * end)))
wave.save(f'{OUT}/wave.png')
cover.save(f'{OUT}/cover.jpg', quality=92)
