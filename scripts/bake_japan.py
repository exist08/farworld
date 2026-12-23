"""Bakes the leaf and blossom cards for Japan's trees. All art is generated here, nothing is sourced.

    python3 scripts/bake_japan.py public/assets/textures

Cells (4 x 2 of 512, luminance tinted in game): 0 cherry blossom, 1 weeping cherry strands, 2 bamboo leaves,
3 black pine pad, 4 cedar spray, 5 maple leaves, 6 bamboo grass, 7 small clipped leaves.
"""
import math, os, sys
import cairocffi as cairo
import cv2
import numpy as np
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else "public/assets/textures"
C = 512


def surface(w, h):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h)
    return s, cairo.Context(s)


def to_rgba(s):
    w, h = s.get_width(), s.get_height()
    a = np.frombuffer(bytes(s.get_data()), np.uint8).reshape(h, w, 4).astype(np.float32) / 255
    al = a[..., 3:4]
    rgb = np.where(al > 0, a[..., 2::-1] / np.maximum(al, 1e-4), 0)
    return np.dstack([rgb, al])


def bleed(img):
    rgb, a = img[..., :3].copy(), img[..., 3].copy()
    mean = (rgb * a[..., None]).sum((0, 1)) / max(a.sum(), 1)
    wsum = a.copy()
    for r in (3, 9, 27, 81):
        b = cv2.blur(rgb * a[..., None], (r, r))
        w = cv2.blur(a, (r, r))
        fill = (wsum < 0.5) & (w > 0.002)
        rgb[fill] = b[fill] / w[fill][:, None]
        wsum[fill] = 1
    rgb[wsum < 0.5] = mean
    return np.dstack([rgb, a])


def grey(c, v, a=1.0):
    c.set_source_rgba(v, v, v * 0.97, a)


def flower(c, x, y, R, lum, r):
    """five notched petals and a darker eye"""
    rot = r.random() * math.tau
    for k in range(5):
        a = rot + k * math.tau / 5
        c.save(); c.translate(x, y); c.rotate(a)
        grey(c, np.clip(lum + r.uniform(-.06, .06), 0, 1))
        c.move_to(0, 0)
        c.curve_to(R * .35, -R * .55, R * .95, -R * .45, R, -R * .08)
        c.line_to(R * .82, 0)
        c.line_to(R, R * .08)
        c.curve_to(R * .95, R * .45, R * .35, R * .55, 0, 0)
        c.fill(); c.restore()
    grey(c, lum * .55)
    c.arc(x, y, R * .22, 0, math.tau); c.fill()


def blossom(seed):
    s, c = surface(C, C); r = np.random.default_rng(seed)
    cx = cy = C / 2
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    grey(c, .12)
    for _ in range(7):
        a = r.random() * math.tau
        c.set_line_width(r.uniform(2.5, 5)); c.move_to(cx, cy)
        R = r.uniform(.22, .4) * C
        c.curve_to(cx + math.cos(a) * R * .4, cy + math.sin(a) * R * .4, cx + math.cos(a + .3) * R * .7, cy + math.sin(a + .3) * R * .7, cx + math.cos(a + .2) * R, cy + math.sin(a + .2) * R)
        c.stroke()
    # clumps of flowers along the twigs, dense in the middle
    for k in range(62):
        a = r.random() * math.tau
        d = math.sqrt(r.random()) * .36 * C
        gx, gy = cx + math.cos(a) * d, cy + math.sin(a) * d
        for _ in range(int(r.integers(8, 16))):
            fx = gx + r.normal(0, 16); fy = gy + r.normal(0, 16)
            lum = np.clip(.62 + .34 * r.random() - .1 * ((fy - cy) / C), .4, .99)
            flower(c, fx, fy, r.uniform(9, 15), lum, r)
    return bleed(to_rgba(s))


