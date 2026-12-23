"""Bakes the sign atlas for South Korea, laid out exactly like Japan's so the same models use it.

    python3 scripts/bake_signs_ko.py public/assets/textures

Text is set in Noto Sans CJK KR and Noto Serif CJK KR (SIL Open Font License). Every sign says something real,
and the convenience store and apartment numbers are made up.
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
    return ImageFont.truetype(FONTS + ("NotoSerifCJK-" if serif else "NotoSansCJK-") + weight + ".ttc", size, index=1)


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


RED, WHITE, BLACK, YELLOW = (200, 30, 40), (246, 244, 236), (20, 20, 22), (255, 214, 40)
NAVY, GREEN, ORANGE, PINK = (24, 44, 96), (28, 120, 70), (236, 110, 24), (236, 92, 150)
CREAM, BROWN, PURPLE, CYAN = (240, 228, 196), (92, 56, 30), (92, 40, 140), (60, 210, 250)
SKY, MINT = (40, 120, 210), (60, 200, 160)

# shop boards over the shop fronts, 0..19
shops = [
    ("치킨", RED, YELLOW, "box", False, "CHICKEN"),
    ("노래방", PURPLE, YELLOW, "neon", False, None),
    ("카페", WHITE, BROWN, "box", False, None),
    ("약국", GREEN, WHITE, "box", False, None),
    ("분식", ORANGE, WHITE, "box", False, None),
    ("호프", BLACK, (255, 180, 60), "neon", False, None),
    ("PC방", (16, 20, 50), CYAN, "neon", False, None),
    ("삼겹살", BLACK, ORANGE, "neon", False, None),
    ("빵집", CREAM, BROWN, "box", True, None),
    ("국밥", WHITE, BLACK, "box", True, None),
    ("김밥", YELLOW, BLACK, "box", False, None),
    ("떡볶이", RED, WHITE, "box", False, None),
    ("서점", NAVY, WHITE, "box", True, None),
    ("꽃집", PINK, WHITE, "box", False, None),
    ("미용실", BLACK, PINK, "neon", False, None),
    ("안경점", WHITE, NAVY, "box", False, None),
    ("세탁소", SKY, WHITE, "box", False, None),
    ("냉면", WHITE, (20, 70, 150), "box", True, None),
    ("순두부", BROWN, CREAM, "box", True, None),
    ("반찬가게", (40, 110, 60), WHITE, "box", False, None),
]
for n, (t, bg, fg, st, serif, sub) in enumerate(shops):
    place(board(t, bg, fg, st, serif, sub), hcell(n), (512, 128))

# blue direction signs, 20..25 (ordinary roads are signed in blue in Korea, expressways in green)
BLUE = (16, 70, 150)


def guide(lines):
    im = Image.new("RGBA", (1024, 512), BLUE + (255,))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([8, 8, 1015, 503], 26, outline=WHITE, width=10)
    for k, (arrow, ko, en, km) in enumerate(lines):
        y = 150 + k * 210 if len(lines) == 2 else 256
        if arrow == "up":
            d.polygon([(110, y - 78), (60, y - 10), (92, y - 10), (92, y + 70), (128, y + 70), (128, y - 10), (160, y - 10)], fill=WHITE)
        elif arrow == "left":
            d.polygon([(52, y), (118, y - 52), (118, y - 20), (170, y - 20), (170, y + 20), (118, y + 20), (118, y + 52)], fill=WHITE)
        else:
            d.polygon([(170, y), (104, y - 52), (104, y - 20), (52, y - 20), (52, y + 20), (104, y + 20), (104, y + 52)], fill=WHITE)
        d.text((210, y - 22), ko, font=font(108 if len(lines) == 1 else 92, False, "Bold"), fill=WHITE, anchor="lm")
        d.text((214, y + 62), en, font=font(46, False, "Medium"), fill=WHITE, anchor="lm")
        if km:
            d.text((990, y + 10), km, font=font(70, False, "Bold"), fill=WHITE, anchor="rm")
    return im


guides = [
    [("up", "서울", "Seoul", "38km"), ("right", "수원", "Suwon", "")],
    [("up", "경주", "Gyeongju", "18km")],
    [("up", "전주", "Jeonju", "12km")],
    [("up", "설악산", "Seoraksan", "9km")],
    [("up", "안동", "Andong", "31km"), ("left", "하회마을", "Hahoe Village", "")],
    [("up", "부산", "Busan", "56km")],
]
for k, g in enumerate(guides):
    place(guide(g), hcell(20 + k), (512, 128))

# the convenience store's fascia, 26: a made-up "Star Mart, open 24 hours"
im = Image.new("RGBA", (1480, 200), WHITE + (255,))
d = ImageDraw.Draw(im)
d.rectangle([0, 150, 1480, 200], fill=SKY)
d.text((600, 86), "별마트", font=font(132, False, "Black"), fill=(30, 90, 180), anchor="mm")
d.text((1250, 86), "24시", font=font(92, False, "Bold"), fill=(236, 70, 40), anchor="mm")
place(im, hcell(26), (512, 128))

# apartment block numbers painted high on the end walls, 27..31
for k in range(5):
    im = Image.new("RGBA", (1024, 256), (232, 230, 222, 255))
    d = ImageDraw.Draw(im)
    d.text((512, 132), f"{101 + k}동", font=font(200, False, "Black"), fill=(52, 70, 96), anchor="mm")
    place(im, hcell(27 + k), (512, 128))

# upright signs that stick out from the buildings, 32..59
uprights = [
    ("노래방", BLACK, CYAN, "neon"), ("치킨", RED, YELLOW, "box"), ("호프", BLACK, ORANGE, "neon"), ("당구장", (20, 80, 50), WHITE, "box"),
    ("학원", (240, 120, 20), WHITE, "box"), ("영어", WHITE, NAVY, "box"), ("수학", (230, 240, 250), (20, 90, 170), "box"), ("태권도", NAVY, WHITE, "box"),
    ("약국", WHITE, (30, 140, 70), "box"), ("치과", WHITE, (20, 110, 190), "box"), ("안경", BLACK, (255, 255, 255), "neon"), ("미용실", BLACK, PINK, "neon"),
    ("사우나", (30, 60, 110), WHITE, "box"), ("헬스", BLACK, (255, 80, 60), "neon"), ("볼링장", (20, 24, 60), (255, 90, 200), "neon"), ("식당", CREAM, BLACK, "box"),
    ("고기", BLACK, (255, 60, 60), "neon"), ("국수", WHITE, BLACK, "box"), ("커피", BROWN, CREAM, "box"), ("찜질방", (120, 30, 20), WHITE, "box"),
    ("만화방", YELLOW, BLACK, "box"), ("피아노", WHITE, PURPLE, "box"), ("부동산", (250, 220, 40), BLACK, "box"), ("꽃집", PINK, WHITE, "box"),
    ("세탁", SKY, WHITE, "box"), ("호텔", BLACK, (180, 120, 255), "neon"), ("PC방", BLACK, (120, 255, 160), "neon"), ("서점", NAVY, YELLOW, "box"),
]
for k, (t, bg, fg, st) in enumerate(uprights):
    if t == "PC방":
        # Latin letters stay side by side at the top
        im = upright("방", bg, fg, st)
        dd = ImageDraw.Draw(im)
        dd.rectangle([14, 14, 166, 300], fill=bg)
        glow_text(im, (90, 160), "PC", font(110), fg, fg)
        place(im, vcell(32 + k), (128, 512))
        continue
    place(upright(t, bg, fg, st, t in ("국수", "식당")), vcell(32 + k), (128, 512))


# small road signs, 100..: the same slots as Japan's
def small(n, draw):
    im = Image.new("RGBA", (512, 512), (90, 90, 92, 255))
    draw(ImageDraw.Draw(im), im)
    place(im, scell(n), (128, 128))


def speed(v):
    def f(d, im):
        d.ellipse([16, 16, 496, 496], fill=(205, 30, 36))
        d.ellipse([72, 72, 440, 440], fill=WHITE)
        d.text((256, 262), str(v), font=font(220, False, "Bold"), fill=BLACK, anchor="mm")
    return f


def stop(d, im):
    d.polygon([(16, 40), (496, 40), (256, 480)], fill=(205, 30, 36))
    d.polygon([(52, 62), (460, 62), (256, 440)], outline=WHITE, width=10)
    d.text((256, 150), "정지", font=font(104, False, "Black"), fill=WHITE, anchor="mm")
    d.text((256, 250), "STOP", font=font(62, False, "Bold"), fill=WHITE, anchor="mm")


def rockfall(d, im):
    # warning signs in Korea are yellow triangles with a red border
    d.polygon([(256, 20), (496, 470), (16, 470)], fill=(205, 30, 36))
    d.polygon([(256, 80), (440, 432), (72, 432)], fill=(250, 200, 20))
    d.polygon([(180, 420), (180, 230), (250, 300)], fill=BLACK)
    for x, y, r in [(300, 250, 34), (340, 330, 26), (290, 390, 30)]:
        d.ellipse([x - r, y - r, x + r, y + r], fill=BLACK)


def slow(d, im):
    d.polygon([(16, 40), (496, 40), (256, 480)], fill=(205, 30, 36))
    d.polygon([(52, 62), (460, 62), (256, 440)], fill=WHITE)
    d.text((256, 160), "서행", font=font(110, False, "Black"), fill=(205, 30, 36), anchor="mm")
    d.text((256, 262), "SLOW", font=font(56, False, "Bold"), fill=(205, 30, 36), anchor="mm")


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


for n, f in [(100, speed(50)), (101, speed(60)), (102, stop), (103, rockfall), (104, slow), (105, walk)]:
    small(n, f)

atlas.save(f"{OUT}/signs_ko.webp", quality=88, method=6)
print("signs_ko.webp", os.path.getsize(f"{OUT}/signs_ko.webp") // 1024, "KB")
