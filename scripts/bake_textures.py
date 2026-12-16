"""Bakes every non-car texture used by the game. All art is generated here, nothing is sourced.

    pip install numpy scipy pillow cairocffi opencv-python-headless
    python3 scripts/bake_textures.py public/assets/textures
"""
import math, os, sys
import cairocffi as cairo
import cv2
import numpy as np
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else "public/assets/textures"
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(11)


# ---------------------------------------------------------------- helpers
def spectral(n, beta, lo=1, hi=None, seed=0, aniso=(1, 1)):
    """Tileable noise with a power-law spectrum, normalised to 0..1."""
    r = np.random.default_rng(seed)
    f = np.fft.fftfreq(n) * n
    fx, fy = np.meshgrid(f * aniso[0], f * aniso[1])
    k = np.hypot(fx, fy)
    amp = np.zeros_like(k)
    m = (k >= lo) & (k <= (hi or n / 2))
    amp[m] = k[m] ** (-beta)
    spec = amp * np.exp(2j * np.pi * r.random((n, n)))
    v = np.real(np.fft.ifft2(spec))
    lo_, hi_ = np.percentile(v, [0.5, 99.5])
    return np.clip((v - lo_) / (hi_ - lo_), 0, 1).astype(np.float32)


def save_grey(name, a, q=88):
    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(f"{OUT}/{name}.webp", quality=q, method=6)


def save_rgb(name, a, q=86):
    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(f"{OUT}/{name}.webp", quality=q, method=6)


def centre(a, mean=0.5, contrast=1.0):
    return np.clip((a - a.mean()) * contrast + mean, 0, 1)


def normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * 0.5 + 0.5


def surface(w, h):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h)
    return s, cairo.Context(s)


def to_rgba(s):
    w, h = s.get_width(), s.get_height()
    a = np.frombuffer(bytes(s.get_data()), np.uint8).reshape(h, w, 4).astype(np.float32) / 255
    al = a[..., 3:4]
    rgb = np.where(al > 0, a[..., 2::-1] / np.maximum(al, 1e-4), 0)
    return np.dstack([rgb, al])


def bleed(img, it=10):
    """Push colour out under transparent texels so mip-maps never pick up dark fringes."""
    rgb, a = img[..., :3].copy(), img[..., 3].copy()
    mean = (rgb * a[..., None]).sum((0, 1)) / max(a.sum(), 1)
    out = rgb * a[..., None]
    wsum = a.copy()
    for r in (3, 9, 27, 81):
        b = cv2.blur(rgb * a[..., None], (r, r))
        w = cv2.blur(a, (r, r))
        fill = (wsum < 0.5) & (w > 0.002)
        rgb[fill] = b[fill] / w[fill][:, None]
        wsum[fill] = 1
    rgb[wsum < 0.5] = mean
    return np.dstack([rgb, img[..., 3]])


# ---------------------------------------------------------------- ground detail (greyscale, mean 0.5)
def blades_layer(n, count, lmin, lmax, seed, width=1.5):
    s, c = surface(n, n)
    c.set_source_rgb(0.30, 0.30, 0.30); c.paint()
    r = np.random.default_rng(seed)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    for i in range(count):
        x, y = r.random(2) * n
        a = r.random() * math.tau
        L = r.uniform(lmin, lmax)
        t = i / count
        v = 0.20 + 0.55 * t + r.uniform(-0.16, 0.16)
        bend = r.uniform(-0.6, 0.6)
        c.set_source_rgba(v, v, v, 0.9)
        c.set_line_width(r.uniform(0.7, 1.3) * width)
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                if -lmax < x + ox < n + lmax and -lmax < y + oy < n + lmax:
                    c.move_to(x + ox, y + oy)
                    mx, my = x + ox + math.cos(a) * L * .5, y + oy + math.sin(a) * L * .5
                    ex, ey = mx + math.cos(a + bend) * L * .5, my + math.sin(a + bend) * L * .5
                    c.curve_to(mx, my, mx, my, ex, ey)
                    c.stroke()
    return to_rgba(s)[..., 0]


