"""Draws the shop's own print: banners, posters, packets and lettering, all original.

    python3 scripts/assets/draw-shop-art.py <NotoSansJP.ttf> <out dir>     # needs Pillow

The font is Google's Noto Sans JP (SIL Open Font License). Writes banners.png, posters.png and
wordmark.png, laid out as the store model's own textures are (pack-lawson-dusk.mjs swaps them in),
and packets.png, 16 x 8 packets for the shelves (scripts/blender/render_shop.py).
"""
import math, random, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT, OUT = sys.argv[1:3]
random.seed(5)
def font(size, weight=800):
    f = ImageFont.truetype(FONT, size); f.set_variation_by_axes([weight]); return f
def down(d, text, x, y, size, fill, step=1.02, weight=900):
    for i, c in enumerate(text): d.text((x, y + i * size * step), c, font=font(size, weight), fill=fill, anchor='ma')
def lit(size, top, bottom):
    ramp = Image.linear_gradient('L').resize(size); return Image.composite(Image.new('RGB', size, bottom), Image.new('RGB', size, top), ramp)

# The lettering: broad slab serifs, each letter a few strokes.
def lettering(d, x, y, h, fill, back):
    t = h * 0.21; s = h * 0.17; at = x
    bar = lambda x0, y0, x1, y1: d.rounded_rectangle((at + x0, y + y0, at + x1, y + y1), t * 0.12, fill=fill)
    def leg(x0, x1, w=t): d.polygon([(at + x0 - w / 2, y + s * .5), (at + x0 + w / 2, y + s * .5), (at + x1 + w / 2, y + h - s * .5), (at + x1 - w / 2, y + h - s * .5)], fill=fill)
    w = h * 0.95; bar(0, 0, w * .62, s); bar(w * .2, 0, w * .2 + t, h); bar(0, h - s, w, h); bar(w - s, h * .55, w, h); at += w * 1.05
    w = h * 1.25; bar(w * .24, 0, w * .66, s); leg(w * .5, w * .16); leg(w * .5, w * .84, t * 1.1); bar(w * .28, h * .6, w * .72, h * .6 + s * .85); bar(0, h - s, w * .38, h); bar(w * .62, h - s, w, h); at += w * .98
    w = h * 1.6; bar(0, 0, w * .32, s); bar(w * .68, 0, w, s); leg(w * .15, w * .32); leg(w * .5, w * .32, t * .8); leg(w * .5, w * .68, t * .8); leg(w * .85, w * .68); at += w * 1.03
    w = h * .92; d.rounded_rectangle((at, y, at + w, y + h * .59), h * .16, fill=fill); d.rounded_rectangle((at, y + h * .41, at + w, y + h), h * .16, fill=fill)
    d.rounded_rectangle((at + t, y + s, at + w - t * .9, y + h * .41), h * .05, fill=back); d.rounded_rectangle((at + t * .9, y + h * .59, at + w - t, y + h - s), h * .05, fill=back)
    d.rectangle((at + w - t * .9, y + h * .3, at + w, y + h * .41), fill=back); d.rectangle((at, y + h * .59, at + t * .9, y + h * .7), fill=back); at += w * 1.1
    w = h * 1.0; d.rounded_rectangle((at, y, at + w, y + h), h * .24, fill=fill); d.rounded_rectangle((at + t, y + s, at + w - t, y + h - s), h * .1, fill=back); at += w * 1.1
    w = h * 1.15; bar(0, 0, w * .36, s); bar(w * .14, 0, w * .14 + t * .85, h); bar(0, h - s, w * .42, h); leg(w * .24, w * .76, t * 1.15); bar(w * .68, 0, w, s); bar(w * .76, 0, w * .76 + t * .85, h); at += w
    return at - x
big = Image.new('RGB', (3072, 1212), 'white'); probe = ImageDraw.Draw(Image.new('RGB', (9000, 600))); wide = lettering(probe, 0, 0, 430, 'black', 'white')
h = 430 * 2860 / wide; lettering(ImageDraw.Draw(big), 106, 606 - h / 2, h, '#0b6fc0', 'white'); big.resize((1536, 606), Image.LANCZOS).save(f'{OUT}/wordmark.png')

