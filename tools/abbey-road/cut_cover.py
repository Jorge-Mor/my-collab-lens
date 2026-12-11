# Cuts the Abbey Road cover (The Beatles) into the pictures AbbeyRoad.ts stands in space:
# the four walkers, the two cars, the trees on either side, the far street and sky,
# and the road's own stuff (asphalt, a stripe of the crossing).
#
# Run on a Mac:  python3 cut_cover.py     (needs Pillow, and Swift for masks.swift)
# masks.swift asks macOS for what stands out of a picture; that is how the walkers and
# the cars are cut. It prints where each cut-out is on the cover, in pixels of the
# 1568-pixel cover: left, top, right, bottom, and the row it stands on. Those are the
# numbers AbbeyRoad.ts has for each piece.
import glob
import os
import random
import subprocess
import tempfile
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'Assets', 'AbbeyRoad', 'Textures')
os.makedirs(OUT, exist_ok=True)
cover = Image.open(os.path.join(HERE, 'abbey_road_cover_1568.jpg')).convert('RGB')
W, H = cover.size
work = tempfile.mkdtemp()


def stands_out(picture):
    """One mask for each thing macOS finds standing out of `picture`, each the picture's size."""
    path = os.path.join(work, 'in.png')
    picture.save(path)
    for old in glob.glob(os.path.join(work, 'thing_*.png')):
        os.remove(old)
    subprocess.run(['swift', os.path.join(HERE, 'masks.swift'), path, work, 'things'], check=True, capture_output=True)
    return [Image.open(f).convert('L').resize(picture.size, Image.LANCZOS) for f in sorted(glob.glob(os.path.join(work, 'thing_*.png')))]


def cut(mask, name, pad=4):
    solid = mask.point(lambda v: 255 if v > 128 else 0)
    box = solid.getbbox()
    stands = box[3]
    box = (max(0, box[0] - pad), max(0, box[1] - pad), min(W, box[2] + pad), min(H, box[3] + pad))
    out = cover.crop(box).convert('RGBA')
    out.putalpha(mask.crop(box))
    out.save(f'{OUT}/{name}.png')
    print(f'{name}: box {list(box)}, stands on row {stands}')


# The four walkers, left to right.
walkers = sorted(stands_out(cover), key=lambda m: m.point(lambda v: 255 if v > 128 else 0).getbbox()[0])
assert len(walkers) == 4, f'expected the four walkers, got {len(walkers)} things'
everyone = Image.new('L', (W, H), 0)
for mask, name in zip(walkers, ('george', 'paul', 'ringo', 'john')):
    cut(mask, name)
    everyone = ImageChops.lighter(everyone, mask)

# The two cars: found in a close-up of each, enlarged. A walker in the close-up is not part of the car.
for name, box in (('beetle', (268, 750, 528, 985)), ('cab', (960, 715, 1160, 890))):
    close = cover.crop(box).resize(((box[2] - box[0]) * 4, (box[3] - box[1]) * 4), Image.LANCZOS)
    found = stands_out(close)
    biggest = max(found, key=lambda m: m.histogram()[255])
    mask = Image.new('L', (W, H), 0)
    mask.paste(biggest.resize((box[2] - box[0], box[3] - box[1]), Image.LANCZOS), box)
    mask = ImageChops.subtract(mask, everyone.filter(ImageFilter.MaxFilter(9)))
    cut(mask, name)

# The sky: light and blue. What is not sky, above the road, is trees and houses.
r, g, b = cover.split()
light = b.point(lambda v: 255 if v > 150 else 0)
blue = ImageChops.subtract(b, r).point(lambda v: 255 if v > 22 else 0)
sky = ImageChops.multiply(light, blue).filter(ImageFilter.MedianFilter(5))
# Only above the street: further down, what is light and blue is a white car's roof.
ImageDraw.Draw(sky).rectangle((0, 705, W, H), fill=0)
ROAD_ROW = 800  # the trees and houses stand on this row of the cover; below it is road
# The trees run on past the cover's border. So that the border doesn't show as a
# cut, they fade out toward the cover's top and its two sides.
border = Image.new('L', (W, H), 0)
ImageDraw.Draw(border).rectangle((120, 110, W - 120, H), fill=255)
border = border.filter(ImageFilter.GaussianBlur(55))
for name, left, right in (('trees_left', 0, 770), ('trees_right', 800, W)):
    mask = ImageChops.invert(sky)
    side = Image.new('L', (W, H), 0)
    ImageDraw.Draw(side).rectangle((left, 0, right, ROAD_ROW), fill=255)
    mask = ImageChops.multiply(ImageChops.multiply(mask, side).filter(ImageFilter.GaussianBlur(1.2)), border)
    out = cover.crop((left, 0, right, ROAD_ROW)).convert('RGBA')
    out.putalpha(mask.crop((left, 0, right, ROAD_ROW)))
    out.save(f'{OUT}/{name}.png')
    print(f'{name}: box {[left, 0, right, ROAD_ROW]}, stands on row {ROAD_ROW}')

# The far street and the sky, behind everything: the cover above the road, as it is.
cover.crop((0, 0, W, ROAD_ROW)).save(f'{OUT}/far.jpg', quality=90)
print(f'far: box {[0, 0, W, ROAD_ROW]}')

# The road's own stuff, made here, in the cover's colours.
random.seed(7)
asphalt = Image.new('RGB', (256, 256))
px = asphalt.load()
for y in range(256):
    for x in range(256):
        n = random.randint(-14, 14)
        px[x, y] = (66 + n, 88 + n, 86 + n)
asphalt = asphalt.filter(ImageFilter.GaussianBlur(0.7))
asphalt.save(f'{OUT}/asphalt.jpg', quality=90)

stripe = Image.new('RGBA', (64, 256))
px = stripe.load()
for y in range(256):
    for x in range(64):
        n = random.randint(-9, 9)
        # Worn paint: a little see-through here and there, and soft at the edges.
        edge = min(1.0, min(x, 63 - x) / 5.0, min(y, 255 - y) / 5.0)
        px[x, y] = (212 + n, 209 + n, 190 + n, int(255 * edge * (0.9 + 0.1 * random.random())))
stripe.save(f'{OUT}/stripe.png')

cover.resize((512, 512), Image.LANCZOS).save(f'{OUT}/cover.jpg', quality=88)