N = 1024
g = blades_layer(N, 26000, 16, 46, 1)
g = centre(g * 0.8 + spectral(N, 1.2, 2, 40, 2) * 0.35, 0.5, 1.15)
save_grey("ground_grass", g, 80)

rock = np.zeros((N, N), np.float32)
for o, (lo, b) in enumerate([(2, 1.5), (4, 1.3)]):
    v = spectral(N, b, lo, 300, 20 + o)
    rock += 1 - np.abs(v * 2 - 1) ** 0.7
cr = spectral(N, 1.4, 3, 120, 25)
cracks = np.clip(np.abs(cr - 0.5) * 22, 0, 1) ** 0.5
rock = centre((rock / 2) * 0.6 + spectral(N, 0.9, 8, 512, 24) * 0.4, 0.5, 1.2) * (0.62 + 0.38 * cracks)
save_grey("ground_rock", centre(rock, 0.5, 1.1), 80)

yy, xx = np.mgrid[0:N, 0:N] / N
w = spectral(N, 1.8, 1, 12, 31)
rip = np.sin((yy * 34 + (w - .5) * 5.0) * math.tau) * 0.5 + 0.5
sand = centre(rip ** 1.4 * 0.35 + spectral(N, 0.25, 30, 512, 32) * 0.4 + w * 0.3, 0.5, 0.9)
save_grey("ground_sand", sand, 80)


def litter_layer(n, count, seed):
    s, c = surface(n, n)
    c.set_source_rgb(0.26, 0.26, 0.26); c.paint()
    r = np.random.default_rng(seed)
    for i in range(count):
        x, y = r.random(2) * n
        a, L = r.random() * math.tau, r.uniform(9, 24)
        v = np.clip(0.22 + 0.5 * (i / count) + r.uniform(-.18, .22), 0, 1)
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                if -30 < x + ox < n + 30 and -30 < y + oy < n + 30:
                    c.save(); c.translate(x + ox, y + oy); c.rotate(a); c.scale(1, r.uniform(.5, .6))
                    c.move_to(-L / 2, 0); c.curve_to(-L / 4, -L * .55, L / 4, -L * .45, L / 2, 0)
                    c.curve_to(L / 4, L * .45, -L / 4, L * .55, -L / 2, 0)
                    c.set_source_rgba(v, v, v, 1); c.fill()
                    c.set_source_rgba(v * .6, v * .6, v * .6, .8); c.set_line_width(1)
                    c.move_to(-L / 2, 0); c.line_to(L / 2, 0); c.stroke(); c.restore()
    return to_rgba(s)[..., 0]


save_grey("ground_litter", centre(litter_layer(N, 11000, 41) * .8 + spectral(N, 1.1, 2, 30, 42) * .3, .5, 1.1), 80)

# ---------------------------------------------------------------- road
agg = spectral(N, 0.15, 60, 420, 50)
stones = cv2.GaussianBlur((rng.random((N, N)) > 0.93).astype(np.float32), (0, 0), 1.1, borderType=cv2.BORDER_REFLECT)
stones = np.clip(stones * 3.2, 0, 1)
asp = centre(agg * 0.35 + stones * 0.35 + spectral(N, 1.4, 1, 18, 51) * 0.3, 0.5, 1.0)
cr = spectral(N, 1.5, 2, 90, 52)
crack = 1 - np.clip(np.abs(cr - 0.5) * 60, 0, 1)
crack *= np.clip((spectral(N, 1.6, 1, 6, 53) - 0.62) * 6, 0, 1)
asp = asp * (1 - 0.55 * crack)
save_grey("road_albedo", asp, 88)
save_rgb("road_normal", normal_map(agg * 0.35 + stones * 0.5 - crack * 0.5, 2.6), 90)

