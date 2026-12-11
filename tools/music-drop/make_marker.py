#!/usr/bin/env python3
"""Makes the receiver's marker images for Music Drop (deterministic: same output every run).

  Assets/MusicDrop/Textures/ReceiverMarker.png  the square the Lens tracks (1024 px; prints 6.5 cm wide at 400 dpi)
  Assets/MusicDrop/Textures/ReceiverScreen.png  1179 x 2556 (iPhone 15/16 Pro): the square full width,
                                                to open full screen in Photos on the receiver's iPhone

Image tracking needs many sharp, uneven corners and no repeats or symmetry, so the
square is a seeded scatter of high-contrast shapes with an asymmetric frame.
On a 6.1" iPhone the square shows 6.5 cm wide = Config.MARKER_HEIGHT_CM. On another
size of phone, measure the square on its screen and set MARKER_HEIGHT_CM to that.

  tools/music-drop/.venv/bin/python tools/music-drop/make_marker.py
"""
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "Assets" / "MusicDrop" / "Textures"
SIZE = 1024
COLORS = [(255, 255, 255), (255, 214, 0), (255, 64, 64), (0, 200, 255), (60, 220, 90), (255, 120, 0), (180, 80, 255)]


def font(px: int):
    for name in ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/System/Library/Fonts/Helvetica.ttc"):
        try:
            return ImageFont.truetype(name, px)
        except OSError:
            pass
    return ImageFont.load_default()


def marker() -> Image.Image:
    rnd = random.Random(20261211)
    img = Image.new("RGB", (SIZE, SIZE), (10, 10, 14))
    d = ImageDraw.Draw(img)
    for _ in range(170):
        kind = rnd.random()
        x, y = rnd.randint(20, SIZE - 20), rnd.randint(20, SIZE - 20)
        s = rnd.randint(18, 120)
        c = rnd.choice(COLORS)
        if kind < 0.35:
            d.rectangle([x, y, x + s, y + rnd.randint(14, 90)], fill=c)
        elif kind < 0.65:
            pts = [(x + rnd.randint(-s, s), y + rnd.randint(-s, s)) for _ in range(3)]
            d.polygon(pts, fill=c)
        elif kind < 0.85:
            d.ellipse([x, y, x + s, y + s], outline=c, width=rnd.randint(6, 16))
        else:
            d.line([x, y, x + rnd.randint(-160, 160), y + rnd.randint(-160, 160)], fill=c, width=rnd.randint(6, 14))
    # Lettering adds many distinct corners; the frame is thick on two sides only (no symmetry).
    d.text((60, 430), "MUSIC", font=font(150), fill=(255, 255, 255), stroke_width=6, stroke_fill=(0, 0, 0))
    d.text((300, 600), "DROP", font=font(170), fill=(255, 214, 0), stroke_width=6, stroke_fill=(0, 0, 0))
    d.rectangle([0, 0, SIZE - 1, 36], fill=(255, 255, 255))
    d.rectangle([0, 0, 36, SIZE - 1], fill=(255, 255, 255))
    d.rectangle([SIZE - 12, 0, SIZE - 1, SIZE - 1], fill=(255, 64, 64))
    d.rectangle([0, SIZE - 12, SIZE - 1, SIZE - 1], fill=(0, 200, 255))
    return img


def screen(square: Image.Image) -> Image.Image:
    w, h = 1179, 2556
    img = Image.new("RGB", (w, h), (0, 0, 0))
    sq = square.resize((w, w), Image.LANCZOS)
    top = (h - w) // 2
    img.paste(sq, (0, top))
    d = ImageDraw.Draw(img)
    f = font(64)
    d.text((w // 2, top - 140), "Music Drop", font=font(96), fill=(255, 255, 255), anchor="mm")
    d.text((w // 2, top + w + 110), "Brightness up · AirDrop on", font=f, fill=(200, 200, 200), anchor="mm")
    d.text((w // 2, top + w + 200), "Keep this on screen", font=f, fill=(200, 200, 200), anchor="mm")
    return img


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    sq = marker()
    sq.save(OUT / "ReceiverMarker.png", dpi=(400, 400))
    screen(sq).save(OUT / "ReceiverScreen.png")
    print("wrote", OUT / "ReceiverMarker.png", "and", OUT / "ReceiverScreen.png")


if __name__ == "__main__":
    main()
