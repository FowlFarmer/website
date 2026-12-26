"""The edge of the road before the Lawson, seen from straight above, after photographs of the real one
(Wikimedia Commons, "河口湖駅前店"): all of it level. From the lot to the road: a sticker asking people not to run
out; a slotted concrete drain, a thin pale strip; a footway of older asphalt with a seam along it; old
concrete blocks, no two in line, some cracked, some patched over, and a grating; a worn white line.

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
road = smooth(-24.33, -24.36, Y + wander(.6, .02, 1)); lay(np.array((.064, .066, .071), np.float32) * (speck * (.75 + .5 * noise(1.9, 2)) * grit ** .4)[..., None], road * .85)
seam = Y - (-23.42 + wander(2.6, .10, 3) + wander(.35, .02, 4)); walk = smooth(-24.36, -24.33, Y) * smooth(-22.60, -22.62, Y)
lay(np.array((.060, .057, .056), np.float32) * (speck * (.8 + .4 * noise(1.2, 5)) * np.where(seam < 0, .80, 1.02))[..., None], walk * .80)
crack = lambda d, wide: np.exp(-(d / wide) ** 2)
lay(np.full((H, W, 3), .008, np.float32), crack(seam, .010) * smooth(.30, .55, noise(.9, 6)) * walk * .9)
for k in range(15):         # cracks across, from the blocks and into the road
    x = rng.uniform(-39, 9); lay(np.full((H, W, 3), .008, np.float32), crack(X - x - wander(.28, .10, 40 + k) - (Y + 24) * rng.uniform(-.5, .5), .011) * smooth(-25.3, -24.9, Y) * smooth(rng.uniform(-23.6, -22.8), -24.1, Y) * .85)

# The slotted drain: concrete, in lengths, a dark slot down it a third of the way in.
y = Y + 22.47 + wander(3.2, .006, 7); body = smooth(.128, .120, np.abs(y)); lay(np.array((.205, .206, .200), np.float32) * (fine ** .7 * (.80 + .35 * noise(.8, 8)) * (1 - .45 * smooth(.095, .125, np.abs(y))))[..., None], body)
lay(np.full((H, W, 3), .006, np.float32), smooth(.013, .008, np.abs(y - .036))); lay(np.full((H, W, 3), .012, np.float32), smooth(.012, .004, np.abs((X + 40.3) % 2.0 - 1.0)) * body * .9)
lay(np.full((H, W, 3), .012, np.float32), (smooth(.014, .004, np.abs(np.abs(y) - .128))) * .8)

# The blocks: each its own length, a little out of line and off square, its corners gone.
x = -40.0; GRATES = (-17.9, -4.6)
while x < 10:
    long = rng.choice((.46, .60, .92, 1.0, .75)) + rng.uniform(-.04, .04); gap = rng.choice((.015, .02, .035, .07, .16), p=(.35, .3, .2, .1, .05)); mid = x + long / 2
    if rng.random() > .05:
        turn, off = rng.uniform(-.025, .025), rng.uniform(-.014, .014); u, v = X - mid, Y + 24.19 - off - turn * (X - mid); near = np.abs(u) < long
        worn = wander(.10, .016, 100 + int(mid * 7) % 90) + wander(.035, .007, 300 + int(mid * 7) % 90); r = .035
        d = np.hypot(np.maximum(np.abs(u) - long / 2 + r, 0), np.maximum(np.abs(v) - .118 + r, 0)) - r + worn; inside = smooth(.006, -.004, d) * near
        tone = rng.uniform(.80, 1.16) * np.array((.176, .186, .176), np.float32) * (fine ** .9 * (.72 + .5 * noise(.35, 9)) * (1 - .50 * smooth(-.030, 0, d)) * (1 + .10 * np.sign(v) * smooth(-.06, -.02, d)))[..., None]
        lay(np.full((H, W, 3), .010, np.float32), smooth(.030, .004, d) * near * .95); lay(tone, inside)
        if rng.random() < .22: lay(np.full((H, W, 3), .010, np.float32), crack(u - rng.uniform(-.2, .2) - wander(.12, .05, 500 + int(mid * 5) % 90) - v * rng.uniform(-.8, .8), .009) * inside)
    x += long + gap
for gx in GRATES:           # a gully's grating, let into the footway against the blocks
    u, v = X - gx, Y + 23.79; frame = (np.abs(u) < .50) & (np.abs(v) < .26); lay(np.full((H, W, 3), .012, np.float32), smooth(.56, .50, np.abs(u)) * smooth(.31, .26, np.abs(v)))
    lay(np.array((.155, .160, .158), np.float32) * fine[..., None], frame * 1.0); hole = (np.abs(u) < .46) & (np.abs(v) < .22); lay(np.full((H, W, 3), .010, np.float32), hole * 1.0)
    bars = smooth(.0085, .0045, np.abs((u + .5 + v * .0) % .032 - .016)); lay(np.array((.135, .140, .138), np.float32) * (.7 + .5 * noise(.2, 11))[..., None], hole * bars); lay(np.array((.230, .235, .232), np.float32) * np.ones((H, W, 1), np.float32), hole * smooth(.010, .004, np.abs((v + .22) % .11 - .055)))

# The road's edge line, thick paint mostly gone.
paint = smooth(.066, .058, np.abs(Y + 24.56 + wander(1.5, .008, 12))); left = smooth(.42, .62, noise(.055, 13) * .45 + noise(.5, 14) * .35 + rng.random((H, W)) * .30); lay(np.array((.29, .29, .28), np.float32) * (.8 + .3 * fine)[..., None], paint * left * .92)
# Mortar and dirt where posts are let in: the pole, the guards' feet, the sign's, the mirror's.
for px, py, r in ((-9.35, -23.1, .30), *((gx + s * .475, -23.2, .13) for gx in (-10.42, -8.28) for s in (-1, 1)), (-12.5, -23.0, .11), (-21.0, -22.92, .13)):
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
