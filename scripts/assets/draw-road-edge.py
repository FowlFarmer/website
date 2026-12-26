"""The edge of the road before the Lawson, seen from straight above: what lies flat of it. From the lot to the
road: a sticker asking people not to run out; a slotted concrete drain; a footway of older asphalt with a seam
along it; where the kerb stands (render_forecourt.py's, a real shape); at its foot a precast gutter, half a metre
wide, in 60 cm lengths, silted and mossed, with a grating here and there; a worn white line.

    python3 scripts/assets/draw-road-edge.py <textures dir> <NotoSansJP.ttf> <out.webp>     # needs Pillow, numpy

Colours are the surfaces' own (lotSurface.js lights and wets them); alpha, how much of the lot's asphalt
they stand in for. Metres, over EDGE there. Poly Haven's scans, CC0.
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

TEXTURES, FONT, OUT = sys.argv[1:4]
X0, Y0, WIDE, DEEP = -40.0, -25.4, 50.0, 3.6
W, H = 4096, 768
rng = np.random.default_rng(12)
X, Y = np.meshgrid(X0 + (np.arange(W) + .5) / W * WIDE, Y0 + DEEP - (np.arange(H) + .5) / H * DEEP)
smooth = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))

def scan(name, metres, gain=1.0, kind='diffuse'):
    im = np.asarray(Image.open(f'{TEXTURES}/{name}_{kind}.jpg').convert('RGB').resize((1024, 1024), Image.LANCZOS), np.float32) / 255
    im = np.where(im <= .04045, im / 12.92, ((im + .055) / 1.055) ** 2.4)
    # Each sample here covers more ground along than across: take the scan at that size.
    small = np.asarray(Image.fromarray((np.clip(im, 0, 1) ** (1 / 2.2) * 255).astype('u1')).resize((max(1, round(metres / WIDE * W)), max(1, round(metres / DEEP * H))), Image.LANCZOS), np.float32) / 255
    small = small ** 2.2 * gain; h, w = small.shape[:2]
    return small[(np.arange(H) % h)[:, None], (np.arange(W) % w)[None, :]]
grey = lambda c: c @ np.array((.2126, .7152, .0722), np.float32)
even = lambda c: grey(c) / grey(c).mean()
def noise(size, seed):
    """Smooth, 0 to 1, its lumps `size` metres."""
    r = np.random.default_rng(seed); g = r.random((int(DEEP / size) + 4, int(WIDE / size) + 4)).astype(np.float32)
    u, v = (X - X0) / size, (Y - Y0) / size; i, j = v.astype(int), u.astype(int); a, b = v - i, u - j; a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    return (g[i, j] * (1 - b) + g[i, j + 1] * b) * (1 - a) + (g[i + 1, j] * (1 - b) + g[i + 1, j + 1] * b) * a
wander = lambda size, much, seed: (noise(size, seed) - .5) * 2 * much

color = np.zeros((H, W, 3), np.float32); alpha = np.zeros((H, W), np.float32)
def lay(c, a):
    global color, alpha
    a = np.clip(a, 0, 1); total = a + alpha * (1 - a); color = np.where(total[..., None] > 1e-4, (c * a[..., None] + color * (alpha * (1 - a))[..., None]) / np.maximum(total, 1e-4)[..., None], color); alpha = total

concrete, rough, tar = scan('concrete_layers', 1.7), scan('brushed_concrete', 1.1), scan('rubberized_track', .5)
fine = even(rough); grit = even(tar)
# The road: its own, harder-worn asphalt, paler; the footway, an older darker one, resurfaced in two goes.
speck = rng.random((H, W)).astype(np.float32); speck = np.where(speck > .985, 1.5, 1) * (.93 + .14 * rng.random((H, W)).astype(np.float32))
road = smooth(-24.10, -24.13, Y + wander(.6, .008, 1)); lay(np.array((.064, .066, .071), np.float32) * (speck * (.75 + .5 * noise(1.9, 2)) * grit ** .4)[..., None], road * .85)
seam = Y - (-23.02 + wander(2.6, .07, 3) + wander(.35, .02, 4)); walk = smooth(-24.13, -24.10, Y) * smooth(-22.60, -22.62, Y)
lay(np.array((.060, .057, .056), np.float32) * (speck * (.8 + .4 * noise(1.2, 5)) * np.where(seam < 0, .80, 1.02))[..., None], walk * .80)
crack = lambda d, wide: np.exp(-(d / wide) ** 2)
lay(np.full((H, W, 3), .008, np.float32), crack(seam, .010) * smooth(.30, .55, noise(.9, 6)) * walk * .9)
for k in range(15):         # cracks across, from the blocks and into the road
    x = rng.uniform(-39, 9); lay(np.full((H, W, 3), .008, np.float32), crack(X - x - wander(.28, .10, 40 + k) - (Y + 24) * rng.uniform(-.5, .5), .011) * smooth(-25.3, -24.9, Y) * smooth(rng.uniform(-23.6, -22.8), -24.1, Y) * .85)

# The slotted drain: concrete, in lengths, a dark slot down it a third of the way in.
y = Y + 22.47 + wander(3.2, .006, 7); body = smooth(.128, .120, np.abs(y)); lay(np.array((.205, .206, .200), np.float32) * (fine ** .7 * (.80 + .35 * noise(.8, 8)) * (1 - .45 * smooth(.095, .125, np.abs(y))))[..., None], body)
lay(np.full((H, W, 3), .006, np.float32), smooth(.013, .008, np.abs(y - .036))); lay(np.full((H, W, 3), .012, np.float32), smooth(.012, .004, np.abs((X + 40.3) % 2.0 - 1.0)) * body * .9)
lay(np.full((H, W, 3), .012, np.float32), (smooth(.014, .004, np.abs(np.abs(y) - .128))) * .8)

# The gutter: lengths of it end to end, each a little its own colour; silt where the water stands, moss up its
# inner side and in every joint, tyre marks along its lip.
GRATES = (-18.6, -5.2, 7.9); FOOT, LIP = -23.62, -24.115
pan = smooth(LIP - .006, LIP + .006, Y + wander(.09, .006, 21) + wander(2.2, .008, 22)) * smooth(FOOT + .19, FOOT + .17, Y); u = (X + 40) / .605; piece = np.floor(u).astype(int); along = (u - piece - .5) * .605
tones = rng.uniform(.80, 1.15, 120); lean = rng.uniform(-.010, .010, 120); joint = np.abs(np.abs(along + lean[piece % 120] * (Y - FOOT) * 4) - .3025) + wander(.05, .003, 23)
face = np.array((.205, .203, .190), np.float32) * (fine ** 1.1 * even(concrete) ** .7 * tones[piece % 120] * (.74 + .5 * noise(.45, 24)))[..., None]; lay(face, pan)
silt = smooth(.30, .75, noise(.30, 25) * .5 + noise(1.3, 26) * .6) * np.exp(-((Y - FOOT + .13) / .11) ** 2); lay(np.array((.052, .046, .036), np.float32) * (.6 + .8 * grit ** .5)[..., None], pan * silt * .85)
moss = np.clip(np.exp(-((Y - FOOT + .015) / .045) ** 2) * smooth(.35, .70, noise(.16, 27) * .6 + noise(.9, 28) * .5) + np.exp(-(joint / .016) ** 2) * smooth(.45, .75, noise(.35, 29)), 0, 1); lay(np.array((.050, .066, .026), np.float32) * (.6 + .9 * noise(.03, 30))[..., None], pan * moss * .9)
lay(np.full((H, W, 3), .009, np.float32), pan * smooth(.0075, .0025, joint) * .92); lay(np.full((H, W, 3), .010, np.float32), np.exp(-((Y - LIP) / .011) ** 2) * (.5 + .5 * noise(.4, 31)))
lay(np.full((H, W, 3), .020, np.float32), pan * np.exp(-((Y - LIP - .07) / .035) ** 2) * smooth(.50, .85, noise(1.7, 32) * .6 + noise(.12, 33) * .5) * .6)
for k in range(26):         # lengths of it cracked through
    x = rng.uniform(-39, 9); lay(np.full((H, W, 3), .009, np.float32), pan * crack(X - x - wander(.12, .05, 400 + k) - (Y + 23.85) * rng.uniform(-.7, .7), .007) * .9)
for gx in GRATES:           # a grating of steel bars in its frame, over the drop
    u, v = X - gx, Y + 23.865; frame = smooth(.355, .345, np.abs(u)) * smooth(.215, .205, np.abs(v)); lay(np.array((.130, .135, .133), np.float32) * (fine * (.7 + .6 * noise(.1, 34)))[..., None], frame)
    hole = smooth(.318, .312, np.abs(u)) * smooth(.180, .174, np.abs(v)); lay(np.full((H, W, 3), .003, np.float32), hole)
    bars = np.maximum(smooth(.0105, .0065, np.abs((u + 5) % .034 - .017)), smooth(.007, .003, np.abs((v + 5) % .115 - .0575))); lay(np.array((.165, .168, .165), np.float32) * (.6 + .7 * noise(.05, 35))[..., None], hole * bars); lay(np.array((.110, .052, .024), np.float32) * np.ones((H, W, 1), np.float32), frame * smooth(.60, .85, noise(.07, 36) * .6 + noise(.3, 37) * .5) * .7)
# Petals, blown along and caught against the kerb, and about the gratings.
for k in range(5200):
    x = rng.uniform(-39, 9.5) if k > 1500 else GRATES[k % 3] + rng.normal(0, .55); y = FOOT - abs(rng.normal(0, .085 if k % 4 else .30)) - .006
    if rng.random() < .35 + .65 * np.sin(x * 1.3) ** 2:
        i, j = int((Y0 + DEEP - y) / DEEP * H), int((x - X0) / WIDE * W)
        if 0 <= i < H - 4 and 0 <= j < W - 2: c = np.array((.70, .47, .53), np.float32) * rng.uniform(.55, 1.1); h_ = rng.integers(3, 6); color[i:i + h_, j:j + rng.integers(1, 3)] = c; alpha[i:i + h_, j:j + 1] = 1

# The road's edge line, thick paint mostly gone.
paint = smooth(.066, .058, np.abs(Y + 24.56 + wander(1.5, .008, 12))); left = smooth(.42, .62, noise(.055, 13) * .45 + noise(.5, 14) * .35 + rng.random((H, W)) * .30); lay(np.array((.29, .29, .28), np.float32) * (.8 + .3 * fine)[..., None], paint * left * .92)
# Mortar and dirt where posts are let in: the pole, the guards' feet, the sign's.
for px, py, r in ((-9.35, -23.1, .30), *((gx + s * .475, -23.2, .13) for gx in (-10.42, -8.28) for s in (-1, 1)), (-12.5, -23.0, .11)):
    d = np.hypot(X - px, Y - py) + wander(.09, .035, int(abs(px) * 10)); lay((np.array((.150, .146, .136), np.float32) if r < .2 else np.array((.040, .035, .029), np.float32)) * (fine * (.7 + .5 * noise(.12, 15)))[..., None], smooth(r, r - .03, d) * .92); lay(np.full((H, W, 3), .010, np.float32), crack(d - r, .012) * .7)

# The sticker, read from the shop's side: "Do not run out into the roadway!!"
art = Image.new('RGB', (1800, 210), '#e39a24'); d = ImageDraw.Draw(art); f = ImageFont.truetype(FONT, 84); f.set_variation_by_axes([900])
for cx in (150, 1650):
    d.ellipse((cx - 118, 12, cx + 118, 198), fill='#f3efe4', outline='#c3201c', width=22)
    for a, b, w in (((cx - 8, 66), (cx + 6, 116), 30), ((cx + 6, 114), (cx + 46, 158), 16), ((cx + 4, 114), (cx - 46, 150), 16), ((cx - 8, 72), (cx + 44, 92), 12)): d.line((a, b), fill='#1b1a18', width=w)
    d.ellipse((cx - 24, 30, cx + 8, 60), fill='#1b1a18'); d.line((cx - 82, 40, cx + 82, 170), fill='#c3201c', width=18)
d.text((900, 4), 'Do not run out', font=f, fill='#1b1a18', anchor='ma'); d.text((900, 92), 'into the roadway!!', font=f, fill='#1b1a18', anchor='ma')
sx, sy, sw, sh = -18.3, -22.13, 3.0, .35; px = lambda v: round((v - X0) / WIDE * W); py = lambda v: round((Y0 + DEEP - v) / DEEP * H)
box = (px(sx), py(sy + sh / 2), px(sx + sw), py(sy - sh / 2)); a = np.asarray(art.rotate(180).resize((box[2] - box[0], box[3] - box[1]), Image.LANCZOS), np.float32) / 255; full = np.zeros((H, W, 3), np.float32); full[box[1]:box[3], box[0]:box[2]] = np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)
mask = np.zeros((H, W), np.float32); mask[box[1]:box[3], box[0]:box[2]] = 1; lay(full * .72 * (.8 + .3 * grit)[..., None], mask * (1 - .75 * smooth(.74, .84, noise(.05, 16) * .7 + noise(.4, 17) * .3)))

c = np.clip(color, 0, 1); c = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
Image.fromarray((np.dstack([c, np.clip(alpha, 0, 1)]) * 255 + .5).astype('u1'), 'RGBA').save(OUT, quality=78, alpha_quality=80, method=6, exact=True)