# ---------------------------------------------------------------- dry stone wall (2 m x 1 m)
W, H = 1024, 512
s, c = surface(W, H)
c.set_source_rgb(0.07, 0.065, 0.06); c.paint()
hs, hc = surface(W, H)
hc.set_source_rgb(0, 0, 0); hc.paint()
r = np.random.default_rng(7)
y = 4.0
rows = []
while y < H - 10:
    hgt = r.uniform(26, 52)
    if y + hgt > H - 4: hgt = H - 2 - y
    rows.append((y, hgt)); y += hgt + 3
for y, hgt in rows:
    x = r.uniform(-40, 0); x0 = x; first = True
    xs = []
    while x < W + x0:
        wd = r.uniform(44, 130)
        if x + wd > W + x0 - 30: wd = W + x0 - x
        xs.append((x, wd)); x += wd
    for x, wd in xs:
        base = r.uniform(.34, .62); warm = r.uniform(-.03, .07)
        jit = r.uniform(-3, 3, (8,))
        lift = r.uniform(.55, 1)
        for off in (0, W, -W):
            if x + off > W or x + wd + off < 0: continue
            for ctx, isH in ((c, 0), (hc, 1)):
                a, b, d, e = x + off + 2, y + 1, x + off + wd - 2, y + hgt - 1
                rr = min(12, hgt * .3)
                ctx.move_to(a + rr, b + jit[0]); ctx.curve_to((a + d) / 2, b + jit[1] - 2, (a + d) / 2, b + jit[2], d - rr, b + jit[3])
                ctx.curve_to(d, b + jit[3], d + jit[4] * .5, b + rr, d + jit[4] * .4, (b + e) / 2)
                ctx.curve_to(d, e - rr, d, e, d - rr, e + jit[5] * .4); ctx.line_to(a + rr, e + jit[6] * .4)
                ctx.curve_to(a, e, a, e - rr, a, (b + e) / 2); ctx.curve_to(a, b + rr, a, b, a + rr, b + jit[0]); ctx.close_path()
                if isH: ctx.set_source_rgb(lift, lift, lift)
                else: ctx.set_source_rgb(base + warm, base + warm * .5, base - warm * .6)
                ctx.fill()
wall = to_rgba(s)[..., :3]
wh = cv2.GaussianBlur(to_rgba(hs)[..., 0], (0, 0), 3.5)
n1 = np.tile(spectral(512, 1.0, 3, 256, 61), (1, 2)); n2 = np.tile(spectral(512, 1.6, 1, 10, 62), (1, 2))
wall = wall * (0.62 + 0.75 * n1)[..., None]
moss = np.clip((n2 - .6) * 5, 0, 1) * np.linspace(1, .35, H)[:, None]
wall = wall * (1 - .55 * moss[..., None]) + np.array([.21, .25, .10]) * (.55 * moss * (.5 + n1))[..., None]
save_rgb("wall_albedo", wall, 84)
save_rgb("wall_normal", normal_map(wh + n1 * .35, 3.2), 86)

# ---------------------------------------------------------------- bark: left half oak, right half birch
B = 512
fur = spectral(B, 1.1, 3, 200, 70, aniso=(1, 4.5))
oak = (1 - np.abs(fur * 2 - 1)) ** 1.4
oak = oak * .75 + spectral(B, .7, 10, 256, 71) * .35
ob = np.dstack([oak * .62 + .10, oak * .53 + .085, oak * .43 + .065])
bn = spectral(B, .8, 4, 256, 72, aniso=(3.2, 1))
bb = np.ones((B, B, 3), np.float32) * np.array([.80, .79, .75]) * (.82 + .26 * bn)[..., None]
s, c = surface(B, B)
r = np.random.default_rng(73)
for _ in range(95):
    x, y = r.random(2) * B; L = r.uniform(10, 70); t = r.uniform(1, 5)
    for ox in (-B, 0, B):
        c.move_to(x - L / 2 + ox, y); c.curve_to(x - L / 4 + ox, y - t, x + L / 4 + ox, y - t, x + L / 2 + ox, y)
        c.curve_to(x + L / 4 + ox, y + t, x - L / 4 + ox, y + t, x - L / 2 + ox, y)
        c.set_source_rgba(.10, .09, .08, r.uniform(.5, 1)); c.fill()
