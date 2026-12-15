"""Makes every Kairos icon from brand/kairos-logo.svg (the owner's serpent-in-triangle mark, traced to one path).

    python scripts/make-kairos-icons.py        (from app/host; needs Pillow)

Writes the interface's logos and favicons (public/) and the desktop app's icons (../desktop/src-tauri/icons/).
"""
import os
import re

from PIL import Image, ImageChops, ImageDraw

HOST = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(HOST, "public")
DESKTOP = os.path.join(os.path.dirname(HOST), "desktop", "src-tauri", "icons")
GOLD, OBSIDIAN, WHITE, INK = "#f3bf41", "#0c0d12", "#ffffff", "#16171c"

PATH = re.search(r' d="([^"]+)"', open(os.path.join(HOST, "brand", "kairos-logo.svg"), encoding="utf-8").read()).group(1)
LOOPS = [[tuple(map(float, p.split())) for p in re.split("L", part)] for part in PATH.replace("M", "").split("Z") if part]


def mask(size, pad=0.0):
    """The mark as an anti-aliased alpha mask, `pad` of the size left free on every side."""
    ss = 8 if size <= 256 else 4
    big, k, off = size * ss, size * ss * (1 - 2 * pad) / 48, size * ss * pad
    out = Image.new("1", (big, big), 0)
    for loop in LOOPS:                              # even-odd: holes cancel out
        one = Image.new("1", (big, big), 0)
        ImageDraw.Draw(one).polygon([(x * k + off, y * k + off) for x, y in loop], fill=1)
        out = ImageChops.logical_xor(out, one)
    return out.convert("L").resize((size, size), Image.LANCZOS)


def bare(size):
    """Gold on nothing: favicons and other places that bring their own background."""
    image = Image.new("RGBA", (size, size), GOLD)
    image.putalpha(mask(size))
    return image


def tile(size, round_=True):
    """Gold on an obsidian tile: the app icon."""
    ss = 4
    shape = Image.new("L", (size * ss, size * ss), 0 if round_ else 255)
    if round_:
        ImageDraw.Draw(shape).rounded_rectangle((0, 0, size * ss - 1, size * ss - 1), radius=size * ss * 0.22, fill=255)
    image = Image.new("RGBA", (size, size), OBSIDIAN)
    image.paste(Image.new("RGBA", (size, size), GOLD), (0, 0), mask(size, 0.10 if size >= 48 else 0.04))
    image.putalpha(shape.resize((size, size), Image.LANCZOS))
    return image


def svg(name, width, body):
    with open(os.path.join(PUBLIC, name), "w", encoding="utf-8", newline="\n") as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="48" viewBox="0 0 {width} 48" role="img">{body}</svg>\n')


def main():
    mark = f'<path fill="{GOLD}" fill-rule="evenodd" d="{PATH}"/>'
    for theme, ink in (("light", INK), ("dark", WHITE)):
        svg(f"brand/kairos-mark-{theme}.svg", 48, mark)
        svg(f"brand/kairos-lockup-{theme}.svg", 182, mark + '<text x="58" y="34.5" font-family="Segoe UI Variable Display, Segoe UI, system-ui, sans-serif" '
            f'font-size="30" font-weight="600" letter-spacing=".2" fill="{ink}">Kairos</text>')
    svg("favicon.svg", 48, mark)
    for size in (16, 32, 48):
        for name in (f"favicon-{size}.png", f"favicon-dark-{size}.png"):
            bare(size).save(os.path.join(PUBLIC, name))
    tile(180, round_=False).convert("RGB").save(os.path.join(PUBLIC, "apple-touch-icon.png"))
    tile(192).save(os.path.join(PUBLIC, "icon-192.png"))
    tile(512).save(os.path.join(PUBLIC, "icon-512.png"))

    done = []
    for name in sorted(os.listdir(DESKTOP)):
        path = os.path.join(DESKTOP, name)
        if name.endswith(".png"):
            with Image.open(path) as old:
                size = old.size[0]
            tile(size).save(path)
            done.append(name)
    sizes = (16, 20, 24, 32, 40, 48, 64, 128, 256)
    frames = [tile(s) for s in sizes]
    frames[-1].save(os.path.join(DESKTOP, "icon.ico"), sizes=[(s, s) for s in sizes], append_images=frames[:-1])
    if os.path.exists(os.path.join(DESKTOP, "icon.icns")):
        tile(1024).save(os.path.join(DESKTOP, "icon.icns"))
    print(f"made the interface logos and favicons, {len(done)} desktop PNGs and icon.ico ({len(sizes)} sizes)")


if __name__ == "__main__":
    main()