# Four banners' worth: two tall ones, and the strip over the door.
art = Image.new('RGB', (1280, 2560)); K = 2
blue = lit((640, 2270), '#1d9fd8', '#0c6fb4'); d = ImageDraw.Draw(blue); d.rectangle((0, 0, 640, 150), fill='white'); lettering(d, 70, 40, 72, '#0b6fc0', 'white')
down(d, '淹れたて', 440, 220, 235, 'white'); down(d, '珈琲', 175, 560, 215, '#ffe9a8'); d.text((320, 1300), '挽きたての香り', font=font(70), fill='white', anchor='ma')
d.polygon([(150, 1560), (490, 1560), (445, 2090), (195, 2090)], fill='#f6efe2'); d.polygon([(170, 1740), (470, 1740), (452, 1950), (188, 1950)], fill='#7b4a2b'); d.rounded_rectangle((130, 1510, 510, 1580), 26, fill='#3a251a'); d.ellipse((275, 1795, 365, 1895), fill='#f6efe2')
for i in (-1, 0, 1): d.line([(320 + i * 70 + 16 * math.sin(k / 5), 1480 - k * 3.4) for k in range(24)], fill='#e8f4fb', width=12)
red = lit((640, 2270), '#a5161f', '#7a0f1a'); d = ImageDraw.Draw(red); d.rectangle((0, 0, 640, 150), fill='white'); lettering(d, 70, 40, 72, '#0b6fc0', 'white')
down(d, 'おでん', 320, 230, 380, 'white', 0.98); d.text((320, 1400), 'はじめました', font=font(88), fill='#ffd873', anchor='ma')
d.rounded_rectangle((90, 1740, 550, 2060), 90, fill='#2a1712'); d.ellipse((90, 1640, 550, 1830), fill='#d99a4a'); d.ellipse((130, 1665, 290, 1775), fill='#f2e6cc'); d.polygon([(300, 1660), (420, 1690), (330, 1790)], fill='#8a8076'); d.ellipse((400, 1690, 510, 1790), fill='#b9713a'); d.ellipse((250, 1720, 340, 1800), fill='#f7efe0')
strip = lit((1280, 290), '#a5161f', '#8a121c'); d = ImageDraw.Draw(strip); d.text((640, 145), 'あったか おでん　全品 90円', font=font(98, 900), fill='white', anchor='mm'); d.rectangle((0, 0, 1280, 12), fill='#ffd873'); d.rectangle((0, 278, 1280, 290), fill='#ffd873')
art.paste(blue, (0, 0)); art.paste(red, (640, 0)); art.paste(strip, (0, 2270))
# Cloth that's hung for weeks: soft folds, a crease where it was packed.
folds = Image.new('L', (1280, 2560), 255); px = folds.load()
for y in range(0, 2560):
    for x in range(1280):
        u, v = (x % 640) / 640, y / 2270; k = x // 640
        wave = math.sin(u * 9 + v * 5 + k * 2) * .09 + math.sin(u * 23 - v * 9 + k) * .045 + math.sin(v * 17 + u * 3) * .04
        crease = -.13 * math.exp(-((v * 4) % 1 - .5) ** 2 * 900) if y < 2270 else 0
        px[x, y] = int(255 * min(1, max(.5, .86 + wave + crease)))
art = Image.composite(art, Image.new('RGB', art.size), folds); art.resize((640, 1280), Image.LANCZOS).save(f'{OUT}/banners.png')

