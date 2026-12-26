"""Draws the signs round the Lawson's car park, after photographs of the real ones (names and numbers made up).

    python3 scripts/assets/draw-street-signs.py <NotoSansJP.ttf> <out dir>     # needs Pillow

The font is Google's Noto Sans JP (SIL Open Font License). For scripts/blender/render_forecourt.py:
signs.png, 5 x 2 panels of 512 x 1024 (PANELS there names them), and haulier.png, the lettering on the
lorry, clear round its letters.
"""
import math, random, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

FONT, OUT = sys.argv[1:3]
random.seed(9)
W, H = 512, 1024
def font(size, weight=800):
    f = ImageFont.truetype(FONT, size); f.set_variation_by_axes([weight]); return f
def panel(color):
    p = Image.new('RGB', (W, H), color); return p, ImageDraw.Draw(p)
def down(d, text, x, y, size, fill, weight=900, step=1.06):
    for i, c in enumerate(text): d.text((x, y + i * size * step), c, font=font(size, weight), fill=fill, anchor='ma')
def across(d, text, y, size, fill, weight=800, x=W / 2): d.text((x, y), text, font=font(size, weight), fill=fill, anchor='ma')
RED, INK = '#c8201c', '#1b1a18'
def limb(d, a, b, w, fill=INK):
    d.line((a, b), fill=fill, width=w)
    for x, y in (a, b): d.ellipse((x - w / 2, y - w / 2, x + w / 2, y + w / 2), fill=fill)
def walker(d, x, y, s, way=1):
    p = lambda u, v: (x + u * s * way, y + v * s)
    hx, hy = p(0.04, -1.0); d.ellipse((hx - .13 * s, hy - .13 * s, hx + .13 * s, hy + .13 * s), fill=INK)
    for a, b, w in (((0, -.78), (-.03, -.36), .24), ((-.03, -.36), (.22, 0), .13), ((-.03, -.36), (-.24, 0), .13), ((0, -.76), (.26, -.48), .09), ((0, -.76), (-.24, -.46), .09)): limb(d, p(*a), p(*b), max(2, int(w * s)))

# The notice by the road: laminated yellow paper, as in the photograph.
notice, d = panel('#f0dc1e')
across(d, 'Do not run across the road', 34, 34, RED, 900)
for i, line in enumerate(('道路の横断禁止', '禁止横穿马路', '禁止橫越馬路')): across(d, line, 88 + i * 52, 42 if i == 0 else 36, RED if i == 0 else INK, 800)
d.ellipse((146, 262, 366, 482), fill='#f7f3df')
d.rounded_rectangle((176, 372, 262, 408), 10, fill=INK); d.polygon([(190, 374), (204, 346), (242, 346), (258, 374)], fill=INK); d.ellipse((186, 398, 206, 418), fill=INK); d.ellipse((232, 398, 252, 418), fill=INK)
walker(d, 308, 420, 92, -1); d.ellipse((146, 262, 366, 482), outline=RED, width=24); d.line((180, 296, 332, 448), fill=RED, width=22)
d.line((40, 526, W - 40, 526), fill=INK, width=3)
across(d, 'Please use the crosswalk', 548, 34, RED, 900); across(d, '横断歩道をご利用ください', 604, 38, INK); across(d, '請走人行橫道', 660, 34, INK)
walker(d, 216, 880, 130); walker(d, 316, 880, 100)
for i in range(6): d.polygon([(96 + i * 58, 900), (126 + i * 58, 900), (112 + i * 58, 950), (78 + i * 58, 950)], fill=INK)
across(d, '富士河口湖町', 968, 30, INK, 700)

# Adverts strapped either side of the pole: narrow white plates, a name down them, the way there in red.
def advert(name, way, tel):
    p = Image.new('RGB', (360, 2160), '#efeee6'); d = ImageDraw.Draw(p); d.rounded_rectangle((8, 8, 352, 2152), 34, outline='#8d8b84', width=9)
    down(d, name, 180, 40, 176, INK, 900, 0.99); size = 150 if len(way) < 5 else 128
    down(d, way, 180, 1300, size, RED, 900, 0.98); d.rounded_rectangle((26, 1880, 334, 2132), 26, fill=INK)
    for i, part in enumerate(tel): d.text((180, 1884 + i * 112), part, font=font(112, 800), fill='white', anchor='ma')
    return p.resize((W, H), Image.LANCZOS)
