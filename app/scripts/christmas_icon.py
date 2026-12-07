"""Draws the Christmas launcher icon (ADR 0033): the Balão wrapped as a gift.

Run from app/: python3 scripts/christmas_icon.py (needs Pillow). The geometry is
the Balão's from the Figma file (93 x 90.7: three round corners and a straight
one, two eyes) plus a gold ribbon between the eyes and a bow on top.
Writes assets/christmas/: icon-foreground.png and icon-monochrome.png (432 px,
Android adaptive layers), icon-legacy.png and icon-round.png (192 px, before Android 8).
"""
from PIL import Image, ImageDraw
import os

RIBBON, GOLD, PAPER = (200, 16, 46, 255), (226, 176, 74, 255), (255, 248, 236, 255)
SS = 4  # supersampling
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'christmas')


def cubic(p0, p1, p2, p3, n=24):
    pts = []
    for i in range(n + 1):
        t = i / n
        a, b, c, d = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3
        pts.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return pts


def loop(sign, s):
    f = lambda x, y: (sign * x * s, y * s)
    return cubic(f(0, 0), f(6, -16), f(28, -18), f(28, -4)) + cubic(f(28, -4), f(28, 8), f(10, 6), f(0, 0))


def gift(draw, ox, oy, k, body, ribbon, eyes, bow, cut_ribbon=False):
    """Balão at (ox, oy) in px, k px per unit; the bow's knot sits on the top edge."""
    r = 45.3375 * k
    x0, y0, x1, y1 = ox, oy, ox + 93 * k, oy + 90.675 * k
    draw.rounded_rectangle((x0, y0, x1, y1), r, fill=body)
    # the small corner: the bottom-left quarter, nearly square
    draw.rounded_rectangle((x0, y1 - r, x0 + r + k, y1), 4.07 * k, fill=body)
    rw = 11 * k
    rx = ox + (93 * k - rw) / 2
    draw.rectangle((rx, y0, rx + rw, y1), fill=ribbon)
    for ex in (36.0375, 59.2875):
        draw.rounded_rectangle((ox + ex * k, oy + 31.3875 * k, ox + (ex + 8.71875) * k, oy + 55.8 * k), 4.36 * k, fill=eyes)
    s = k * 0.84
    cx, cy = ox + 46.5 * k, oy + 1 * k
    for sign in (-1, 1):
        draw.polygon([(cx + x, cy + y) for x, y in loop(sign, s)], fill=bow)
        draw.polygon([(cx + sign * 2 * s, cy + 2 * s), (cx + sign * 14 * s, cy + 22 * s), (cx + sign * 6 * s, cy + 20 * s), (cx, cy + 4 * s)], fill=bow)
    draw.ellipse((cx - 5 * s, cy - 6 * s, cx + 5 * s, cy + 4 * s), fill=bow)


def layer(size, width_frac, mono=False, bg=None, shape=None):
    n = size * SS
    img = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if bg:
        if shape == 'round':
            d.ellipse((0, 0, n - 1, n - 1), fill=bg)
        else:
            d.rounded_rectangle((0, 0, n - 1, n - 1), n * 0.3, fill=bg)
    k = n * width_frac / 93
    ox, oy = (n - 93 * k) / 2, (n - 90.675 * k) / 2 + n * 0.05
    if mono:
        white, clear = (255, 255, 255, 255), (0, 0, 0, 0)
        gift(d, ox, oy, k, white, clear, clear, white)
    else:
        gift(d, ox, oy, k, PAPER, GOLD, RIBBON, GOLD)
    return img.resize((size, size), Image.LANCZOS)


os.makedirs(OUT, exist_ok=True)
layer(432, 0.39).save(os.path.join(OUT, 'icon-foreground.png'))
layer(432, 0.39, mono=True).save(os.path.join(OUT, 'icon-monochrome.png'))
layer(192, 0.58, bg=RIBBON).save(os.path.join(OUT, 'icon-legacy.png'))
layer(192, 0.58, bg=RIBBON, shape='round').save(os.path.join(OUT, 'icon-round.png'))