m = to_rgba(s); bb = bb * (1 - m[..., 3:4]) + m[..., :3] * m[..., 3:4]
save_rgb("bark", np.hstack([ob, bb]), 84)

# ---------------------------------------------------------------- foliage atlas, 4 x 2 cells of 512 (luminance, tinted in game)
C = 512
atlas = np.zeros((C * 2, C * 4, 4), np.float32)


def leaf(c, L, wid, lum, kind):
    warm = 1.04
    c.set_source_rgb(min(lum * warm, 1), lum, lum * .93)
    if kind == "oak":
        pts = [(0, 0), (.14, .20), (.24, .14), (.38, .44), (.50, .24), (.62, .46), (.74, .22), (.86, .26), (1, 0)]
        c.move_to(0, 0)
        for a, b in pts[1:]: c.line_to(a * L, -b * wid)
        for a, b in pts[-2::-1]: c.line_to(a * L, b * wid)
        c.set_line_join(cairo.LINE_JOIN_ROUND); c.set_line_width(L * .05); c.fill_preserve(); c.stroke()
    else:
        c.move_to(0, 0); c.curve_to(L * .25, -wid * .7, L * .65, -wid * .55, L, 0)
        c.curve_to(L * .65, wid * .55, L * .25, wid * .7, 0, 0); c.fill()
    c.set_source_rgba(lum * .62, lum * .62, lum * .55, .8); c.set_line_width(max(1, L * .03))
    c.move_to(0, 0); c.line_to(L * .95, 0); c.stroke()


def cluster(seed, n, Lr, wr, kind, spread=.40, droop=0.0, twig=True):
    s, c = surface(C, C)
    r = np.random.default_rng(seed)
    cx, cy = C / 2, C / 2
    if twig:
        c.set_source_rgb(.20, .17, .13)
        for _ in range(9):
            a = r.random() * math.tau
            c.set_line_width(r.uniform(2, 5)); c.move_to(cx, cy)
            R = r.uniform(.25, .42) * C
            c.curve_to(cx + math.cos(a) * R * .4, cy + math.sin(a) * R * .3, cx + math.cos(a + .3) * R * .7, cy + math.sin(a + .3) * R * .7,
                       cx + math.cos(a + .2) * R, cy + math.sin(a + .2) * R + droop * R)
            c.stroke()
    for i in range(n):
        t = i / n
        rad = math.sqrt(r.random()) * spread * C * (1.0 + .12 * math.sin(5 * r.random() * math.tau))
        a = r.random() * math.tau
        x, y = cx + math.cos(a) * rad, cy + math.sin(a) * rad * .95
        ori = a + r.uniform(-1.1, 1.1) if droop == 0 else math.pi / 2 + r.uniform(-.8, .8)
        lum = np.clip(.34 + .46 * t + r.uniform(-.13, .13) - .10 * (y / C - .5), .16, .98)
        c.save(); c.translate(x, y); c.rotate(ori); c.scale(1, r.uniform(.45, 1))
        L = r.uniform(*Lr); leaf(c, L, L * r.uniform(*wr), lum, kind); c.restore()
    return bleed(to_rgba(s))