eatery, inn = advert('ほうとう茶屋', '手前右折', ('72-', '0000')), advert('湖畔の宿船津', '次信号左', ('72-', '1111'))

plate, d = panel('#f3f2ec'); d.rectangle((0, 0, W, 190), fill='#1f4e9a'); across(d, '東電', 26, 126, 'white', 900); down(d, '船津支', 256, 214, 150, INK, 900, 1.02); across(d, '128', 700, 210, INK, 900); across(d, 'S63', 930, 66, INK, 700)

parking, d = panel('#f1f0ea'); d.rectangle((0, 0, W, 250), fill='#1f55a6'); d.text((W / 2, 125), 'P', font=font(230, 900), fill='white', anchor='mm')
down(d, '月極駐車場', 340, 270, 124, RED, 900, 1.0); down(d, '空きあり', 140, 300, 90, '#1f55a6', 900); across(d, '無断駐車お断り', 922, 62, INK)

# The sheet round the pole's foot: black, with broken upright bars of worn yellow.
band, d = panel('#121210')
for x in range(24, W, 104):
    y = random.randint(-60, 40)
    while y < H: tall = random.choice((120, 150, 190)); d.rounded_rectangle((x + random.randint(-4, 4), y, x + 40, y + tall), 10, fill='#d9a51c'); y += tall + random.randint(40, 90)

# A post box: two mouths in a steel face set into the red.
post, d = panel('#c3201b'); d.rectangle((0, 0, W, 60), fill='#a51814'); d.rectangle((34, 96, W - 34, 480), fill='#8f9498')
for x, label in ((46, '手紙・はがき'), (266, 'その他郵便物')):
    d.polygon([(x, 110), (x + 200, 110), (x + 184, 230), (x + 16, 230)], fill='#c4c8ca'); d.rectangle((x + 26, 150, x + 174, 186), fill='#0d0d0e'); d.rectangle((x + 6, 246, x + 194, 466), fill='#e9ebe9'); across(d, label, 254, 27, '#1c4b9a', 800, x + 100)
    for i in range(6): d.line((x + 18, 306 + i * 25, x + 182 - 26 * (i % 3), 306 + i * 25), fill='#7e868c', width=4)
across(d, '郵便', 540, 120, 'white', 900); d.rectangle((166, 690, 346, 710), fill='white'); d.rectangle((166, 734, 346, 754), fill='white'); d.rectangle((246, 754, 268, 830), fill='white'); across(d, 'POST', 846, 96, 'white', 900)

plates, d = panel('#e8b817')      # kei cars' are yellow, the rest white
for y, back, ink_, kana, number in ((0, '#e8b817', '#17150f', 'あ', '72-29'), (256, '#eceae3', '#1c4a38', 'さ', '23-17'), (512, '#eceae3', '#1c4a38', 'ね', '11-60'), (768, '#e8b817', '#17150f', 'う', '41-08')):
    d.rectangle((0, y, W, y + 256), fill=back); d.text((W / 2, y + 8), '富士山 580' if back == '#e8b817' else '富士山 500', font=font(62), fill=ink_, anchor='ma'); d.text((W / 2 + 30, y + 86), number, font=font(140, 900), fill=ink_, anchor='ma'); d.text((40, y + 168), kana, font=font(58), fill=ink_, anchor='mm')

# No parking: white rim, red ring, blue, the bar from upper left to lower right; and the plate under it.
nopark, d = panel('#e9e9e4'); d.ellipse((4, 4, W - 4, W - 4), fill='#eceae4'); d.ellipse((12, 12, W - 12, W - 12), fill='#d1201d'); d.ellipse((74, 74, W - 74, W - 74), fill='#1a4fa3'); r = W / 2 - 60; k = r * math.sqrt(.5); d.line((W / 2 - k, W / 2 - k, W / 2 + k, W / 2 + k), fill='#d1201d', width=56)
d.rectangle((0, W + 20, W, W + 190), fill='#eceae4'); d.rounded_rectangle((10, W + 30, W - 10, W + 180), 14, outline=INK, width=6); across(d, '終 日', W + 36, 104, INK, 800); d.rectangle((0, W + 210, W, H), fill='#eceae4')
d.rounded_rectangle((120, W + 220, W - 120, H - 8), 14, outline='#1f3f86', width=8); down(d, '注意', W / 2, W + 216, 112, '#1f3f86', 900, 1.0)

