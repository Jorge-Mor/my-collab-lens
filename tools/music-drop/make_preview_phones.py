#!/usr/bin/env python3
"""Makes the two iPhone pictures the Lens Studio Preview stands in for real phones with.

  Assets/MusicDrop/Textures/PreviewReceiverPhone.png  the receiver's iPhone, showing ReceiverScreen.png
  Assets/MusicDrop/Textures/PreviewMyPhone.png        the wearer's own iPhone (Spotify-ish now playing)

SPECS has an additive display: black draws as nothing. So the phones get a lit silver frame
and a dim, not black, screen, or only the colourful bits would show. Preview only: the real
receiver's phone shows ReceiverScreen.png itself.

  tools/music-drop/.venv/bin/python tools/music-drop/make_preview_phones.py
"""
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "Assets" / "MusicDrop" / "Textures"
W, H = 600, 1236  # iPhone 15/16 Pro outline, 71.6 x 147.6 mm (aspect 0.485)
BEZEL = 26
FRAME = (200, 205, 214)
BODY = (70, 74, 82)
SCREEN_BG = (34, 38, 46)


def font(px: int, bold: bool = False):
    names = ["/System/Library/Fonts/SFNS.ttf", "/System/Library/Fonts/Helvetica.ttc"]
    if bold:
        names.insert(0, "/System/Library/Fonts/Supplemental/Arial Bold.ttf")
    for name in names:
        try:
            return ImageFont.truetype(name, px)
        except OSError:
            pass
    return ImageFont.load_default()


def body() -> tuple[Image.Image, tuple[int, int, int, int]]:
    img = Image.new("RGB", (W, H), (0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, W - 1, H - 1), radius=96, fill=FRAME)
    d.rounded_rectangle((8, 8, W - 9, H - 9), radius=90, fill=BODY)
    screen = (BEZEL, BEZEL, W - 1 - BEZEL, H - 1 - BEZEL)
    d.rounded_rectangle(screen, radius=72, fill=SCREEN_BG)
    return img, screen


def island(img: Image.Image, screen) -> None:
    d = ImageDraw.Draw(img)
    cx = W // 2
    top = screen[1] + 26
    d.rounded_rectangle((cx - 92, top, cx + 92, top + 52), radius=26, fill=(8, 8, 10), outline=(110, 114, 122), width=3)
    # Side buttons, so it reads as a phone even at a glance.
    d.rounded_rectangle((0, 300, 6, 380), radius=3, fill=(235, 238, 242))
    d.rounded_rectangle((W - 7, 330, W - 1, 470), radius=3, fill=(235, 238, 242))


def receiver() -> Image.Image:
    img, screen = body()
    sx0, sy0, sx1, sy1 = screen
    sw, sh = sx1 - sx0, sy1 - sy0
    shot = Image.open(OUT / "ReceiverScreen.png").convert("RGB").resize((sw, sh), Image.LANCZOS)
    # Lift the screen's black to the dim screen colour (additive display), keep the marker as is.
    shot = ImageChops.lighter(shot, Image.new("RGB", shot.size, SCREEN_BG))
    mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), radius=72, fill=255)
    img.paste(shot, (sx0, sy0), mask)
    island(img, screen)
    return img


def mine() -> Image.Image:
    img, screen = body()
    d = ImageDraw.Draw(img)
    sx0, sy0, sx1, sy1 = screen
    cx = W // 2
    # A now-playing screen: an art square, a title, a progress bar, play controls.
    art = (sx0 + 60, sy0 + 230, sx1 - 60, sy0 + 230 + (sx1 - sx0 - 120))
    d.rounded_rectangle(art, radius=24, fill=(214, 120, 60))
    d.rounded_rectangle((art[0] + 40, art[1] + 40, art[2] - 40, art[3] - 40), radius=16, fill=(244, 186, 80))
    y = art[3] + 50
    d.text((cx, y), "Your iPhone", font=font(46, True), fill=(240, 240, 240), anchor="mt")
    d.text((cx, y + 64), "Spotify", font=font(34), fill=(30, 215, 96), anchor="mt")
    bar = y + 140
    d.rounded_rectangle((sx0 + 60, bar, sx1 - 60, bar + 10), radius=5, fill=(110, 114, 122))
    d.rounded_rectangle((sx0 + 60, bar, sx0 + 230, bar + 10), radius=5, fill=(240, 240, 240))
    py = bar + 110
    d.polygon([(cx - 26, py - 36), (cx - 26, py + 36), (cx + 38, py)], fill=(240, 240, 240))
    for dx in (-150, 150):
        s = 1 if dx > 0 else -1
        x = cx + dx
        d.polygon([(x - 22 * s, py - 24), (x - 22 * s, py + 24), (x + 14 * s, py)], fill=(200, 204, 210))
        d.rectangle((x + 14 * s - (4 if s > 0 else 0), py - 24, x + 14 * s + (0 if s > 0 else 4), py + 24), fill=(200, 204, 210))
    island(img, screen)
    return img


def rounded_alpha(img: Image.Image) -> Image.Image:
    a = Image.new("L", img.size, 0)
    ImageDraw.Draw(a).rounded_rectangle((0, 0, W - 1, H - 1), radius=96, fill=255)
    out = img.convert("RGBA")
    out.putalpha(a)
    return out


if __name__ == "__main__":
    for name, im in (("PreviewReceiverPhone.png", receiver()), ("PreviewMyPhone.png", mine())):
        rounded_alpha(im).save(OUT / name)
        print("wrote", OUT / name)