def conifer(seed, dens, needle):
    """One bough, root at left-centre, tip at right."""
    s, c = surface(C, C); r = np.random.default_rng(seed)
    def needles(x, y, a, L, nL, v):
        n = int(L * dens)
        for i in range(n):
            t = i / n
            px, py = x + math.cos(a) * L * t, y + math.sin(a) * L * t + 6 * t * t
            for sgn in (-1, 1):
                b = a + sgn * r.uniform(.55, 1.05)
                l2 = nL * (1 - .45 * t) * r.uniform(.7, 1.1)
                lum = np.clip(v + r.uniform(-.14, .16) + .18 * t, .12, .95)
                c.set_source_rgb(lum, lum, lum * .97); c.set_line_width(r.uniform(1.8, 3.2))
                c.move_to(px, py); c.line_to(px + math.cos(b) * l2, py + math.sin(b) * l2); c.stroke()
        c.set_source_rgb(.22, .17, .12); c.set_line_width(2.4); c.move_to(x, y); c.line_to(x + math.cos(a) * L, y + math.sin(a) * L + 6); c.stroke()
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    cy = C / 2; Lm = C * .93
    subs = []
    for i in range(15):
        t = .05 + .86 * i / 15
        for sgn in (-1, 1):
            subs.append((t, sgn, C * .40 * math.sin(math.pi * min(1, .28 + t * .78)) * r.uniform(.78, 1.05)))
    r.shuffle(subs)
    for k, (t, sgn, L) in enumerate(subs):
        needles(10 + Lm * t, cy + 10 * t * t, sgn * r.uniform(.72, .95), L, needle, .30 + .22 * k / len(subs))
    needles(10, cy, 0, Lm, needle * 1.05, .52)
    c.set_source_rgb(.22, .17, .12); c.set_line_width(6); c.move_to(0, cy); c.line_to(Lm * .8, cy + 8); c.stroke()
    return bleed(to_rgba(s))


def fern(seed):
    s, c = surface(C, C); r = np.random.default_rng(seed)
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    for f in range(11):
        a0 = -math.pi / 2 + (f / 10 - .5) * 2.5 + r.uniform(-.1, .1)
        L = C * r.uniform(.52, .72); v = r.uniform(.42, .70); bend = (a0 + math.pi / 2) * .95
        for i in range(34):
            t = i / 34
            a = a0 + bend * t * .8
            px = C / 2 + sum(math.cos(a0 + bend * u * .8) for u in np.linspace(0, t, 6)) / 6 * L * t
            py = C * .97 + sum(math.sin(a0 + bend * u * .8) for u in np.linspace(0, t, 6)) / 6 * L * t
            l2 = C * .105 * math.sin(math.pi * min(1, .15 + t * .9)) + 4
            for sg in (-1, 1):
                lum = np.clip(v + r.uniform(-.1, .1) + t * .12, 0, 1)
                c.save(); c.translate(px, py); c.rotate(a + sg * 1.15); leaf(c, l2, l2 * .34, lum, "x"); c.restore()
    return bleed(to_rgba(s))


def drybush(seed):
    s, c = surface(C, C); r = np.random.default_rng(seed); c.set_line_cap(cairo.LINE_CAP_ROUND)
    def tw(x, y, a, L, w, d):
        ex, ey = x + math.cos(a) * L, y + math.sin(a) * L
        v = np.clip(.42 + d * .09 + r.uniform(-.08, .12), 0, 1); c.set_source_rgb(v, v * .95, v * .86); c.set_line_width(w)
        c.move_to(x, y); c.line_to(ex, ey); c.stroke()
        if d < 6:
            for _ in range(2 if d > 1 else 3): tw(ex, ey, a + r.uniform(-.65, .65), L * r.uniform(.66, .88), max(1.4, w * .68), d + 1)
    for k in range(9): tw(C / 2 + r.uniform(-14, 14), C * .97, -math.pi / 2 + (k / 8 - .5) * 1.7, C * .15, 6, 0)
    return bleed(to_rgba(s))