# Eight posters: a headline, a dish, a price.
sheet = Image.new('RGB', (1344, 896))
def poster(i, ground, ink, head, sub, price, draw):
    p = lit((672, 896), ground[0], ground[1]); d = ImageDraw.Draw(p); draw(d); d.text((336, 70), head, font=font(98, 900), fill=ink, anchor='ma'); d.text((336, 215), sub, font=font(46, 600), fill=ink, anchor='ma')
    d.rounded_rectangle((390, 740, 650, 870), 24, fill='#d71f26'); d.text((520, 805), price, font=font(84, 900), fill='white', anchor='mm'); sheet.paste(p.resize((336, 448), Image.LANCZOS), (i % 4 * 336, i // 4 * 448))
def bowl(rim, food, bits):
    def draw(d):
        d.pieslice((120, 330, 560, 830), 0, 180, fill=rim); d.ellipse((120, 500, 560, 660), fill=rim); d.ellipse((145, 515, 535, 645), fill=food)
        for _ in range(26): x, y = random.gauss(340, 85), random.gauss(578, 24); d.ellipse((x - 26, y - 14, x + 26, y + 14), fill=random.choice(bits))
    return draw
def bread(d):
    for x, y, c in ((230, 600, '#c98436'), (430, 580, '#d8973f'), (330, 700, '#b8742c')): d.ellipse((x - 130, y - 85, x + 130, y + 85), fill=c); d.arc((x - 95, y - 65, x + 95, y + 60), 200, 330, fill='#efc070', width=16)
def cup(d): d.polygon([(200, 380), (470, 380), (430, 830), (240, 830)], fill='#e9f2f5'); d.polygon([(212, 460), (458, 460), (430, 815), (242, 815)], fill='#4a2a18'); [d.rounded_rectangle((x, y, x + 62, y + 58), 10, fill='#8a6a55') for x, y in ((240, 480), (330, 500), (290, 570), (380, 590))]
def rice(d): d.polygon([(336, 340), (560, 760), (112, 760)], fill='#f6f3ec'); d.rectangle((240, 590, 432, 760), fill='#1d231f')
def cake(d): d.polygon([(130, 520), (470, 440), (560, 560), (200, 640)], fill='#fff6ee'); d.polygon([(130, 520), (200, 640), (200, 800), (130, 680)], fill='#f4d9a8'); d.polygon([(200, 640), (560, 560), (560, 720), (200, 800)], fill='#fbe7c6'); d.line([(200, 715), (560, 640)], fill='#d8384a', width=22); d.ellipse((300, 410, 400, 520), fill='#d8283a')
poster(0, ('#fff3c9', '#ffd76a'), '#7a3a12', '焼きたてパン', '毎朝お店で', '120円', bread); poster(1, ('#8e1c20', '#5b0f14'), 'white', '手巻おにぎり', '海苔ぱりぱり', '130円', rice); poster(2, ('#ffe26a', '#ff9d2e'), '#b11a1a', '鶏の唐揚げ', '揚げたて五個入', '238円', bread); poster(3, ('#d9f0fa', '#8cc8e6'), '#123c66', '氷コーヒー', 'すっきり一杯', '110円', cup)
poster(4, ('#f7d58a', '#d9952f'), '#4a1f0a', '牛すじカレー', 'じっくり煮込み', '498円', bowl('#f4efe6', '#6b3315', ('#8a4a20', '#c9772c', '#5a2810'))); poster(5, ('#e9f3dc', '#a9cf86'), '#1f4a22', '彩り弁当', '野菜たっぷり', '550円', bowl('#1f1c1a', '#f3efe4', ('#d8622c', '#5b9a3a', '#e9c23a', '#f6f3ec'))); poster(6, ('#ffe6ea', '#f7b0bf'), '#a3223c', '苺のケーキ', '春だけの味', '298円', cake); poster(7, ('#ffe04a', '#ffc400'), '#c3161c', '百円セール', 'お菓子いろいろ', '100円', bowl('#c3161c', '#ffe9a0', ('#b8742c', '#e9a23a', '#7a3a12')))
sheet.resize((672, 448), Image.LANCZOS).save(f'{OUT}/posters.png')

# The two drinks machines' fronts. Clear means lit from behind.
def machine(body, ink, k):
    W, H = 520, 916; p = Image.new('RGB', (W, H), body); a = Image.new('L', (W, H), 255); d, e = ImageDraw.Draw(p), ImageDraw.Draw(a)
    d.rounded_rectangle((26, 22, 494, 96), 10, fill='#f4f8fa'); e.rounded_rectangle((26, 22, 494, 96), 10, fill=70); d.text((260, 58), ('つめた〜い', 'あったか〜い')[k], font=font(48, 900), fill=('#1766b8', '#c8261c')[k], anchor='mm')
    d.rectangle((26, 110, 494, 545), fill='#eef4f6'); e.rectangle((26, 110, 494, 545), fill=30)
    for row in range(3):
        y = 122 + row * 142
        for i in range(9):
            x = 36 + i * 50.5; c = random.choice(hues); t = random.random() < .4; h = 92 if t else 74; top = y + 96 - h
            d.rounded_rectangle((x + 5, top, x + 39, y + 96), 7, fill=c); d.rectangle((x + 5, y + 96 - h * .62, x + 39, y + 96 - h * .30), fill=random.choice(('#f4f1ea', '#1f2226', random.choice(hues))))
            d.line((x + 11, top + 6, x + 11, y + 92), fill='white', width=3); d.rectangle((x + 13, top - 5, x + 31, top + 2), fill='#d9dde0' if not t else c)
            d.rectangle((x + 2, y + 101, x + 42, y + 114), fill='white'); d.text((x + 22, y + 107), random.choice(('120', '130', '140', '160')), font=font(13, 800), fill='#c8261c', anchor='mm')
            hot = random.random() < .12; d.rounded_rectangle((x + 8, y + 118, x + 36, y + 130), 4, fill='#e23a2a' if hot else '#6fb7e8'); e.rounded_rectangle((x + 8, y + 118, x + 36, y + 130), 4, fill=90)
    d.rectangle((26, 548, 494, 562), fill='#2a2d30')
    d.rounded_rectangle((372, 584, 488, 742), 8, fill='#c9ccce'); d.rectangle((392, 600, 468, 624), fill='#101513'); d.text((430, 612), '150', font=font(20, 800), fill='#ff5a3a', anchor='mm'); e.rectangle((392, 600, 468, 624), fill=120)
    d.rectangle((400, 642, 460, 652), fill='#17191b'); d.ellipse((418, 668, 442, 692), fill='#8b8f92'); d.rectangle((426, 672, 433, 688), fill='#17191b'); d.rounded_rectangle((398, 706, 462, 730), 5, fill='#4b4f52')
    d.rounded_rectangle((44, 590, 210, 700), 6, fill=('#f2c61d', '#1c8a4a')[k]); d.text((127, 625), ('冷えてます', '春の新茶')[k], font=font(30, 900), fill='#1f2226' if k == 0 else 'white', anchor='mm'); d.text((127, 667), '一本百二十円', font=font(19, 700), fill='#1f2226' if k == 0 else 'white', anchor='mm')
    d.rounded_rectangle((228, 596, 300, 650), 4, fill='#e9ecee'); d.rounded_rectangle((234, 662, 318, 690), 4, fill='#d8a02c')
    d.rounded_rectangle((60, 772, 380, 860), 10, fill='#15181a'); d.rounded_rectangle((70, 780, 370, 822), 7, fill='#33383c'); d.line((72, 782, 368, 782), fill='#6a7176', width=3); d.text((430, 830), '取出口', font=font(20, 700), fill=ink, anchor='mm')
    grime = Image.new('L', (W, H), 0); g = ImageDraw.Draw(grime)
    for _ in range(90): x, y = random.uniform(0, W), H - abs(random.gauss(0, 60)); g.ellipse((x - 26, y - 14, x + 26, y + 14), fill=random.randint(30, 90))
    for _ in range(16): x = random.uniform(10, W - 10); g.line((x, 548, x + random.uniform(-3, 3), random.uniform(600, 760)), fill=random.randint(25, 60), width=3)
    p.paste('#2a2019', (0, 0), grime.filter(ImageFilter.GaussianBlur(9))); d = ImageDraw.Draw(p); d.rectangle((0, 0, W - 1, H - 1), outline='#1b1d1f', width=4); p.putalpha(a); return p
hues = ['#c8201f', '#e8641b', '#f2b81c', '#2f8a3c', '#1a66b0', '#5fb2dc', '#5a2f1c', '#1f2226', '#f4f1ea', '#7ea64a']
pair = Image.new('RGBA', (1088, 916), (12, 12, 14, 255)); pair.paste(machine('#a51f1e', '#f4e6e0', 0), (0, 0)); pair.paste(machine('#dcdfe1', '#33383c', 1), (568, 0)); pair.resize((544, 458), Image.LANCZOS).save(f'{OUT}/machines.png')

# Packets: a ground, a band, a picture's worth of colour, a line or two of print.
packs = Image.new('RGB', (1536, 1152)); hues = ['#c8201f', '#e8641b', '#f2b81c', '#f6e27a', '#2f8a3c', '#8ec04a', '#1a66b0', '#5fb2dc', '#7a3f98', '#e58bab', '#f4f1ea', '#f4f1ea', '#dfe6e8', '#5a2f1c', '#1f2226', '#b98a4a']
for i in range(128):
    p = Image.new('RGB', (96, 144), random.choice(hues)); d = ImageDraw.Draw(p); a, b = random.choice(hues), random.choice(hues); y = random.randint(20, 80)
    random.choice([lambda: d.rectangle((0, y, 96, y + 44), fill=a), lambda: d.polygon([(0, y), (96, y - 24), (96, y + 40), (0, y + 60)], fill=a), lambda: d.ellipse((8, y, 88, y + 66), fill=a), lambda: d.rectangle((0, 0, 34, 144), fill=a)])()
    d.ellipse((24, 84, 72, 126), fill=b); d.text((48, y + 2), random.choice(('塩味', '麺', '茶', '菓子', '醤油', '牛乳', '海苔', '辛口', '珈琲', '米')), font=font(34, 900), fill=random.choice(('white', '#1f2226', '#c8201f')), anchor='ma')
    for k in range(3): d.line((10, 130 + k * 4, random.randint(40, 86), 130 + k * 4), fill='#555', width=1)
    packs.paste(p, (i % 16 * 96, i // 16 * 144))
packs.save(f'{OUT}/packets.png')
