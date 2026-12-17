"""Draws Flow State's home-screen icons and iPhone launch images from the brand mark in public/icon.svg.

Run from the repo root:  python3 scripts/generate-splash-images.py   (needs Pillow)

The launch images show the mark alone, centred, at the same size and spot as the first frame of
the animated splash (src/components/SplashScreen.tsx), so the hand-off from iOS to the app is seamless.
Keep SPLASH_DEVICES in sync with src/lib/splashDevices.ts.
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"

BG = (10, 10, 10)  # #0a0a0a, the app's page colour
ACCENT = (228, 67, 50)  # #E44332
MARK_CSS_PX = 112  # the splash's mark box, in CSS pixels (diamond ~96px wide)
SS = 4  # supersampling for smooth edges

# (CSS width, CSS height, pixel ratio) for every iPhone shape since the SE.
SPLASH_DEVICES = [
    (440, 956, 3),  # 16 Pro Max, 17 Pro Max
    (420, 912, 3),  # Air
    (402, 874, 3),  # 16 Pro, 17, 17 Pro
    (430, 932, 3),  # 14 Pro Max, 15 Plus / Pro Max, 16 Plus
    (393, 852, 3),  # 14 Pro, 15, 15 Pro, 16
    (428, 926, 3),  # 12 / 13 Pro Max, 14 Plus
    (390, 844, 3),  # 12, 13, 14, 16e
    (375, 812, 3),  # X, XS, 11 Pro, 12 / 13 mini
    (414, 896, 3),  # XS Max, 11 Pro Max
    (414, 896, 2),  # XR, 11
    (414, 736, 3),  # 6 / 7 / 8 Plus
    (375, 667, 2),  # 6 / 7 / 8, SE 2nd and 3rd gen
    (320, 568, 2),  # SE 1st gen
]


def draw_mark(draw: ImageDraw.ImageDraw, cx: float, cy: float, unit: float) -> None:
    """The mark from icon.svg: a diamond outline (half-diagonal 48, stroke 8, round joins) and a dot (r 20)."""
    half, stroke, dot = 48 * unit, 8 * unit, 20 * unit
    pts = [(cx - half, cy), (cx, cy - half), (cx + half, cy), (cx, cy + half)]
    for i in range(4):
        draw.line([pts[i], pts[(i + 1) % 4]], fill=ACCENT, width=round(stroke))
    r = stroke / 2
    for x, y in pts:  # round joins
        draw.ellipse([x - r, y - r, x + r, y + r], fill=ACCENT)
    draw.ellipse([cx - dot, cy - dot, cx + dot, cy + dot], fill=ACCENT)


def render(width: int, height: int, unit: float, background=BG) -> Image.Image:
    big = Image.new("RGB", (width * SS, height * SS), background)
    draw_mark(ImageDraw.Draw(big), width * SS / 2, height * SS / 2, unit * SS)
    return big.resize((width, height), Image.LANCZOS)


def main() -> None:
    # Icons: full-bleed square, mark at the icon.svg proportions (diamond = half the width), which sits
    # inside the maskable safe zone and lets iOS round the corners itself.
    for size, name in [(180, "apple-touch-icon.png"), (192, "icon-192.png"), (512, "icon-512.png")]:
        render(size, size, size / 192, background=(18, 18, 18)).save(PUBLIC / name, optimize=True)

    out = PUBLIC / "splash"
    out.mkdir(exist_ok=True)
    for w, h, dpr in SPLASH_DEVICES:
        unit = dpr  # 1 viewBox unit = 1 CSS px in the splash's 112px mark box
        render(w * dpr, h * dpr, unit).save(out / f"launch-{w * dpr}x{h * dpr}.png", optimize=True)


if __name__ == "__main__":
    main()