cells = [cluster(1, 230, (56, 92), (.72, .95), "oak", .30), cluster(2, 420, (26, 46), (.8, 1.05), "x", .36, .25),
         conifer(3, .16, 46), conifer(4, .12, 70),
         cluster(5, 520, (22, 42), (.75, 1.0), "x", .38), fern(6), drybush(7), cluster(8, 300, (40, 66), (.8, 1.1), "x", .33)]
for i, im in enumerate(cells):
    y, x = divmod(i, 4); atlas[y * C:(y + 1) * C, x * C:(x + 1) * C] = im
Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8)).save(f"{OUT}/foliage.webp", quality=86, alpha_quality=90, method=6, exact=True)

# ---------------------------------------------------------------- grass atlas, 4 cells of 512
G = 512
ga = np.zeros((G, G * 4, 4), np.float32)


def tuft(seed, n, hmin, hmax, w, heads=None, lean=.42):
    s, c = surface(G, G); r = np.random.default_rng(seed)
    for i in range(n):
        t = i / n
        x = G / 2 + r.normal(0, .14) * G; x = np.clip(x, 70, G - 70)
        h = r.uniform(hmin, hmax) * G * (1 - .5 * abs(x / G - .5)); ln = (x / G - .5) * .7 + r.uniform(-lean, lean) * .8
        tx, ty = x + ln * h * .7, G - h
        mx, my = x + ln * h * .12, G - h * .6
        ww = w * r.uniform(.7, 1.3); v = np.clip(.40 + .34 * t + r.uniform(-.12, .12), 0, 1)
        g = cairo.LinearGradient(0, G, 0, ty); g.add_color_stop_rgb(0, v * .42, v * .42, v * .40); g.add_color_stop_rgb(.45, v * .85, v * .85, v * .8); g.add_color_stop_rgb(1, min(1, v * 1.22), min(1, v * 1.2), v * 1.02)
        c.set_source(g)
        c.move_to(x - ww, G); c.curve_to(mx - ww, my, mx - ww * .6, my, tx, ty); c.curve_to(mx + ww * .6, my, mx + ww, my, x + ww, G); c.close_path(); c.fill()
        if heads == "seed" and r.random() < .35:
            c.save(); c.translate(tx, ty); c.rotate(math.atan2(ty - my, tx - mx)); c.set_source_rgb(.80, .77, .62); c.scale(1, .2); c.arc(-6, 0, 22, 0, math.tau); c.restore(); c.fill()
    if heads in ("umbel", "dots"):
        for _ in range(8 if heads == "umbel" else 17):
            x = G / 2 + r.uniform(-.30, .30) * G; h = r.uniform(.55, .93) * G; tx = x + r.uniform(-30, 30); ty = G - h
            c.set_source_rgb(.42, .44, .34); c.set_line_width(3.2); c.move_to((x + G / 2) / 2, G); c.curve_to(x, G - h * .5, tx, ty + 60, tx, ty); c.stroke()
            for _ in range(42 if heads == "umbel" else 9):
                a, q = r.random() * math.tau, math.sqrt(r.random()) * (38 if heads == "umbel" else 11)
                c.set_source_rgb(1, 1, 1 if heads == "umbel" else .98); c.arc(tx + math.cos(a) * q, ty + math.sin(a) * q * .42, r.uniform(2.6, 5.4), 0, math.tau); c.fill()
    return bleed(to_rgba(s))


for i, im in enumerate([tuft(1, 120, .45, .92, 6.5), tuft(2, 90, .55, .97, 4.8, "seed", .5), tuft(3, 60, .3, .6, 6, "umbel"), tuft(4, 70, .3, .62, 6, "dots")]):
    ga[:, i * G:(i + 1) * G] = im
Image.fromarray((np.clip(ga, 0, 1) * 255).astype(np.uint8)).save(f"{OUT}/grass.webp", quality=86, alpha_quality=90, method=6, exact=True)
print({f: os.path.getsize(f"{OUT}/{f}") // 1024 for f in sorted(os.listdir(OUT))})