bins, d = panel('#c9ccca'); d.rectangle((0, 0, W, 150), fill='#1c60a8'); across(d, 'リサイクル', 24, 88, 'white', 900)
for x in (146, 366): d.ellipse((x - 92, 190, x + 92, 374), fill='#e1822a'); d.ellipse((x - 62, 220, x + 62, 344), fill='#0c0c0c')
across(d, 'あきかん', 392, 58, INK, 800, 146); across(d, 'ペット', 392, 58, INK, 800, 366); across(d, '家庭ごみの持込', 520, 60, RED); across(d, 'お断り', 590, 60, RED); d.rectangle((0, 700, W, H), fill='#b4b8b7')

# A little dulled; what wears them is the scans they're laid over (render_forecourt.py).
sheet = Image.new('RGB', (W * 5, H * 2))
for i, p in enumerate((notice, eatery, inn, plate, parking, band, post, plates, nopark, bins)):
    x, y = (i % 4, i // 4) if i < 8 else (4, i - 8); sheet.paste(Image.blend(p, Image.new('RGB', p.size, '#b9b3a6'), 0.10), (x * W, y * H))
sheet.save(f'{OUT}/signs.png')

# The bus stop: its name along the top; the round head of its post, its timetable, a poster.
stop = Image.new('RGB', (1024, 1024), '#e8e6dd'); d = ImageDraw.Draw(stop)
d.rectangle((0, 0, 1024, 140), fill='#1f6b45'); d.text((36, 70), '富士五湖バス', font=font(56, 800), fill='#f2f1ea', anchor='lm'); d.text((430, 70), '湖畔通り', font=font(72, 900), fill='#f2f1ea', anchor='lm'); d.text((990, 70), 'バスのりば', font=font(42, 800), fill='#f2f1ea', anchor='rm')
d.rectangle((0, 160, 420, 580), fill='#e2571f'); d.ellipse((22, 182, 398, 558), fill='#f3f1ea'); d.pieslice((22, 182, 398, 558), 180, 360, fill='#e2571f'); d.text((210, 288), 'バスのりば', font=font(54, 900), fill='#f3f1ea', anchor='mm'); d.text((210, 426), '湖畔通り', font=font(74, 900), fill=INK, anchor='mm'); d.text((210, 500), 'KOHAN-DORI', font=font(34, 700), fill=INK, anchor='mm')
d.rectangle((440, 160, 740, 700), fill='#f4f3ee'); d.rectangle((440, 160, 740, 224), fill='#1f6b45'); d.text((590, 192), '河口湖駅 方面', font=font(34, 800), fill='white', anchor='mm')
for i in range(14):
    y = 240 + i * 32; d.line((446, y, 734, y), fill='#8d928f', width=2); d.text((466, y + 16), str(6 + i), font=font(24, 800), fill='#1f6b45', anchor='mm')
    for k, minute in enumerate(sorted(random.sample(range(0, 60, 5), random.choice((1, 1, 2, 2, 3))))): d.text((520 + k * 58, y + 16), f'{minute:02d}', font=font(22, 600), fill=INK, anchor='mm')
d.rectangle((760, 160, 1024, 540), fill='#2b6fb3'); d.polygon([(760, 470), (850, 330), (892, 290), (934, 330), (1024, 470)], fill='#27406e'); d.polygon([(850, 330), (892, 290), (934, 330), (912, 346), (892, 330), (872, 348)], fill='#f4f4f2'); d.rectangle((760, 470, 1024, 540), fill='#e9e3d2'); d.text((892, 505), '富士五湖めぐり', font=font(32, 900), fill='#b3301f', anchor='mm'); d.text((892, 214), '一日フリー乗車券', font=font(28, 800), fill='white', anchor='mm')
stop.save(f'{OUT}/busstop.png')

lorry = Image.new('RGBA', (2048, 1024), (31, 78, 154, 0)); d = ImageDraw.Draw(lorry)
d.text((1024, 150), '富士湖畔運送', font=font(300, 900), fill='#1d4a96', anchor='ma'); d.text((1024, 560), '山梨県南都留郡  TEL 0555-72-2222', font=font(92, 800), fill='#1d4a96', anchor='ma'); d.rectangle((140, 720, 1908, 770), fill=RED); d.rectangle((140, 790, 1908, 812), fill='#1d4a96')
lorry.save(f'{OUT}/haulier.png')