def strands(seed):
    """hanging chains of blossom for the weeping cherry"""
    s, c = surface(C, C); r = np.random.default_rng(seed)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    for k in range(17):
        x0 = C * (.08 + .84 * k / 16) + r.uniform(-10, 10)
        y = 6.0
        sway = r.uniform(-24, 24)
        grey(c, .16); c.set_line_width(2.2)
        c.move_to(x0, 0); c.curve_to(x0 + sway * .3, C * .3, x0 + sway, C * .6, x0 + sway * 1.2, C * r.uniform(.8, .98)); c.stroke()
        L = C * r.uniform(.78, .97)
        while y < L:
            t = y / C
            x = x0 + sway * (1.2 * t * t + .4 * t)
            lum = np.clip(.6 + .35 * r.random() - .12 * t, .35, .98)
            flower(c, x + r.uniform(-7, 7), y, r.uniform(6, 10) * (1 - .3 * t), lum, r)
            y += r.uniform(7, 12)
    return bleed(to_rgba(s))


def lance(c, L, w, lum):
    grey(c, lum)
    c.move_to(0, 0); c.curve_to(L * .2, -w, L * .6, -w * .8, L, 0); c.curve_to(L * .6, w * .8, L * .2, w, 0, 0); c.fill()
    grey(c, lum * .65, .8); c.set_line_width(1.2); c.move_to(0, 0); c.line_to(L * .9, 0); c.stroke()


def bamboo_leaves(seed):
    s, c = surface(C, C); r = np.random.default_rng(seed)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    for k in range(9):
        a = -math.pi / 2 + (k / 8 - .5) * 2.6
        x, y = C / 2, C * .55
        ex, ey = x + math.cos(a) * C * .38, y + math.sin(a) * C * .3 + C * .12
        grey(c, .3); c.set_line_width(2.5); c.move_to(x, y); c.line_to(ex, ey); c.stroke()
        for q in range(7):
            t = .25 + .75 * q / 6
            px, py = x + (ex - x) * t, y + (ey - y) * t
            for sg in (-1, 1):
                b = a + sg * r.uniform(.5, 1.1) + .5
                L = r.uniform(70, 110)
                c.save(); c.translate(px, py); c.rotate(b); lance(c, L, L * r.uniform(.11, .15), np.clip(.4 + .5 * r.random(), 0, 1)); c.restore()
    return bleed(to_rgba(s))


def pine_pad(seed):
    """a flat cloud of needle tufts, as on a trained black pine"""
    s, c = surface(C, C); r = np.random.default_rng(seed)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    for k in range(150):
        a = r.random() * math.tau
        d = math.sqrt(r.random())
        x = C / 2 + math.cos(a) * d * C * .42
        y = C / 2 + math.sin(a) * d * C * .3
        n = int(r.integers(10, 18))
        v = np.clip(.3 + .5 * (1 - d) * r.uniform(.7, 1.2) - .15 * (y / C - .5), .12, .9)
        for q in range(n):
            b = (q / n) * math.tau + r.uniform(-.2, .2)
            L = r.uniform(22, 36)
            grey(c, np.clip(v + r.uniform(-.1, .1), 0, 1)); c.set_line_width(r.uniform(1.6, 2.6))
            c.move_to(x, y); c.line_to(x + math.cos(b) * L, y + math.sin(b) * L * .7); c.stroke()
    return bleed(to_rgba(s))


def cedar(seed):
    s, c = surface(C, C); r = np.random.default_rng(seed)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    cy = C / 2
    def frond(x, y, a, L, v, depth):
        ex, ey = x + math.cos(a) * L, y + math.sin(a) * L
        n = int(L / 5)
        for i in range(n):
            t = i / n
            px, py = x + (ex - x) * t, y + (ey - y) * t
            for sg in (-1, 1):
                b = a + sg * .7
                l2 = 10 * (1 - .4 * t)
                grey(c, np.clip(v + r.uniform(-.12, .12) + .15 * t, 0, 1)); c.set_line_width(3.2)
                c.move_to(px, py); c.line_to(px + math.cos(b) * l2, py + math.sin(b) * l2); c.stroke()
        if depth < 2:
            for i in range(5):
                t = .2 + .7 * i / 4
                for sg in (-1, 1):
                    frond(x + (ex - x) * t, y + (ey - y) * t, a + sg * r.uniform(.6, .9), L * (.45 - .25 * t) * r.uniform(.8, 1.1), v + .06, depth + 1)
    frond(8, cy, 0, C * .9, .3, 0)
    return bleed(to_rgba(s))


