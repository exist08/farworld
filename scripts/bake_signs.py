"""Bakes the sign atlas for Japan: shop boards, road signs and pictograms, all drawn here.

    python3 scripts/bake_signs.py public/assets/textures

Text is set in Noto Sans CJK and Noto Serif CJK (SIL Open Font License). Every sign says something real.
Layout matches signUV() in src/game/Structures.ts: 2048 x 2048, horizontal boards 512 x 128 in the lower half
of the image, upright boards 128 x 512 above them, and 128 px squares for small road signs top right.
"""
import os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else "public/assets/textures"
FONTS = "/usr/share/fonts/opentype/noto/"
W = H = 2048
atlas = Image.new("RGB", (W, H), (20, 20, 22))


def font(size, serif=False, weight="Black"):
    return ImageFont.truetype(FONTS + ("NotoSerifCJK-" if serif else "NotoSansCJK-") + weight + ".ttc", size, index=0)


def hcell(n):
    """top-left pixel of horizontal board n, in image coordinates (row 0 at the top)"""
    return (n % 4) * 512, H - (n // 4 + 1) * 128


def vcell(n):
    c = n - 32
    return (c % 16) * 128, H - (1024 + (c // 16 + 1) * 512)


def scell(n):
    c = n - 100
    return 1536 + (c % 4) * 128, 512 - (c // 4 + 1) * 128


def glow_text(img, xy, text, f, fill, glow, anchor="mm", stroke=0, stroke_fill=None):
    """neon: the letters, a soft halo of the same colour behind them"""
    halo = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(halo).text(xy, text, font=f, fill=glow + (150,), anchor=anchor, stroke_width=stroke + 2, stroke_fill=glow + (150,))
    halo = halo.filter(ImageFilter.GaussianBlur(5))
    img.alpha_composite(halo)
    ImageDraw.Draw(img).text(xy, text, font=f, fill=fill + (255,), anchor=anchor, stroke_width=stroke, stroke_fill=(stroke_fill or fill) + (255,))


def fit(text, w, h, serif=False, start=200):
    s = start
    while s > 8:
        f = font(s, serif)
        b = f.getbbox(text, anchor="mm")
        if b[2] - b[0] <= w and b[3] - b[1] <= h:
            return f
        s -= 2
    return font(8, serif)


def board(text, bg, fg, style="box", serif=False, sub=None, w=1040, h=250):
    """a horizontal shop board drawn at its real shape, later squeezed into its cell"""
    im = Image.new("RGBA", (w, h), bg + (255,))
    d = ImageDraw.Draw(im)
    if style == "neon":
        d.rectangle([4, 4, w - 5, h - 5], outline=fg, width=6)
        glow_text(im, (w / 2, h / 2 - (18 if sub else 0)), text, fit(text, w * 0.86, h * (0.56 if sub else 0.7), serif), fg, fg)
    else:
        d.rectangle([10, 10, w - 11, h - 11], outline=tuple(int(c * 0.7) for c in fg), width=4)
        d.text((w / 2, h / 2 - (18 if sub else 0)), text, font=fit(text, w * 0.86, h * (0.56 if sub else 0.7), serif), fill=fg, anchor="mm")
    if sub:
        d.text((w / 2, h * 0.8), sub, font=font(34, False, "Bold"), fill=fg, anchor="mm")
    return im


def upright(text, bg, fg, style="box", serif=False):
    """a vertical sign: characters stacked top to bottom, the long-vowel bar turned upright"""
    w, h = 180, 880
    im = Image.new("RGBA", (w, h), bg + (255,))
    d = ImageDraw.Draw(im)
    n = len(text)
    step = min(150, (h - 60) / n)
    f = font(int(step * 0.86), serif)
    y0 = h / 2 - step * (n - 1) / 2
    if style == "neon":
        d.rectangle([5, 5, w - 6, h - 6], outline=fg, width=6)
    else:
        d.rectangle([8, 8, w - 9, h - 9], outline=tuple(int(c * 0.75) for c in fg), width=5)
    for i, ch in enumerate(text):
        y = y0 + i * step
        if ch == "ー":
            d.rectangle([w / 2 - 6, y - step * 0.36, w / 2 + 6, y + step * 0.36], fill=fg)
            continue
        if style == "neon":
            glow_text(im, (w / 2, y), ch, f, fg, fg)
        else:
            d.text((w / 2, y), ch, font=f, fill=fg, anchor="mm")
    return im


def place(im, xy, size):
    atlas.paste(im.convert("RGB").resize(size, Image.LANCZOS), xy)


RED, WHITE, BLACK, YELLOW = (196, 30, 36), (246, 244, 236), (20, 20, 22), (255, 214, 40)
NAVY, GREEN, ORANGE, PINK = (24, 44, 96), (28, 120, 70), (232, 112, 28), (236, 92, 150)
CREAM, BROWN, PURPLE, CYAN = (240, 228, 196), (92, 56, 30), (92, 40, 140), (60, 210, 250)

# shop boards over the shop fronts, 0..19
shops = [
    ("ラーメン", RED, WHITE, "box", False, None),
    ("居酒屋", BLACK, (255, 170, 60), "neon", True, None),
    ("寿司", WHITE, BLACK, "box", True, None),
    ("カラオケ", PURPLE, YELLOW, "neon", False, None),
    ("焼肉", BLACK, ORANGE, "neon", False, None),
    ("喫茶店", BROWN, CREAM, "box", True, None),
    ("本屋", NAVY, WHITE, "box", False, None),
    ("薬局", GREEN, WHITE, "box", False, "くすり"),
    ("うどん・そば", (30, 40, 80), WHITE, "box", True, None),
    ("中華料理", RED, YELLOW, "box", False, None),
    ("焼き鳥", BLACK, (255, 80, 60), "neon", True, None),
    ("定食屋", CREAM, BLACK, "box", True, None),
    ("カフェ", WHITE, BROWN, "box", False, None),
    ("花屋", PINK, WHITE, "box", False, None),
    ("パン屋", ORANGE, WHITE, "box", False, None),
    ("ゲームセンター", (20, 24, 60), (255, 90, 200), "neon", False, None),
    ("天ぷら", NAVY, YELLOW, "box", True, None),
    ("古本", WHITE, GREEN, "box", True, None),
    ("銭湯", (30, 60, 110), WHITE, "box", True, "ゆ"),
    ("餃子", YELLOW, RED, "box", False, None),
]
for n, (t, bg, fg, st, serif, sub) in enumerate(shops):
    place(board(t, bg, fg, st, serif, sub), hcell(n), (512, 128))

# blue direction signs, 20..25: drawn at 2:1, the board's real shape
BLUE = (16, 70, 150)


def guide(lines):
    im = Image.new("RGBA", (1024, 512), BLUE + (255,))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([8, 8, 1015, 503], 26, outline=WHITE, width=10)
    for k, (arrow, ja, en, km) in enumerate(lines):
        y = 150 + k * 210 if len(lines) == 2 else 256
        if arrow == "up":
            d.polygon([(110, y - 78), (60, y - 10), (92, y - 10), (92, y + 70), (128, y + 70), (128, y - 10), (160, y - 10)], fill=WHITE)
        elif arrow == "left":
            d.polygon([(52, y), (118, y - 52), (118, y - 20), (170, y - 20), (170, y + 20), (118, y + 20), (118, y + 52)], fill=WHITE)
        else:
            d.polygon([(170, y), (104, y - 52), (104, y - 20), (52, y - 20), (52, y + 20), (104, y + 20), (104, y + 52)], fill=WHITE)
        d.text((210, y - 22), ja, font=font(108 if len(lines) == 1 else 92, False, "Bold"), fill=WHITE, anchor="lm")
        d.text((214, y + 62), en, font=font(46, False, "Medium"), fill=WHITE, anchor="lm")
        if km:
            d.text((990, y + 10), km, font=font(70, False, "Bold"), fill=WHITE, anchor="rm")
    return im


guides = [
    [("left", "京都", "Kyoto", ""), ("up", "嵐山", "Arashiyama", "6km")],
    [("up", "富士吉田", "Fujiyoshida", "12km")],
    [("up", "河口湖", "Lake Kawaguchi", "8km")],
    [("up", "東京", "Tokyo", "46km"), ("right", "八王子", "Hachioji", "")],
    [("up", "奈良", "Nara", "32km"), ("left", "宇治", "Uji", "")],
    [("up", "箱根", "Hakone", "18km")],
]
for k, g in enumerate(guides):
    place(guide(g), hcell(20 + k), (512, 128))

# the convenience store's fascia, 26: drawn at its real 7.4:1 shape
im = Image.new("RGBA", (1480, 200), WHITE + (255,))
d = ImageDraw.Draw(im)
d.text((600, 100), "ほしマート", font=font(130, False, "Black"), fill=(20, 110, 70), anchor="mm")
d.text((1250, 100), "24時間", font=font(84, False, "Bold"), fill=(230, 80, 30), anchor="mm")
place(im, hcell(26), (512, 128))

# upright signs that stick out from the buildings, 32..59
uprights = [
    ("ラーメン", BLACK, YELLOW, "neon"), ("居酒屋", RED, WHITE, "box"), ("カラオケ", BLACK, CYAN, "neon"), ("焼肉", BLACK, (255, 60, 60), "neon"),
    ("寿司", WHITE, BLACK, "box"), ("中華", RED, YELLOW, "box"), ("薬", WHITE, (220, 30, 40), "box"), ("本", NAVY, WHITE, "box"),
    ("酒場", BLACK, ORANGE, "neon"), ("焼鳥", BLACK, (255, 120, 60), "neon"), ("喫茶", BROWN, CREAM, "box"), ("麻雀", (20, 80, 50), WHITE, "box"),
    ("歯科", WHITE, (20, 110, 190), "box"), ("美容室", BLACK, PINK, "neon"), ("英会話", (230, 240, 250), NAVY, "box"), ("不動産", (250, 220, 40), BLACK, "box"),
    ("ホテル", BLACK, (180, 120, 255), "neon"), ("質", WHITE, BLACK, "box"), ("整体", (30, 130, 110), WHITE, "box"), ("眼科", WHITE, (30, 90, 170), "box"),
    ("学習塾", (240, 120, 20), WHITE, "box"), ("牛丼", (240, 140, 20), WHITE, "box"), ("串カツ", BLACK, YELLOW, "neon"), ("もつ鍋", (120, 20, 20), WHITE, "box"),
    ("立ち飲み", BLACK, (120, 255, 160), "neon"), ("囲碁", WHITE, BLACK, "box"), ("写真", BLACK, (255, 255, 255), "neon"), ("時計", NAVY, YELLOW, "box"),
]
for k, (t, bg, fg, st) in enumerate(uprights):
    place(upright(t, bg, fg, st, t in ("居酒屋", "寿司", "酒場", "喫茶", "質", "囲碁")), vcell(32 + k), (128, 512))


# small road signs, 100..
def small(n, draw):
    im = Image.new("RGBA", (512, 512), (90, 90, 92, 255))
    draw(ImageDraw.Draw(im), im)
    place(im, scell(n), (128, 128))


def speed(v):
    def f(d, im):
        d.ellipse([16, 16, 496, 496], fill=(205, 30, 36))
        d.ellipse([70, 70, 442, 442], fill=WHITE)
        d.text((256, 262), str(v), font=font(230, False, "Bold"), fill=(20, 60, 150), anchor="mm")
    return f


def stop(d, im):
    d.polygon([(16, 40), (496, 40), (256, 480)], fill=(205, 30, 36))
    d.polygon([(52, 62), (460, 62), (256, 440)], outline=WHITE, width=10)
    d.text((256, 168), "止まれ", font=font(104, False, "Black"), fill=WHITE, anchor="mm")


def crossing_ahead(d, im):
    d.polygon([(256, 12), (500, 256), (256, 500), (12, 256)], fill=(250, 200, 20))
    d.polygon([(256, 40), (472, 256), (256, 472), (40, 256)], outline=BLACK, width=10)
    # a little steam engine, the usual picture on this sign
    d.rectangle([150, 250, 340, 320], fill=BLACK)
    d.rectangle([290, 200, 350, 320], fill=BLACK)
    d.rectangle([180, 210, 210, 250], fill=BLACK)
    for x in (180, 240, 310):
        d.ellipse([x - 26, 300, x + 26, 352], fill=BLACK)
    d.ellipse([160, 150, 230, 200], fill=BLACK)


def crossbuck(d, im):
    d.rectangle([0, 0, 511, 511], fill=(250, 200, 20))
    stripe = Image.new("RGBA", (680, 120), (250, 200, 20, 255))
    sd = ImageDraw.Draw(stripe)
    for x in range(-60, 700, 100):
        sd.polygon([(x, 0), (x + 50, 0), (x + 10, 120), (x - 40, 120)], fill=BLACK)
    for a in (45, -45):
        r = stripe.rotate(a, expand=True, fillcolor=(0, 0, 0, 0))
        im.alpha_composite(r, (256 - r.width // 2, 256 - r.height // 2))


def walk(d, im):
    d.rectangle([20, 20, 492, 492], fill=(20, 80, 170))
    d.polygon([(256, 70), (460, 440), (52, 440)], fill=WHITE)
    d.ellipse([236, 170, 276, 210], fill=BLACK)
    d.line([(256, 215), (250, 320)], fill=BLACK, width=22)
    d.line([(250, 320), (210, 400)], fill=BLACK, width=20)
    d.line([(250, 320), (290, 400)], fill=BLACK, width=20)
    d.line([(214, 270), (290, 250)], fill=BLACK, width=18)
    for x in range(110, 410, 60):
        d.rectangle([x, 410, x + 30, 430], fill=BLACK)


for n, f in [(100, speed(40)), (101, speed(50)), (102, stop), (103, crossing_ahead), (104, crossbuck), (105, walk)]:
    small(n, f)

atlas.save(f"{OUT}/signs_ja.webp", quality=88, method=6)
print("signs_ja.webp", os.path.getsize(f"{OUT}/signs_ja.webp") // 1024, "KB")