def palmate(c, R, lum, lobes=7):
    grey(c, lum)
    c.move_to(0, 0)
    for k in range(lobes):
        a0 = -math.pi * .85 + (k / (lobes - 1)) * math.pi * 1.7
        L = R * (1 - .35 * abs(k - (lobes - 1) / 2) / ((lobes - 1) / 2))
        c.line_to(math.cos(a0 - .16) * L * .45, math.sin(a0 - .16) * L * .45)
        c.line_to(math.cos(a0) * L, math.sin(a0) * L)
        c.line_to(math.cos(a0 + .16) * L * .45, math.sin(a0 + .16) * L * .45)
    c.close_path(); c.fill()


def maple(seed):
    s, c = surface(C, C); r = np.random.default_rng(seed)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    grey(c, .14)
    for _ in range(8):
        a = r.random() * math.tau
        c.set_line_width(r.uniform(1.6, 3)); c.move_to(C / 2, C / 2); c.line_to(C / 2 + math.cos(a) * C * .36, C / 2 + math.sin(a) * C * .36); c.stroke()
    for i in range(340):
        t = i / 340
        d = math.sqrt(r.random()) * .38 * C
        a = r.random() * math.tau
        x, y = C / 2 + math.cos(a) * d, C / 2 + math.sin(a) * d
        c.save(); c.translate(x, y); c.rotate(r.random() * math.tau); c.scale(1, r.uniform(.6, 1))
        palmate(c, r.uniform(16, 26), np.clip(.32 + .5 * t + r.uniform(-.12, .12), .15, .98)); c.restore()
    return bleed(to_rgba(s))


def sasa(seed):
    s, c = surface(C, C); r = np.random.default_rng(seed)
    for k in range(26):
        a0 = -math.pi / 2 + (k / 25 - .5) * 2.4 + r.uniform(-.1, .1)
        L = C * r.uniform(.25, .42)
        x, y = C / 2 + r.uniform(-50, 50), C * .99
        c.save(); c.translate(x + math.cos(a0) * L * .5, y + math.sin(a0) * L * .5); c.rotate(a0 + r.uniform(-.3, .3))
        lance(c, L * .8, L * .1, np.clip(.4 + .45 * r.random(), 0, 1)); c.restore()
    return bleed(to_rgba(s))


def clipped(seed):
    s, c = surface(C, C); r = np.random.default_rng(seed)
    for i in range(900):
        t = i / 900
        d = math.sqrt(r.random()) * .45 * C
        a = r.random() * math.tau
        x, y = C / 2 + math.cos(a) * d, C / 2 + math.sin(a) * d * .9
        c.save(); c.translate(x, y); c.rotate(r.random() * math.tau)
        L = r.uniform(14, 24)
        lance(c, L, L * .4, np.clip(.3 + .55 * t + r.uniform(-.1, .1), .1, .97)); c.restore()
    return bleed(to_rgba(s))


cells = [blossom(11), strands(12), bamboo_leaves(13), pine_pad(14), cedar(15), maple(16), sasa(17), clipped(18)]
atlas = np.zeros((C * 2, C * 4, 4), np.float32)
for i, im in enumerate(cells):
    y, x = divmod(i, 4)
    atlas[y * C:(y + 1) * C, x * C:(x + 1) * C] = im
Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8)).save(f"{OUT}/blossom.webp", quality=86, alpha_quality=90, method=6, exact=True)
print("blossom.webp", os.path.getsize(f"{OUT}/blossom.webp") // 1024, "KB")
