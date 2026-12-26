"""Builds the quests page's view from Yosemite Point (docs/yosemite-point-plan.md).

    python -m venv venv && venv/bin/pip install bpy rasterio pyproj scipy pillow OpenEXR
    venv/bin/python scripts/assets/build-yosemite.py WORK fetch     # lidar, once
    venv/bin/python scripts/assets/build-yosemite.py WORK scans     # rock, trees and sky, once (~1.5 GB)
    venv/bin/python scripts/assets/build-yosemite.py WORK terrain   # mesh + baked picture (half an hour)
    venv/bin/python scripts/assets/build-yosemite.py WORK grade     # only its colours, from the last render
    venv/bin/python scripts/assets/build-yosemite.py WORK figure assets/kitsune/plain.glb
    node scripts/assets/optimize-yosemite.mjs WORK

WORK is a scratch folder outside the repo (the lidar is ~200 MB). `figure` needs a plain copy
of keria.glb (assets/kitsune/README.md says how to make one), and the ledge he sits on (build-ledge.py).

The rock, ground and plants are scans from Poly Haven, and the evening sky a capture from ambientCG (all CC0).

Terrain is USGS 3DEP 1 m lidar (public domain) with the AWS terrain tiles beyond it. It is sampled on
a grid of directions and distances from the viewpoint, so detail lands where the screen needs it,
and nothing within CLEAN_ZONE metres exists to poke into the frame. The light is path-traced once
from the viewpoint and projected back onto the mesh, so the page draws it unlit.
"""
import json
import math
import os
import sys
import urllib.request
import zipfile

import numpy as np

# Left alone, Cycles reserves most of the free memory for rays in flight; this is as quick with 5 GB less.
os.environ.setdefault('CYCLES_CONCURRENT_STATES_MAX', '262144')
os.environ.setdefault('CYCLES_CONCURRENT_STATES_MIN', '65536')

WORK, STAGE = sys.argv[1], sys.argv[2]
os.makedirs(WORK, exist_ok=True)
at = lambda name: os.path.join(WORK, name)
scan = lambda name: os.path.join(WORK, 'scans', name)

VIEWPOINT = (37.75623, -119.59290, 2113 + 2.4)  # latitude, longitude, eye height (m)
CLEAN_ZONE = 420
# The camera the light is baked from: wide enough for every screen shape and the mouse's turn.
# optimize-yosemite.mjs passes it on to the page (yosemiteBackdrop.js) in yosemite.json.
BAKE = dict(yaw=104.7, pitch=-4.5, fov=36.0, width=6528, height=2816)
# Low, and across the view from the right: every ridge catches it, and throws a long shadow leftward.
SUN = dict(azimuth=257.0, elevation=6.0)
SUNLIGHT = (1., .27, .03)
EXPOSURE = .70
MIST = 14000.
# The air, a metre of it up here. Its own molecules scatter blue five times as much as red (Rayleigh's
# law, a fourth power of the wavelength); haze scatters all alike, and lies thickest down in the valley.
# `sun` and `sky`: what each sends into it, by colour, in the render's units.
AIR = dict(blue=np.array((5.2e-6, 12.2e-6, 29.8e-6)) * 1.15, haze=1.1e-5, valley=5e-5, sun=np.array((19., 5.4, .8)), sky=np.array((.26, .42, .80)))
# The land's sky light is the same evening the page shows (skylight()): its sun is at this bearing as
# Blender lays it round; this turns it to ours.
SKY_TURN = 185.6 + 90 - SUN['azimuth']
TILE = ('https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/CA_YosemiteNP_2019_D19/TIFF/'
        'USGS_1M_11_x27y{}_CA_YosemiteNP_2019_D19.tif')
WINDOW = (270300, 4176000, 277600, 4182900)
FAR_TILES = dict(zoom=14, west=-119.66, north=37.79, columns=10, rows=8)


def tile_xy(lat, lon, zoom):
    n = 2 ** zoom
    r = np.radians(lat)
    return (np.asarray(lon) + 180) / 360 * n, (1 - np.log(np.tan(r) + 1 / np.cos(r)) / np.pi) / 2 * n


def fetch():
    import io

    import rasterio
    from PIL import Image
    from rasterio.windows import from_bounds
    parts = []
    west, south, east, north = WINDOW
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif'):
        for tile, low, high in (('419', 4180010, north), ('418', south, 4180010)):
            with rasterio.open('/vsicurl/' + TILE.format(tile)) as source:
                parts.append(source.read(1, window=from_bounds(west, low, east, high, source.transform)))
    near = np.vstack(parts).astype('f4')
    z, cols, rows = FAR_TILES['zoom'], FAR_TILES['columns'], FAR_TILES['rows']
    fx, fy = tile_xy(FAR_TILES['north'], FAR_TILES['west'], z)
    x0, y0 = int(fx), int(fy)
    far = np.zeros((rows * 256, cols * 256), 'f4')
    for j in range(rows):
        for i in range(cols):
            url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x0 + i}/{y0 + j}.png'
            rgb = np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(url, timeout=30).read())).convert('RGB')).astype('f4')
            far[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256] = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
    np.savez(at('elevation.npz'), near=near, far=far, x0=x0, y0=y0)


def scans():
    """Poly Haven's scans and ambientCG's sky, into WORK/scans."""
    def get(url, name):
        if not os.path.exists(scan(name)):
            os.makedirs(os.path.dirname(scan(name)), exist_ok=True)
            request = urllib.request.Request(url, headers={'User-Agent': 'asset-fetch/1.0'})
            with urllib.request.urlopen(request, timeout=600) as source, open(scan(name) + '.part', 'wb') as into:
                while chunk := source.read(1 << 20):
                    into.write(chunk)
            os.rename(scan(name) + '.part', scan(name))
            print(name, flush=True)

    def files(name):
        request = urllib.request.Request('https://api.polyhaven.com/files/' + name, headers={'User-Agent': 'asset-fetch/1.0'})
        return json.load(urllib.request.urlopen(request, timeout=60))
    for name in ('EveningSkyHDRI022B', 'DaySkyHDRI015B'):
        if not os.path.exists(scan(name + '_8K_HDR.exr')):
            get(f'https://ambientcg.com/get?file={name}_8K.zip', name + '_8K.zip')
            with zipfile.ZipFile(scan(name + '_8K.zip')) as held, open(scan(name + '_8K_HDR.exr'), 'wb') as out:
                out.write(held.read(name + '_8K_HDR.exr'))
    for name, size in (('marble_cliff_05', '4k'), ('marble_cliff_04', '2k'), ('marble_cliff_01', '4k'), ('marble_cliff_06', '4k'), ('aerial_rocks_01', '4k'), ('aerial_rocks_04', '4k'), ('rock_boulder_dry', '4k')):
        found = files(name)
        for kind, short in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('Displacement', 'disp')):
            end = 'jpg' if 'jpg' in found[kind][size] else 'png'
            get(found[kind][size][end]['url'], f'{name}_{short}.{end}')
    for name in ('fir_tree_01', 'pine_tree_01', 'shrub_02', 'namaqualand_boulder_02', 'namaqualand_boulder_04', 'namaqualand_boulder_06'):
        blend = files(name)['blend']['1k']['blend']
        get(blend['url'], f'{name}/{name}.blend')
        for path, file in blend.get('include', {}).items():
            get(file['url'], f'{name}/{path}')


# Half Dome's own rock: "Half Dome from near North Dome September 27 2025", Rinaldo21, Wikimedia
# Commons, CC0. Where it was taken is in the file; which way and how wide (degrees, and pixels of
# focal length) were solved from the skyline, which then lands within a few pixels of the lidar's.
FACE = dict(title='Half Dome from near North Dome September 27 2025.jpg',
            latitude=37.76666389, longitude=-119.55841111, yaw=132.651, pitch=3.391, roll=-1.948, focal=3313.5, size=(3024, 4032))
# The dome behind the face, in afternoon sun from our side: "Half Dome late October 2024", Wikimedia Commons, CC0.
# Taken from by Glacier Point: where (UTM, and its height), which way and how wide, solved from the skyline
# too, to within 3 pixels; the flakes and gullies then fall on the lidar's own.
DOME = dict(title='Half Dome late October 2024.jpg', eye=(272959.9, 4178714.6, 2196.8), yaw=65.8676, pitch=2.8102, roll=-.9829, focal=8479.4, size=(6192, 4128))
DOME_CUT = (2200, 1400, 4200, 2900) # the part of it that's kept
# Everything else's: the USGS aerial photograph (NAIP, public domain), a metre to a pixel.
AERIAL = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?'
# (On the photograph drawn 1814 across, from 1850 down it.)
CUTTINGS = dict(streaks=(1262, 128, 1462, 300))
RELIEF = 8.
picture = lambda name: os.path.join(WORK, 'photos', name)


def photos():
    """Downloads the photographs of the real place, and evens out their light so only rock is left."""
    import time
    from concurrent.futures import ThreadPoolExecutor
    from urllib.parse import urlencode
    from PIL import Image, ImageDraw, ImageOps
    from scipy.ndimage import gaussian_filter, uniform_filter
    def blur(values, wide):
        # A wide blur of a small copy is the same picture, and minutes quicker.
        step = max(1, int(wide / 8))
        tall, long = values.shape
        small = np.asarray(Image.fromarray(values.astype('f4')).resize((-(-long // step), -(-tall // step)), Image.BOX))
        return np.asarray(Image.fromarray(gaussian_filter(small, wide / step)).resize((long, tall), Image.BICUBIC))
    os.makedirs(picture(''), exist_ok=True)
    def get(url, name):
        if not os.path.exists(picture(name)):
            request = urllib.request.Request(url, headers={'User-Agent': 'asset-fetch/1.0'})
            data = urllib.request.urlopen(request, timeout=120).read()
            if data[:2] != b'\xff\xd8':
                raise SystemExit(f'{name}: not a picture; try again')
            open(picture(name), 'wb').write(data)
        return ImageOps.exif_transpose(Image.open(picture(name))).convert('RGB')
    linear = lambda image: (np.asarray(image, 'f4') / 255) ** 2.2
    luma = np.array([.2126, .7152, .0722], 'f4')
    walls()
    slab_relief()
    # A stretch of the wall, clear of the great black streak, for the cliffs it doesn't show.
    whole = Image.open(picture('face.png'))
    for name, (left, top, right, bottom) in CUTTINGS.items():
        cut = whole.crop([round(v / .6) + (1850 if i % 2 else 0) for i, v in enumerate((left, top, right, bottom))])
        values = np.asarray(cut, 'f4')
        # Level from end to end, so it can repeat.
        tone = values.mean(-1)
        values = values * (tone.mean() / np.maximum(gaussian_filter(tone, 70, mode='mirror'), 1))[..., None] ** .8
        Image.fromarray(values.clip(0, 255).astype('u1')).resize((cut.width * 2, cut.height * 2), Image.LANCZOS).save(picture(name + '.png'))
    # The aerial photograph, in tiles.
    west, south, east, north = WINDOW
    whole = Image.new('RGB', (east - west, north - south))
    across, down = (east - west) // 4, (north - south) // 4
    def tile(spot):
        i, j = spot
        box = (west + i * across, south + j * down, west + (i + 1) * across, south + (j + 1) * down)
        where = urlencode(dict(bbox=','.join(map(str, box)), bboxSR=26911, imageSR=26911, size=f'{across},{down}', format='jpg', f='image'))
        # The server is often too busy to answer.
        for attempt in range(5):
            try:
                return get(AERIAL + where, f'aerial{i}{j}.jpg')
            except (OSError, SystemExit) as problem:
                print('aerial', i, j, problem, flush=True)
                time.sleep(3 + 3 * attempt)
        raise SystemExit('The aerial photograph is not all here; run this again for the rest')
    spots = [(i, j) for i in range(4) for j in range(4)]
    with ThreadPoolExecutor(3) as several:
        for (i, j), piece in zip(spots, several.map(tile, spots)):
            whole.paste(piece, (i * across, (3 - j) * down))
    light = linear(whole)
    level = np.log(np.maximum(light @ luma, .004))
    # Trees are darker than their surroundings and greener than rock; where shadow lies, no telling.
    shadow = blur((level < -2.9).astype('f4'), 14)
    green = (light[..., 1] * 2 - light[..., 0] - light[..., 2]) / np.maximum(light.sum(-1), .01)
    leafy = (light[..., 1] - light[..., 2]) / np.maximum(light.sum(-1), .01)
    tree = np.clip((green - .02) / .05, 0, 1) * np.clip((leafy - .03) / .05, 0, 1) * np.clip((-1.9 - level) / .5, 0, 1)
    known = 1 - np.clip((shadow - .50) / .25, 0, 1)
    Image.fromarray((np.dstack([gaussian_filter(tree, 3), known, np.clip(gaussian_filter(level, 1.) / 5 + 1, 0, 1)]) * 255).astype('u1')).save(picture('cover.png'), compress_level=1)
    # Woods and soil are dark of themselves; on bare rock, dark is only the shade of whichever morning each
    # strip was flown (their suns disagree). There it keeps a trace, on
    # rock as light as the face's, and the lidar's own shape makes the light.
    detail = (level - blur(level, 70)) * .8
    grows = gaussian_filter(np.clip((leafy - .02) / .05, 0, 1), 2)
    flat = np.exp(detail * grows + (.30 * np.tanh(detail / .5) + .34) * (1 - grows) - 1.5)[..., None]
    tone = light / np.maximum((light @ luma)[..., None], .004)
    tone = tone / np.stack([blur(tone[..., c], 250) for c in range(3)], -1)
    tone = 1 + (tone - 1) * .22
    Image.fromarray((np.clip(flat * tone * np.array([1.06, 1., .86], 'f4'), 0, 1) ** (1 / 2.2) * 255).astype('u1')).save(picture('aerial.png'), compress_level=1)


def walls():
    """Half Dome's rock, from two photographs: its colour (face.png, dome.png) and its cracks and flakes
    (face-relief.png, dome-relief.png). A dark place is the rock's own if it's there in every light: the
    face's great black stain is, and its darker rock under the brow. By a low sun the face is the
    brightest of it, and the dome duller, for all its layers."""
    from PIL import Image, ImageDraw, ImageOps
    from scipy.ndimage import gaussian_filter
    def original(shot, name):
        if not os.path.exists(picture(name)):
            os.makedirs(picture(''), exist_ok=True)
            request = urllib.request.Request('https://commons.wikimedia.org/wiki/Special:FilePath/' + urllib.request.quote(shot['title']), headers={'User-Agent': 'asset-fetch/1.0'})
            open(picture(name), 'wb').write(urllib.request.urlopen(request, timeout=120).read())
        Image.MAX_IMAGE_PIXELS = None
        return ImageOps.exif_transpose(Image.open(picture(name))).convert('RGB')
    luma = np.array([.2126, .7152, .0722], 'f4')
    logs = lambda image: np.log(np.maximum((np.asarray(image, 'f4') / 255) ** 2.2, .002))
    ease = lambda v, most: most * np.tanh(v / most)
    def save(rock, name):
        Image.fromarray((np.clip(rock, 0, 1) ** (1 / 2.2) * 255).astype('u1')).save(picture(name), compress_level=1)

    # The face was all in even shade that afternoon, so its light and dark are the rock's.
    face = original(FACE, 'north-dome.jpg')
    light = logs(face)
    level = light @ luma
    mask = Image.new('L', face.size)
    outline = [(985, 75), (1060, 45), (1150, 55), (1250, 80), (1440, 160), (1560, 262), (1540, 320), (1400, 380), (1290, 490), (1100, 410), (960, 340), (890, 290)]
    ImageDraw.Draw(mask).polygon([(x / .6, y / .6 + 1850) for x, y in outline], fill=255)
    on = gaussian_filter(np.asarray(mask, 'f4') / 255, 6)
    middle = np.median(level[on > .5])
    tone = level - middle
    # (Only the pillars at its left caught the sun.) The stain goes darker still, as a low sun shows it.
    tone = np.where(tone > 0, ease(tone * 1.05, .62), tone * 1.32)
    # (Beyond its brow it shows the dome edge on, in full sun.)
    fine = level - gaussian_filter(level, 45)
    tone = tone * on + (ease(fine * 1.25, .60) - .12) * (1 - on)
    hue = light - level[..., None]
    hue = (hue - np.median(hue[on > .5], 0)) * .42 * (.3 + .7 * on[..., None])
    save(np.exp(hue + tone[..., None]) * np.array([.345, .312, .262], 'f4'), 'face.png')

    dome = original(DOME, 'october.jpg').crop(DOME_CUT)
    light = logs(dome)
    level = gaussian_filter(light @ luma, .8)
    # Its sun's broad light goes, by what's around within a few dozen metres; layers, cracks and streaks stay.
    rock = np.clip((level + 2.4) / .5, 0, 1) # not the sky, nor the face in its shade
    around = lambda size: gaussian_filter(level * rock, size) / np.maximum(gaussian_filter(rock, size), .05)
    tone = (level - around(110)) * 1.25 + (around(110) - around(420)) * .5
    hue = light - (light @ luma)[..., None]
    hue = np.stack([gaussian_filter(hue[..., c], 5) for c in range(3)], -1)
    hue = (hue - np.median(hue[700:1000, 900:1300].reshape(-1, 3), 0)) * .30
    tone = np.where(tone > 0, ease(tone, .55), ease(tone, 1.3))
    save(np.exp(hue + tone[..., None]) * np.array([.262, .236, .200], 'f4'), 'dome.png')
    # A piece of it, for the bare rock that neither photograph shows: level from end to end, so it can repeat.
    left, top, right, bottom = 860, 220, 1240, 600
    piece = np.asarray(Image.open(picture('dome.png')).crop((left, top, right, bottom)), 'f4')
    dull = piece.mean(-1)
    piece = piece * (dull.mean() / np.maximum(gaussian_filter(dull, 60, mode='mirror'), 1))[..., None] ** .9
    Image.fromarray(piece.clip(0, 255).astype('u1')).resize((1520, 1520), Image.LANCZOS).save(picture('bare.png'))
    # Where the sun was on it.
    Image.fromarray((gaussian_filter(np.clip((level + 2.1) / .35, 0, 1), 7) * 255).astype('u1')).save(picture('dome-lit.png'))
    relief_of_photo('face.png', 'face-relief.png', 1800)
    relief_of_photo('dome.png', 'dome-relief.png', 0)


def slab_relief():
    """The rock's slabs and ledges as the lidar has them, a metre apart: finer than the mesh, and lit by our sun.
    RELIEF metres from black to white, as relief_of_photo()'s."""
    from PIL import Image
    from scipy.ndimage import gaussian_filter
    height = np.load(at('elevation.npz'))['near'].astype('f4')
    fine = gaussian_filter(height, .7) - gaussian_filter(height, 7)
    Image.fromarray((np.clip(.5 + fine / RELIEF, 0, 1) * 65535).astype('u2')).save(picture('slabs.png'), compress_level=1)


def relief_of_photo(rock, name, top):
    """The depth of the photographed walls, which the lidar, looking straight down, all but misses:
    thin dark lines are cracks, and lighter rock stands proud of darker, but for the long upright
    streaks, which are only water stains. RELIEF metres from black to white, the rock's face at grey.
    Rock only fills the picture from `top` down."""
    from PIL import Image
    from scipy.ndimage import gaussian_filter, grey_closing
    tone = np.asarray(Image.open(picture(rock)).convert('L'), 'f4') / 255
    level = gaussian_filter(np.log2(np.maximum(tone[top:] ** 2.2, .004)), .8)
    cracks = sum(deep * np.clip(grey_closing(level, (size, size)) - level - .12, 0, 1.2) for size, deep in ((7, .5), (17, .7), (37, .5)))
    level = level - .95 * (gaussian_filter(level, (70, 1.5)) - gaussian_filter(level, (70, 40)))
    band = lambda fine, coarse: gaussian_filter(level, fine) - gaussian_filter(level, coarse)
    depth = np.zeros_like(tone)
    depth[top:] = 1.5 * band(2.5, 9) + 1.7 * band(8, 30) - 1.8 * cracks
    Image.fromarray((np.clip(.5 + depth / RELIEF, 0, 1) * 65535).astype('u2')).save(picture(name))


class Ground:
    """Elevation at UTM coordinates: lidar where it reaches, the coarser tiles beyond."""

    def __init__(self):
        from pyproj import Transformer
        data = np.load(at('elevation.npz'))
        self.near, self.far, self.x0, self.y0 = data['near'], data['far'], int(data['x0']), int(data['y0'])
        self.to_degrees = Transformer.from_crs(26911, 4326, always_xy=True)
        self.eye = Transformer.from_crs(4326, 26911, always_xy=True).transform(VIEWPOINT[1], VIEWPOINT[0])

    def __call__(self, x, y):
        from scipy.ndimage import map_coordinates
        west, south, east, north = WINDOW
        z = map_coordinates(self.near, [north - y - .5, x - west - .5], order=1, mode='nearest')
        out = (x < west + 2) | (x > east - 2) | (y > north - 2) | (y < south + 2)
        lon, lat = self.to_degrees.transform(x[out], y[out])
        fx, fy = tile_xy(lat, lon, FAR_TILES['zoom'])
        z[out] = map_coordinates(self.far, [(fy - self.y0) * 256, (fx - self.x0) * 256], order=1, mode='nearest')
        return z

    def relax_walls(self):
        """The lidar looks straight down, so on a cliff it is a few stray points joined by streaks.
        Smooths those (steeper than about 55 degrees); carve() gives them their rock back."""
        from scipy.ndimage import gaussian_filter
        soft = gaussian_filter(self.near, 5)
        gy, gx = np.gradient(gaussian_filter(self.near, 2))
        wall = gaussian_filter(np.clip((np.hypot(gx, gy) - 1.1) / .8, 0, 1), 3)
        self.near += wall * (soft - self.near)

    def polar(self, azimuths, distances):
        """The surface, eye at the origin (x east, y north, z up). `distances` may differ by column."""
        a, r = np.radians(azimuths)[None, :], distances if distances.ndim == 2 else distances[:, None]
        x, y = r * np.sin(a), r * np.cos(a)
        z = self((x + self.eye[0]).ravel(), (y + self.eye[1]).ravel()).reshape(x.shape) - VIEWPOINT[2]
        # The Earth's curve, less what the air bends back.
        return np.stack([x, y, z - r ** 2 / (2 * 6371000 * 1.16)], -1).astype('f4')

    def as_seen(self, azimuths, rows, farthest=13500):
        """The surface with its rows spread evenly over what the eye sees of it, so a cliff gets as
        many as it is tall on screen, and ground hidden behind a ridge gets few."""
        from scipy.ndimage import gaussian_filter1d, zoom
        coarse = azimuths[::4]
        r = np.concatenate([np.arange(CLEAN_ZONE, 7000, 3.), np.arange(7000, farthest, 12.)])
        p = self.polar(coarse, r)
        rise = np.degrees(np.arctan2(p[..., 2], r[:, None]))
        hidden = rise < np.maximum.accumulate(rise, 0) - .4
        step = np.hypot(np.diff(rise, axis=0), np.diff(np.log(r))[:, None] * 1.2)
        step = gaussian_filter1d(gaussian_filter1d(step * np.where(hidden[1:], .12, 1), 3, axis=0), 2.5, axis=1)
        length = np.vstack([np.zeros(len(coarse)), np.cumsum(step, 0)])
        length /= length[-1]
        even = np.linspace(0, 1, rows)
        d = np.stack([np.interp(even, length[:, i], r) for i in range(len(coarse))], 1)
        across = np.arange(len(azimuths)) / 4
        i = np.minimum(across.astype(int), len(coarse) - 2)
        f = np.minimum(across - i, 1.)
        return self.polar(azimuths, d[:, i] * (1 - f) + d[:, i + 1] * f)


def noise3(x, y, z, seed):
    """Smooth value noise, 0 to 1."""
    table = np.random.default_rng(seed).random(1 << 16).astype('f4')
    i, j, k = (np.floor(v).astype('i8') for v in (x, y, z))
    f, g, h = ((v - n).astype('f4') for v, n in ((x, i), (y, j), (z, k)))
    f, g, h = (t * t * (3 - 2 * t) for t in (f, g, h))
    total = 0
    for di, wi in ((0, 1 - f), (1, f)):
        for dj, wj in ((0, 1 - g), (1, g)):
            for dk, wk in ((0, 1 - h), (1, h)):
                total = total + wi * wj * wk * table[((i + di) * 73856093 ^ (j + dj) * 19349663 ^ (k + dk) * 83492791) & 0xffff]
    return total


def fractal3(x, y, z, seed, octaves=4):
    total, size = 0, .5
    for octave in range(octaves):
        total = total + size * noise3(x, y, z, seed + octave)
        x, y, z, size = x * 2.03 + 5.2, y * 2.03 + 1.3, z * 2.03 + 8.7, size / 2
    return total / (1 - .5 ** octaves)


def in_front(grid):
    """The lower wall that stands in front of the right of Half Dome's foot, 0 to 1, by how it looks
    from here. The photograph of the face catches it only side-on, too blurred to use."""
    x, y, z = np.moveaxis(grid, -1, 0)
    level = np.hypot(x, y)
    azimuth, elevation = np.degrees(np.arctan2(x, y)), np.degrees(np.arctan2(z, level))
    top = np.interp(azimuth, (106.2, 106.55, 107.0, 107.4, 108.2, 108.8, 109.05, 109.75, 110, 111, 112.2, 114), (-5, -1.2, .2, .55, .82, 1.3, 1.8, 2.25, 2.0, 1.75, 1.3, .8))
    return np.clip((top - elevation) / .06 + .5, 0, 1) * (azimuth > 106.2) * ((level > 3000) & (level < 5400))


def half_dome(grid):
    """Where on Half Dome's great face each point is, going by how it looks from here: across it (0 at
    its left corner, 1 at its right), down from its brow (0 to 1 at its foot), and whether it's on it."""
    x, y, z = np.moveaxis(grid, -1, 0)
    level = np.hypot(x, y)
    azimuth, elevation = np.degrees(np.arctan2(x, y)), np.degrees(np.arctan2(z, level))
    brow = np.interp(azimuth, (103.2, 104.3, 105.4, 106.7, 107.8, 108.3), (4.4, 6.0, 5.9, 5.45, 4.5, 3.8))
    across, down = (azimuth - 104.2) / 3.7, (brow - elevation) / 5.9
    soft = lambda t: np.clip(t, 0, 1)
    on = soft((across + .62) / .12) * soft((1.12 - across) / .08) * soft((down + .03) / .03) * soft((1.12 - down) / .1)
    return across, down, on * ((level > 4500) & (level < 6200)) * (1 - in_front(grid))


def stain(grid, wall):
    """Where water runs down the walls and blackens them: long upright streaks, in curtains."""
    x, y, z = np.moveaxis(grid, -1, 0)
    streak = fractal3(x / 15, y / 15, z / 900, 71, 3)
    curtain = fractal3(x / 170, y / 170, z / 420, 81, 3)
    dark = np.clip((streak + .75 * (curtain - .5) - .52) / .12, 0, 1)
    # Half Dome's own, from photographs: the black curtain hung from its brow a third of the way
    # across, ragged at its foot; thinner ones along the rest of the brow; grey, weathered rock low
    # and to the left; and fresh, pale rock to the right of the curtain.
    across, down, on = half_dome(grid)
    fine = fractal3(x / 9, y / 9, z / 800, 91, 3) - .5
    edge = np.abs(across - .33 - .05 * fine) / (.10 + .03 * down)
    curtain = np.clip((1.2 - edge) / .3, 0, 1) * np.clip((.50 + 1.5 * fine - down) / .16, 0, 1)
    curtain = curtain * np.clip(1.0 + 1.1 * fine, .5, 1)
    brow = np.clip((fine * 2.4 + .34 - down * 1.5 + .35 * np.clip((across - .62) / .2, 0, 1)) / .3, 0, 1) * .62
    weathered = np.clip((down - .42 + .3 * fine) / .4, 0, 1) * .34 * np.clip(.7 + 2.4 * fine, 0, 1)
    fresh = np.clip((across - .40) / .05, 0, 1) * np.clip((.74 - across) / .10, 0, 1) * np.clip((.72 + fine - down) / .2, 0, 1)
    own = np.clip(np.maximum(np.maximum(curtain, brow * (1 - .7 * fresh)), weathered), 0, 1)
    return np.minimum(wall * 1.8, 1) * dark * (1 - on) + own * on, on * fresh * np.clip(.75 + 1.5 * fine, 0, 1)


def normals(grid):
    n = np.cross(np.gradient(grid, axis=1), np.gradient(grid, axis=0))
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    return n * np.where(n[..., 2:] < 0, -1, 1)


# The scanned cliffs, and how many metres each is stretched over: Half Dome's face is its own
# photograph, but every other wall and ridge is built from these, their shape as well as their colour.
CLIFFS = dict(columns=('marble_cliff_01', 230, 1.25), blocks=('marble_cliff_06', 165, 1.), ridges=('marble_cliff_06', 520, 1.))


def stands_out(name, size, grid, n, tall=1., across=1024):
    """How far a scanned cliff stands out at each point (about -1 to 1), `size` metres to a repeat,
    laid over the scene from all sides just as Nodes.scan() lays its colour, so the two line up."""
    from PIL import Image
    from scipy.ndimage import gaussian_filter, map_coordinates
    picked = np.asarray(Image.open(scan(name + '_disp.jpg')).convert('L').resize((across, across), Image.LANCZOS), 'f4')
    picked = gaussian_filter((picked - picked.mean()) / (2.2 * picked.std()), 1, mode='wrap')
    x, y, z = grid[..., 0] / size, grid[..., 1] / size, grid[..., 2] / size / tall
    look = lambda u, v: map_coordinates(picked, [(1 - v % 1) * across - .5, u % 1 * across - .5], order=1, mode='grid-wrap')
    weight = np.abs(n) ** 4
    weight /= weight.sum(-1, keepdims=True)
    return (weight[..., 0] * look(np.where(n[..., 0] < 0, 1 - y, y), z) + weight[..., 1] * look(np.where(n[..., 1] > 0, 1 - x, x), z)
            + weight[..., 2] * look(np.where(n[..., 2] > 0, 1 - y, y), x))


def relief_of(cliff, grid, n):
    name, size, tall = CLIFFS[cliff]
    return stands_out(name, size, grid, n, tall)


def far_off(grid):
    """The ridges beyond Half Dome, 0 to 1: past the lidar, where the ground is known only roughly."""
    return np.clip((np.hypot(grid[..., 0], grid[..., 1]) - 5900) / 900, 0, 1)


def carve(grid):
    """Gives the cliffs their granite: sheets that have flaked off in steps with arching edges, and
    the long upright cracks between them. Returns the carved surface and how much of a wall it is."""
    from scipy.ndimage import gaussian_filter
    n = np.stack([gaussian_filter(c, 2.5) for c in np.moveaxis(normals(grid), -1, 0)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    wall = np.clip((.66 - n[..., 2]) / .26, 0, 1)
    x, y, z = np.moveaxis(grid, -1, 0)
    bend = fractal3(x / 190, y / 190, z / 260, 11, 3) - .5
    # Sheets: a slow noise cut into terraces, each a flat plate with a sharp lip.
    sheet = fractal3(x / 170 + bend, y / 170, z / 330 + bend * 1.4, 21, 3) * 9
    plate = np.floor(sheet) + np.clip((sheet % 1 - .86) / .14, 0, 1)
    # Cracks: the creases of a noise stretched up the wall, at two sizes, and coming and going.
    def crack(size, tall, seed, sharp):
        v = noise3(x / size + bend * 2.2, y / size, z / tall, seed)
        there = np.clip((noise3(x / 130, y / 130, z / 170, seed + 7) - .38) / .3, 0, 1)
        return np.clip(1 - np.abs(v - .5) * sharp, 0, 1) ** 1.5 * there
    # The scanned cliffs themselves, one giving way to the other from place to place.
    which = np.clip((fractal3(x / 190, y / 190, z / 190, 65, 4) - .44) / .12, 0, 1)
    relief = 15 + 5 * relief_of('columns', grid, n) * (1 - which) + 3.5 * relief_of('blocks', grid, n) * which
    relief += 2 * plate - 6 * crack(120, 1100, 31, 40) + 9 * (fractal3(x / 130, y / 130, z / 620, 41, 2) - .5)
    # Half Dome's face is sheer: shallow flutes and a few long cracks, not folds.
    on = half_dome(grid)[2]
    sheer = 14 + .5 * plate - 2 * crack(150, 1500, 35, 34) + 1.2 * (fractal3(x / 11, y / 11, z / 500, 43, 2) - .5)
    relief = relief * (1 - on) + sheer * on
    flat = np.stack([n[..., 0], n[..., 1], np.zeros_like(wall)], -1)
    flat /= np.maximum(np.linalg.norm(flat, axis=-1, keepdims=True), 1e-6)
    moved = grid + (flat * (wall * (relief - 15))[..., None]).astype('f4')
    # Far ridges: gullies running down them, and broken granite between.
    far = far_off(grid) * (1 - wall)
    gully = 1 - np.abs(2 * fractal3(x / 520 + bend, y / 520, z / 520, 67, 5) - 1)
    moved[..., 2] += (far * (40 * (gully - .75) + 4 * relief_of('ridges', grid, n))).astype('f4')
    # Its back is the opposite: a stack of curved sheets, each broken off a little short of the last.
    level = np.hypot(x, y)
    back = np.clip((z - 190) / 60, 0, 1) * ((level > 4500) & (level < 6400)) * (1 - on) * (1 - wall)
    course = z / 13 + 5 * fractal3(x / 120, y / 120, z / 90, 53, 4) + .5 * fractal3(x / 14, y / 14, z / 14, 55, 2)
    moved[..., 2] += (back * 2.6 * (course % 1) * np.clip((noise3(x / 70, y / 70, z / 70, 57) - .25) / .3, 0, 1)).astype('f4')
    return moved, wall


def quads(rows, cols):
    i = np.arange(rows * cols).reshape(rows, cols)
    return np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)


def use_graphics_chip(scene):
    """Renders on the graphics chip where there is one (a Mac's, or an NVIDIA card), else the processor."""
    import bpy
    settings = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('METAL', 'OPTIX', 'CUDA'):
        try:
            settings.compute_device_type = kind
        except TypeError:
            continue
        settings.get_devices()
        found = [device for device in settings.devices if device.type == kind]
        for device in settings.devices:
            device.use = device.type == kind
        if found:
            scene.cycles.device = 'GPU'
            print('rendering on', found[0].name, flush=True)
            return
    print('rendering on the processor', flush=True)


def fresh_scene(width, height, samples):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    use_graphics_chip(scene)
    scene.cycles.samples = samples
    scene.render.threads_mode, scene.render.threads = 'FIXED', 4
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 4
    scene.cycles.use_denoising = True
    scene.cycles.sample_clamp_indirect = 4
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = width, height
    # Everything is saved as light, not colour: 16-bit floats, graded afterwards (develop()).
    # The mist pass is how far off each spot is, so the air can go in afterwards too.
    scene.view_layers[0].use_pass_mist = True
    scene.cycles.transparent_max_bounces = 16
    scene.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'
    scene.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '16'
    return scene


def render(scene, name):
    """Renders to WORK/name.exr and returns its linear light, alpha last."""
    import bpy
    scene.render.filepath = at(name + '.exr')
    bpy.ops.render.render(write_still=True)
    return read_light(name)


def read_light(name):
    """The saved render: red, green, blue, coverage, and mist (0 near, 1 at MIST metres)."""
    import OpenEXR
    found = {}
    for part in OpenEXR.File(at(name + '.exr'), separate_channels=True).parts:
        for key, channel in part.channels.items():
            found['.'.join(key.split('.')[-2:])] = channel.pixels.astype('f4')
    return np.dstack([found['Combined.' + c] for c in 'RGBA'] + [found['Mist.Z']])


def add_mesh(scene, vertices, faces, material):
    import bpy
    mesh = bpy.data.meshes.new('mesh')
    mesh.vertices.add(len(vertices))
    mesh.vertices.foreach_set('co', vertices.ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index', faces.ravel().astype('i4'))
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start', np.arange(0, faces.size, 4, dtype='i4'))
    mesh.update()
    mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), bool))
    mesh.materials.append(material)
    item = bpy.data.objects.new('mesh', mesh)
    scene.collection.objects.link(item)
    return item


def add_light(scene, toward_sun, energy, color, angle, sky, sky_strength):
    import bpy
    from mathutils import Vector
    lamp = bpy.data.lights.new('Sun', 'SUN')
    lamp.energy, lamp.color, lamp.angle = energy, color, angle
    item = bpy.data.objects.new('Sun', lamp)
    scene.collection.objects.link(item)
    item.rotation_euler = Vector(toward_sun).to_track_quat('Z', 'Y').to_euler()
    scene.world = bpy.data.worlds.new('Sky')
    scene.world.use_nodes = True
    scene.world.mist_settings.start, scene.world.mist_settings.depth = 0, MIST
    scene.world.mist_settings.falloff = 'LINEAR'
    background = scene.world.node_tree.nodes['Background']
    background.inputs[1].default_value = sky_strength
    if sky == 'photo':
        # The evening sky all round, turned so its own sun stands where ours does.
        tree = scene.world.node_tree
        where, turn, photo = (tree.nodes.new('ShaderNode' + kind) for kind in ('TexCoord', 'Mapping', 'TexEnvironment'))
        if not os.path.exists(at('skylight.exr')):
            skylight()
        photo.image = bpy.data.images.load(at('skylight.exr'))
        turn.inputs['Rotation'].default_value = (0, 0, -math.radians(SKY_TURN))
        tree.links.new(where.outputs['Generated'], turn.inputs[0])
        tree.links.new(turn.outputs[0], photo.inputs[0])
        tree.links.new(photo.outputs[0], background.inputs[0])
    else:
        background.inputs[0].default_value = (*sky, 1)


class Nodes:
    """A few shorthands for building a material's node graph."""

    def __init__(self, name):
        import bpy
        self.material = bpy.data.materials.new(name)
        self.material.use_nodes = True
        self.tree = self.material.node_tree
        self.tree.nodes.clear()
        self.position = self.add('ShaderNodeNewGeometry')

    def add(self, kind, **settings):
        node = self.tree.nodes.new(kind)
        for key, value in settings.items():
            setattr(node, key, value)
        return node

    def put(self, value, socket):
        if hasattr(value, 'is_output'):
            self.tree.links.new(value, socket)
        else:
            socket.default_value = value

    def math(self, operation, a, b):
        node = self.add('ShaderNodeMath', operation=operation)
        self.put(a, node.inputs[0])
        self.put(b, node.inputs[1])
        return node.outputs[0]

    def noise(self, scale, detail, stretch=(1, 1, 1)):
        mapping, node = self.add('ShaderNodeMapping'), self.add('ShaderNodeTexNoise')
        mapping.inputs['Scale'].default_value = stretch
        self.put(self.position.outputs['Position'], mapping.inputs[0])
        self.put(mapping.outputs[0], node.inputs['Vector'])
        node.inputs['Scale'].default_value, node.inputs['Detail'].default_value = scale, detail
        return node.outputs[0]

    def ramp(self, value, low, low_color, high, high_color):
        node = self.add('ShaderNodeValToRGB')
        for stop, position, color in zip(node.color_ramp.elements, (low, high), (low_color, high_color)):
            stop.position, stop.color = position, (*color, 1)
        self.put(value, node.inputs[0])
        return node.outputs[0]

    def mix(self, factor, a, b, blend='MIX'):
        node = self.add('ShaderNodeMix', data_type='RGBA', blend_type=blend)
        for value, index in ((factor, 0), (a, 6), (b, 7)):
            self.put(value, node.inputs[index])
        return node.outputs[2]

    def scan(self, name, size, turn=0., blend=.35, tall=1.):
        """A photographed surface laid over the scene from all sides, `size` metres to a repeat (and
        `tall` times that up a wall, as water streaks it): its colour and its height."""
        import bpy
        place = self.add('ShaderNodeMapping')
        self.put(self.position.outputs['Position'], place.inputs[0])
        place.inputs['Scale'].default_value = (1 / size, 1 / size, 1 / size / tall)
        place.inputs['Rotation'].default_value = (0, 0, turn)
        place.inputs['Location'].default_value = (turn * 1.7, turn * .9, turn * 1.3)
        outputs = []
        for kind in ('diff', 'disp'):
            path = next(scan(f'{name}_{kind}.{end}') for end in ('jpg', 'png') if os.path.exists(scan(f'{name}_{kind}.{end}')))
            node = self.add('ShaderNodeTexImage', projection='BOX', projection_blend=blend)
            node.image = bpy.data.images.load(path, check_existing=True)
            if kind == 'disp':
                node.image.colorspace_settings.name = 'Non-Color'
            self.put(place.outputs[0], node.inputs[0])
            outputs.append(node.outputs[0])
        return outputs

    def tint(self, color, saturation, value):
        node = self.add('ShaderNodeHueSaturation')
        node.inputs['Saturation'].default_value, node.inputs['Value'].default_value = saturation, value
        self.put(color, node.inputs['Color'])
        return node.outputs[0]

    def bump(self, height, strength, distance, under=None):
        node = self.add('ShaderNodeBump')
        node.inputs['Distance'].default_value = distance
        self.put(strength, node.inputs['Strength'])
        self.put(height, node.inputs['Height'])
        if under is not None:
            self.put(under, node.inputs['Normal'])
        return node.outputs[0]


def fractures(n, scale, stretch, width):
    """A net of joints in the rock: 1 along them, 0 between."""
    bent, node, mapping = n.add('ShaderNodeVectorMath', operation='ADD'), n.add('ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE'), n.add('ShaderNodeMapping')
    wobble = n.add('ShaderNodeTexNoise')
    n.put(n.position.outputs['Position'], wobble.inputs['Vector'])
    wobble.inputs['Scale'].default_value, wobble.inputs['Detail'].default_value = scale * .8, 5
    push = n.add('ShaderNodeVectorMath', operation='SCALE')
    n.put(wobble.outputs[1], push.inputs[0])
    push.inputs['Scale'].default_value = .9 / scale
    n.put(n.position.outputs['Position'], bent.inputs[0])
    n.put(push.outputs[0], bent.inputs[1])
    mapping.inputs['Scale'].default_value = stretch
    n.put(bent.outputs[0], mapping.inputs[0])
    n.put(mapping.outputs[0], node.inputs['Vector'])
    node.inputs['Scale'].default_value = scale
    return n.ramp(node.outputs[0], 0., (1, 1, 1), width, (0, 0, 0))


def mountain_material(eye):
    """Photographed rock and ground, each laid on at several sizes, so there is real detail whether a
    wall is one kilometre off or six, and no repeat to be seen."""
    import bpy
    n = Nodes('Mountains')
    fact = lambda name: n.add('ShaderNodeAttribute', attribute_name=name).outputs['Fac']
    wall, wooded, scrub = fact('wall'), fact('wooded'), fact('scrub')
    broad = n.noise(.006, 6)
    near, near_height = n.scan('marble_cliff_05', 26, .4, tall=5.)
    middle, middle_height = n.scan('marble_cliff_05', 170, 1.9, tall=3.)
    far, far_height = n.scan('marble_cliff_05', 830, 3.1)
    split, _ = n.scan('marble_cliff_04', 120, 0.)
    # Each size's light and dark, about its own middle grey, over the finest one's.
    granite = n.tint(near, .55, 1.55)
    for layer, much in ((middle, .75), (far, .7)):
        granite = n.mix(much, granite, n.mix(1., n.tint(layer, .35, 1.), (1.75, 1.75, 1.75, 1), 'MULTIPLY'), 'MULTIPLY')
    cracked = n.math('MULTIPLY', wall, n.ramp(broad, .44, (0, 0, 0), .58, (.8, .8, .8)))
    granite = n.mix(n.math('MULTIPLY', cracked, .55), granite, n.mix(1., n.tint(split, .15, 1.), (1.35, 1.35, 1.35, 1), 'MULTIPLY'), 'MULTIPLY')
    granite = n.mix(n.math('MULTIPLY', fact('stains'), .82), granite, (.055, .05, .055, 1))
    granite = n.mix(n.math('MULTIPLY', fact('fresh'), .32), granite, (.72, .64, .53, 1))
    # Every wall but Half Dome's face, and the far ridges: whole scanned cliffs, greyed to granite,
    # each with a smaller one for its grain, and water streaks cut from the face's photograph.
    def cliff(kind, value, turn=0.):
        name, size, tall = CLIFFS[kind]
        color, height = n.scan(name, size, turn, tall=tall)
        return n.tint(color, .34, value), height
    columns, columns_height = cliff('columns', .74)
    blocky, blocky_height = cliff('blocks', 1.0)
    ridges, ridges_height = cliff('ridges', .86)
    fine, fine_height = n.scan('marble_cliff_06', 31, .6, tall=1.4)
    which_cliff = n.ramp(n.noise(.0052, 5), .44, (0, 0, 0), .56, (1, 1, 1))
    away = n.add('ShaderNodeVectorMath', operation='LENGTH')
    n.put(n.position.outputs['Position'], away.inputs[0])
    far = n.math('DIVIDE', n.math('SUBTRACT', away.outputs['Value'], 5900.), 900.)
    far.node.use_clamp = True
    rock, rock_height = (n.mix(far, n.mix(which_cliff, a, b), c) for a, b, c in ((columns, blocky, ridges), (columns_height, blocky_height, ridges_height)))
    rock = n.mix(.6, rock, n.mix(1., n.tint(fine, .2, 1.), (3.9, 3.9, 3.9, 1), 'MULTIPLY'), 'MULTIPLY')
    streaks = n.add('ShaderNodeTexImage', projection='BOX', projection_blend=.25, extension='MIRROR', interpolation='Cubic')
    streaks.image = bpy.data.images.load(picture('streaks.png'), check_existing=True)
    hung = n.add('ShaderNodeMapping')
    n.put(n.position.outputs['Position'], hung.inputs[0])
    hung.inputs['Scale'].default_value = (1 / 285, 1 / 285, 1 / 420)
    n.put(hung.outputs[0], streaks.inputs[0])
    rock = n.mix(n.math('MULTIPLY', wall, .6), rock, n.mix(1., streaks.outputs[0], (4.4, 4.6, 4.9, 1), 'MULTIPLY'), 'MULTIPLY')
    rock = n.mix(n.math('MULTIPLY', fact('stains'), .5), rock, (.075, .068, .066, 1))
    steep = n.math('MAXIMUM', n.ramp(wall, .25, (0, 0, 0), .60, (1, 1, 1)), far)
    granite = n.mix(steep, granite, rock)
    # Off the walls: broken rock, gravel, grass and scrub, from the air.
    stony, stony_height = n.scan('aerial_rocks_01', 85, .7)
    grassy, grassy_height = n.scan('aerial_rocks_04', 70, 2.2)
    which = n.ramp(n.noise(.011, 7), .42, (0, 0, 0), .58, (1, 1, 1))
    ground = n.mix(which, n.mix(1., n.tint(stony, .55, .8), (1., .92, .80, 1), 'MULTIPLY'), n.mix(1., n.tint(grassy, .6, .9), (1., .88, .72, 1), 'MULTIPLY'))
    patches = n.math('ADD', n.math('MULTIPLY', n.noise(.022, 10), .62), n.math('MULTIPLY', n.noise(.13, 8), .38))
    cover = n.ramp(n.math('ADD', patches, n.math('MULTIPLY', n.math('SUBTRACT', scrub, .5), .34)), .44, (0, 0, 0), .52, (1, 1, 1))
    cover = n.math('MULTIPLY', cover, n.ramp(scrub, .02, (0, 0, 0), .25, (1, 1, 1)))
    cover = n.math('MULTIPLY', cover, n.math('SUBTRACT', 1., n.math('MULTIPLY', far, .55)))
    color = n.mix(cover, granite, ground)
    color = n.mix(n.ramp(n.math('ADD', wooded, n.math('MULTIPLY', n.math('SUBTRACT', patches, .5), 1.1)), .42, (0, 0, 0), .58, (.75, .75, .75)), color, (.045, .036, .022, 1))
    # Then the place itself, wherever a photograph shows it: from above on the slopes, and from
    # across the valley on Half Dome's walls. The scans stay as the grain too fine for either.
    west, south, east, north = WINDOW
    def lay(name, vector, extension='EXTEND'):
        node = n.add('ShaderNodeTexImage', interpolation='Cubic', extension=extension)
        node.image = bpy.data.images.load(picture(name), check_existing=True)
        n.put(vector, node.inputs[0])
        return node.outputs[0]
    # Bare rock, at two sizes and turns, so that no repeat shows: its colour about 1, and its depth.
    def bare(across, turn):
        node = n.add('ShaderNodeTexImage', projection='BOX', projection_blend=.3, extension='MIRROR', interpolation='Cubic')
        node.image = bpy.data.images.load(picture('bare.png'), check_existing=True)
        laid = n.add('ShaderNodeMapping')
        n.put(n.position.outputs['Position'], laid.inputs[0])
        laid.inputs['Scale'].default_value = (1 / across, 1 / across, 1 / (across * 1.5))
        laid.inputs['Rotation'].default_value = (0, 0, turn)
        n.put(laid.outputs[0], node.inputs[0])
        return node.outputs[0]
    broad_rock, near_rock = bare(150, .5), bare(58, 2.1)
    bare_rock = n.mix(.6, n.mix(1., broad_rock, (3.9, 4.3, 5.1, 1), 'MULTIPLY'), n.mix(1., near_rock, (3.9, 4.3, 5.1, 1), 'MULTIPLY'), 'MULTIPLY')
    place = n.add('ShaderNodeMapping')
    n.put(n.position.outputs['Position'], place.inputs[0])
    place.inputs['Scale'].default_value = (1 / (east - west), 1 / (north - south), 1)
    place.inputs['Location'].default_value = ((eye[0] - west) / (east - west), (eye[1] - south) / (north - south), 0)
    grain = n.mix(1., n.tint(near, .2, 1.), (1.9, 1.9, 1.9, 1), 'MULTIPLY')
    shown = fact('shown')
    color = n.mix(n.math('MULTIPLY', fact('above'), .85), color, n.mix(.45, n.mix(n.math('MULTIPLY', fact('slab'), .6), lay('aerial.png', place.outputs[0]), (.255, .230, .196, 1)), grain, 'MULTIPLY'))
    dome_spot = n.add('ShaderNodeAttribute', attribute_name='dome_spot').outputs['Vector']
    color = n.mix(fact('dome'), color, n.mix(.25, lay('dome.png', dome_spot), grain, 'MULTIPLY'))
    face = lay('face.png', n.add('ShaderNodeAttribute', attribute_name='spot').outputs['Vector'])
    color = n.mix(shown, color, n.mix(.3, face, grain, 'MULTIPLY'))
    color = n.mix(n.math('MULTIPLY', fact('open'), .85), color, bare_rock, 'MULTIPLY')
    face_depth = lay('face-relief.png', n.add('ShaderNodeAttribute', attribute_name='spot').outputs['Vector'])
    face_depth.node.image.colorspace_settings.name = 'Non-Color'
    slab, slab_height = n.scan('marble_cliff_05', 64, .8, tall=1.8)
    made_up = n.math('SUBTRACT', 1., n.math('MULTIPLY', shown, .8))
    smooth = n.math('MULTIPLY', made_up, n.math('SUBTRACT', 1., n.math('MULTIPLY', steep, .75)))
    height = n.mix(cover, near_height, n.mix(which, stony_height, grassy_height))
    normal = n.bump(far_height, n.math('MULTIPLY', smooth, .8), 22)
    normal = n.bump(middle_height, n.math('MULTIPLY', smooth, .9), 5.5, normal)
    normal = n.bump(height, n.math('MULTIPLY', made_up, .9), 1.3, normal)
    carved = n.math('MULTIPLY', steep, made_up)
    normal = n.bump(rock_height, n.math('MULTIPLY', carved, .55), 9, normal)
    normal = n.bump(fine_height, n.math('MULTIPLY', carved, .6), 2., normal)
    slabs = lay('slabs.png', place.outputs[0])
    slabs.node.image.colorspace_settings.name = 'Non-Color'
    normal = n.bump(slabs, n.math('MULTIPLY', fact('ledges'), .9), RELIEF, normal)
    # (Its light and dark stand for its height, as in relief_of_photo().)
    open_rock = fact('open')
    normal = n.bump(broad_rock, n.math('MULTIPLY', open_rock, .85), 16., normal)
    normal = n.bump(near_rock, n.math('MULTIPLY', open_rock, .7), 6., normal)
    dome_depth = lay('dome-relief.png', dome_spot)
    dome_depth.node.image.colorspace_settings.name = 'Non-Color'
    normal = n.bump(dome_depth, n.math('MULTIPLY', fact('dome'), .9), RELIEF, normal)
    normal = n.bump(slab_height, n.math('MULTIPLY', n.math('MULTIPLY', shown, fact('rough')), 1.), 2.6, normal)
    normal = n.bump(face_depth, n.math('MULTIPLY', n.math('MULTIPLY', shown, fact('rough')), .68), RELIEF, normal)
    surface, output = n.add('ShaderNodeBsdfPrincipled'), n.add('ShaderNodeOutputMaterial')
    n.put(color, surface.inputs['Base Color'])
    surface.inputs['Roughness'].default_value = .82
    surface.inputs['Specular IOR Level'].default_value = .35
    n.put(normal, surface.inputs['Normal'])
    n.put(surface.outputs[0], output.inputs[0])
    return n.material


# Green needles, even in the shade of a pink evening.
PINES = (1.35, 2.3, 1.25)


def scanned(name, wanted, size='height', tint=None):
    """Scanned plants or rocks as a collection to instance: every object whose name ends in one of
    `wanted`, standing on the ground, one metre tall (or across), its colours multiplied by `tint`."""
    import bpy
    from mathutils import Matrix
    path = scan(f'{name}/{name}.blend')
    images = set(bpy.data.images)
    with bpy.data.libraries.load(path) as (found, taken):
        taken.objects = [item for item in found.objects if item.endswith(wanted)]
    for image in set(bpy.data.images) - images:
        if image.filepath.startswith('//'):
            image.filepath = os.path.join(os.path.dirname(os.path.abspath(path)), image.filepath[2:])
    chosen = []
    for item in taken.objects:
        if item is None or item.type != 'MESH':
            continue
        points = np.empty(len(item.data.vertices) * 3, 'f4')
        item.data.vertices.foreach_get('co', points)
        points = points.reshape(-1, 3)
        low, high = points.min(0), points.max(0)
        scale = 1 / ((high - low)[2] if size == 'height' else max((high - low)[:2]))
        middle = (low + high) / 2 if size != 'height' else np.array([0, 0, 0])
        item.data.transform(Matrix.Scale(scale, 4) @ Matrix.Translation((-middle[0], -middle[1], -low[2])))
        item.matrix_world = Matrix.Identity(4)
        chosen.append(item)
    for material in {slot.material for item in chosen for slot in item.material_slots if slot.material and slot.material.use_nodes} if tint else ():
        tree = material.node_tree
        for surface in [node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED']:
            for link in list(surface.inputs['Base Color'].links):
                times = tree.nodes.new('ShaderNodeVectorMath')
                times.operation = 'MULTIPLY'
                times.inputs[1].default_value = tint
                tree.links.new(link.from_socket, times.inputs[0])
                tree.links.new(times.outputs[0], surface.inputs['Base Color'])
    return chosen


def collect(name, items):
    import bpy
    into = bpy.data.collections.new(name)
    for item in items:
        into.objects.link(item)
    print(name, [(item.name, len(item.data.polygons)) for item in items], flush=True)
    return into


def plant(scene, places, heights, plants):
    """One of `plants`, instanced, at each of `places`."""
    import bpy
    mesh = bpy.data.meshes.new('Forest')
    mesh.vertices.add(len(places))
    mesh.vertices.foreach_set('co', places.astype('f4').ravel())
    mesh.attributes.new('tall', 'FLOAT', 'POINT').data.foreach_set('value', heights.astype('f4'))
    item = bpy.data.objects.new('Forest', mesh)
    scene.collection.objects.link(item)
    tree = bpy.data.node_groups.new('Plant', 'GeometryNodeTree')
    tree.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    tree.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    add = tree.nodes.new
    start, end, points, put = add('NodeGroupInput'), add('NodeGroupOutput'), add('GeometryNodeMeshToPoints'), add('GeometryNodeInstanceOnPoints')
    kinds, tall, spin = add('GeometryNodeCollectionInfo'), add('GeometryNodeInputNamedAttribute'), add('FunctionNodeRandomValue')
    kinds.inputs['Collection'].default_value = plants
    kinds.inputs['Separate Children'].default_value = True
    kinds.inputs['Reset Children'].default_value = True
    tall.data_type, tall.inputs['Name'].default_value = 'FLOAT', 'tall'
    spin.data_type = 'FLOAT_VECTOR'
    spin.inputs[0].default_value, spin.inputs[1].default_value = (-.04, -.04, 0), (.04, .04, 6.283)
    put.inputs['Pick Instance'].default_value = True
    link = tree.links.new
    link(start.outputs[0], points.inputs[0])
    link(points.outputs[0], put.inputs['Points'])
    link(kinds.outputs[0], put.inputs['Instance'])
    link(spin.outputs[0], put.inputs['Rotation'])
    link(tall.outputs[0], put.inputs['Scale'])
    link(put.outputs[0], end.inputs[0])
    item.modifiers.new('Plant', 'NODES').node_group = tree


def photographed(ground, grid, shot=FACE, bearings=(100., 162.)):
    """Where each point falls in a photograph of Half Dome (across and up, 0 to 1), and how
    much to trust it there: not behind anything, not edge-on, not at the picture's edge."""
    from pyproj import Transformer
    from scipy.ndimage import gaussian_filter, map_coordinates
    if 'eye' in shot:
        west, north, eye = shot['eye']
    else:
        west, north = Transformer.from_crs(4326, 26911, always_xy=True).transform(shot['longitude'], shot['latitude'])
        eye = float(ground(np.array([west]), np.array([north]))[0]) + 1.7
    bend = lambda r: r ** 2 / (2 * 6371000 * 1.16)
    x, y = grid[..., 0] + ground.eye[0] - west, grid[..., 1] + ground.eye[1] - north
    z = grid[..., 2] + bend(np.hypot(grid[..., 0], grid[..., 1])) + VIEWPOINT[2] - eye
    level = np.hypot(x, y)
    azimuth, elevation = np.degrees(np.arctan2(x, y)), np.degrees(np.arctan2(z - bend(level), level))
    # The skyline so far, out along every bearing from that camera.
    bearings, r = np.arange(*bearings, .04), np.arange(150., 7000., 4.)
    a = np.radians(bearings)
    px, py = west + r[:, None] * np.sin(a), north + r[:, None] * np.cos(a)
    rise = np.degrees(np.arctan2(ground(px.ravel(), py.ravel()).reshape(px.shape) - eye - bend(r)[:, None], r[:, None]))
    skyline = np.maximum.accumulate(rise, 0)
    column = (azimuth - bearings[0]) / .04
    before = map_coordinates(skyline, [(level - 45 - r[0]) / 4, column], order=1, mode='nearest')
    near = map_coordinates(skyline[int(1500 / 4)], [column.ravel()], order=1, mode='nearest').reshape(column.shape)
    trust = np.clip((elevation - before + .22) / .15, 0, 1) * np.clip((elevation - near - .35) / .3, 0, 1) * (level > 1600)
    n = normals(grid)
    n = np.stack([gaussian_filter(c, 2) for c in np.moveaxis(n, -1, 0)], -1)
    facing = -(n[..., 0] * x + n[..., 1] * y + n[..., 2] * z) / np.sqrt(x * x + y * y + z * z)
    # (Seen edge on, a photograph's only a smear. The dome's own rock stands in for it there.)
    trust *= np.clip((facing - (.10 if shot is FACE else .30)) / .22, 0, 1)
    # Through its lens.
    yaw, pitch, roll = np.radians([shot['yaw'], shot['pitch'], shot['roll']])
    ahead = np.array([math.sin(yaw) * math.cos(pitch), math.cos(yaw) * math.cos(pitch), math.sin(pitch)])
    aside = np.array([math.cos(yaw), -math.sin(yaw), 0])
    v = np.stack([x, y, z - bend(level)], -1)
    depth = np.maximum(v @ ahead, 1)
    h, k = v @ aside / depth, v @ np.cross(aside, ahead) / depth
    wide, tall = shot['size']
    u = .5 + shot['focal'] * (h * math.cos(roll) + k * math.sin(roll)) / wide
    w = .5 + shot['focal'] * (k * math.cos(roll) - h * math.sin(roll)) / tall
    inside = np.clip(np.minimum(u, 1 - u) / .035, 0, 1)
    if shot is not FACE:
        return u, w, gaussian_filter((trust * inside * (depth > 1)).astype('f4'), 1.5)
    # A pine stood in front at its left edge, and more along the bottom right.
    inside *= np.clip((u - .10) / .03, 0, 1) * (1 - np.clip((u - .80) / .04, 0, 1) * np.clip((.34 - w) / .02, 0, 1))
    return u, w, gaussian_filter((trust * inside * (depth > 1)).astype('f4'), 1.5)


def from_above(ground, grid):
    """What the aerial photograph shows at each point: how much is trees, and whether it can be told
    (not in shadow, and inside the picture)."""
    from PIL import Image
    from scipy.ndimage import map_coordinates
    west, south, east, north = WINDOW
    x, y = grid[..., 0] + ground.eye[0], grid[..., 1] + ground.eye[1]
    cover = np.asarray(Image.open(picture('cover.png'))).astype('f4') / 255
    look = lambda c: map_coordinates(cover[..., c], [north - y, x - west], order=1, mode='nearest')
    within = np.clip(np.minimum(np.minimum(x - west, east - x), np.minimum(y - south, north - y)) / 120, 0, 1)
    return look(0), look(1) * within


def woods(x, y, z, up):
    """How wooded the ground is, 0 to 1: gentler slopes, in stands, thinning towards the high domes."""
    stands = fractal3(x / 210, y / 210, z / 210, 61, 5)
    slope = np.clip((up - .70) / .16, 0, 1)
    thin = np.clip((z + 40) / 420, 0, 1) * .30
    return np.clip((stands - .37 - thin) / .13, 0, 1) * slope


def direction(azimuth, elevation):
    a, e = math.radians(azimuth), math.radians(elevation)
    return math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)


def develop(light, exposure=1.):
    """Grades linear light into the screen's colours, like a film print: local contrast, a contrast
    curve around mid grey, a filmic shoulder, then shadows cooled and highlights warmed."""
    from scipy.ndimage import gaussian_filter
    luma = np.array([.2126, .7152, .0722], 'f4')
    # White balance first: granite is grey, so its warmth should be the sun's alone.
    light = np.maximum(light * np.array([1., 1., 1.], 'f4'), 1e-5) * exposure
    # Clarity: lifts what differs from its surroundings, at the scale of a buttress and of a crack.
    stops = np.log2(light @ luma)
    size = light.shape[1] / 5632 * (1 if light.shape[1] > 3000 else 4)
    detail = .14 * (stops - gaussian_filter(stops, 46 * size)) + .20 * (stops - gaussian_filter(stops, 5 * size))
    light = light * 2 ** np.clip(detail, -.8, .55)[..., None]
    light = .18 * (light / .18) ** 1.12
    # ACES, as fitted by Stephen Hill: bright colours roll off towards white instead of clipping.
    into = np.array([[.59719, .35458, .04823], [.07600, .90834, .01566], [.02840, .13383, .83777]], 'f4')
    back = np.array([[1.60475, -.53108, -.07367], [-.10208, 1.10813, -.00605], [-.00327, -.07276, 1.07602]], 'f4')
    v = light @ into.T
    v = (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081)
    v = np.clip(v @ back.T, 0, 1)
    v = np.where(v <= .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-6) ** (1 / 2.4) - .055)
    tone = (v @ luma)[..., None]
    v = tone + (v - tone) * 1.14
    v = v + (1 - tone) ** 3 * np.array([.046, .052, .074], 'f4') + tone ** 2 * np.array([.018, .004, -.020], 'f4')
    return np.clip(v, 0, 1)


def bleed(rgb, alpha):
    """Spreads the picture past its edges, so filtering at a skyline never samples empty pixels."""
    from scipy.ndimage import distance_transform_edt
    nearest = distance_transform_edt(alpha < .98, return_distances=False, return_indices=True)
    return rgb[nearest[0], nearest[1]]


STRIPS, OVERLAP = 8, 24


def layout():
    """Works out the whole landscape once (the ground, what grows and lies on it, and the page's mesh)
    and saves it, for the renders to take what they need from."""
    ground = Ground()
    ground.relax_walls()
    half = math.degrees(math.atan(math.tan(math.radians(BAKE['fov'] / 2)) * BAKE['width'] / BAKE['height']))
    first, last = BAKE['yaw'] - half - 1.5, BAKE['yaw'] + half + 1.5
    azimuths = np.arange(first, last, .03)
    grid = ground.as_seen(azimuths, 1500)
    across, height, shown = photographed(ground, grid)
    shown = shown * (1 - in_front(grid))
    trees, known = from_above(ground, grid)
    carved, wall = carve(grid)
    # Where the photograph has the real cracks and flakes, most of the made-up ones go.
    n = normals(grid)
    grid = grid + (carved - grid) * (1 - .72 * shown)[..., None]
    # In their place its own, cut out of the wall as deep as the photograph tells.
    from PIL import Image
    from scipy.ndimage import gaussian_filter, map_coordinates
    relief = gaussian_filter(np.asarray(Image.open(picture('face-relief.png')), 'f4') / 65535 - .5, 1.6) * RELIEF
    depth = map_coordinates(relief, [(1 - height) * relief.shape[0] - .5, across * relief.shape[1] - .5], order=1, mode='nearest')
    # Half Dome's face is one flat sheet, stained and finely cracked; only the pillars leaning on
    # its left shoulder stand out.
    along, _, on = half_dome(grid)
    pillars = on * np.clip((.02 - along) / .08, 0, 1)
    rough = 1 - .68 * on + 1.1 * pillars
    ribs = pillars * wall * 4 * relief_of('columns', grid, n)
    grid = grid + (n * (np.where(depth < 0, .75, .45) * depth * shown * wall * rough + ribs)[..., None]).astype('f4')
    up = normals(grid)[..., 2]
    wooded = woods(*np.moveaxis(grid, -1, 0), up) * (1 - wall)
    wooded = wooded * (1 - known) + np.clip(trees * 1.7, 0, 1) * np.clip((up - .5) / .2, 0, 1) * known
    # Half Dome itself is bare.
    level = np.hypot(grid[..., 0], grid[..., 1])
    bald = np.clip((grid[..., 2] - 215) / 60, 0, 1) * ((level > 4500) & (level < 6400))
    wooded *= 1 - bald
    distant = far_off(grid)
    wooded = wooded * (1 - .35 * distant)
    above = known * (1 - wall) * np.clip((up - .45) / .25, 0, 1) * (1 - .6 * distant)

    # Scrub and soil hold wherever it isn't steep, and give out towards the bare high domes.
    scrub = np.clip((up - .62) / .26, 0, 1) * (1 - wall) * (1 - .75 * np.clip((grid[..., 2] - 230) / 200, 0, 1))
    scrub *= 1 - bald
    # A forest: spots at random over the ground, kept where it's wooded and the eye can see them.
    rng = np.random.default_rng(5)
    count = round(63700 * (last - first))
    spots_a, spots_r = rng.uniform(first, last, count), np.sqrt(rng.uniform(CLEAN_ZONE ** 2, 11200 ** 2, count))
    column = np.clip(((spots_a - first) / .03).round().astype(int), 0, len(azimuths) - 1)
    reach = np.hypot(grid[..., 0], grid[..., 1])
    rise = np.degrees(np.arctan2(grid[..., 2], reach))
    skyline = np.maximum.accumulate(rise, 0)
    order = np.argsort(column)
    row = np.zeros(count, int)
    edges = np.searchsorted(column[order], np.arange(len(azimuths) + 1))
    for c in range(len(azimuths)):
        mine = order[edges[c]:edges[c + 1]]
        row[mine] = np.clip(np.searchsorted(reach[:, c], spots_r[mine]), 0, grid.shape[0] - 1)
    tall = rng.uniform(11, 30, count) * rng.uniform(.75, 1, count)
    canopy = rise[row, column] + np.degrees(tall / spots_r) > skyline[row, column] - .05
    keep = canopy & (rng.random(count) < wooded[row, column] * .95 + .012 * ((up[row, column] > .75) & (level[row, column] < 4300)) + .05 * distant[row, column] * (up[row, column] > .6))
    places = grid[row, column][keep] - np.array([0, 0, 1.], 'f4')
    tall = tall[keep] * np.where(places[:, 2] > 250, .6, 1)
    bushes = canopy & ~keep & (rng.random(count) < .55 * scrub[row, column]) & (spots_r < 5200)
    shrubs, low = grid[row, column][bushes] - np.array([0, 0, .3], 'f4'), rng.uniform(1.5, 5.5, count)[bushes]
    loose = canopy & ~keep & ~bushes & (spots_r < 3200) & (rng.random(count) < .10 * (up[row, column] > .68))
    stones, wide = grid[row, column][loose] - np.array([0, 0, .4], 'f4'), (1.2 + 6 * rng.random(count) ** 5)[loose]
    print('trees', len(places), 'shrubs', len(shrubs), 'boulders', len(stones), flush=True)

    # For the page: the same surface on a coarser grid, without what no view can see, and lifted
    # to the treetops, so the picture's trees have something to stand on along a skyline.
    shell = grid.copy()
    lift = np.zeros(wooded.shape, 'f4')
    np.maximum.at(lift, (row[keep], column[keep]), tall)
    from scipy.ndimage import maximum_filter
    reach_across = 9
    shell[..., 2] += np.minimum(maximum_filter(lift, (15, reach_across)), 30) * 1.05
    rows, columns = np.arange(0, grid.shape[0], 3), np.arange(0, len(azimuths), 4)
    page = shell[np.ix_(rows, columns)]
    rise = np.degrees(np.arctan2(page[..., 2], np.hypot(page[..., 0], page[..., 1])))
    faces = quads(*rise.shape)
    seen = (rise > np.maximum.accumulate(rise, axis=0) - .8) & (rise > -26)
    faces = faces[seen.ravel()[faces].any(axis=1)]
    page.reshape(-1, 3).astype('<f4').tofile(at('terrain.positions'))
    np.concatenate([faces[:, [0, 1, 2]], faces[:, [0, 2, 3]]]).astype('<u4').tofile(at('terrain.indices'))
    json.dump(BAKE, open(at('bake.json'), 'w'))
    stains, fresh = stain(grid, wall)
    # The rest of the way round, coarser: out of sight, but it throws the evening's shadows.
    rest = ground.polar(np.linspace(last - .5, first + 360.5, 420),
                        np.concatenate([np.arange(CLEAN_ZONE, 3000, 25.), np.arange(3000, 8000, 60.)]))
    small = lambda a: np.asarray(a, 'f4')
    np.savez(at('layout.npz'), azimuths=azimuths, eye=ground.eye, rest=small(rest), grid=small(grid),
             **{'on_' + k: small(v) for k, v in dict(wall=wall, wooded=wooded, stains=stains, fresh=fresh, scrub=scrub,
                                                    shown=shown, above=above, rough=rough / 2, across=across, height=height).items()},
             trees=small(np.c_[places, tall]), shrubs=small(np.c_[shrubs, low]), stones=small(np.c_[stones, wide]))


def terrain(samples=28):
    """The whole picture, a strip at a time, each in a process of its own: so little of the
    landscape is in memory at once, and a run that is stopped carries on where it was."""
    import subprocess
    if not os.path.exists(at('layout.npz')):
        layout()
    width = BAKE['width']
    whole = np.zeros((BAKE['height'], width, 5), 'f4')
    weight = np.zeros(width, 'f4')
    for i in range(STRIPS):
        begin, end = max(0, i * width // STRIPS - OVERLAP), min(width, (i + 1) * width // STRIPS + OVERLAP)
        name = f'strip{i}'
        if not os.path.exists(at(name + '.exr')) or os.path.getmtime(at(name + '.exr')) < os.path.getmtime(at('layout.npz')):
            print('strip', i + 1, 'of', STRIPS, flush=True)
            subprocess.run([sys.executable, __file__, WORK, 'strip', name, f'{begin / width + 1e-7},{end / width + 1e-7},0,1', str(samples)], check=True)
        light = read_light(name)
        fade = np.minimum(np.minimum(np.arange(end - begin) + 1, np.arange(end - begin)[::-1] + 1) / (2 * OVERLAP), 1)
        if begin == 0:
            fade[:width // STRIPS // 2] = 1
        if end == width:
            fade[-(width // STRIPS // 2):] = 1
        whole[:, begin:end] += light * fade[None, :, None]
        weight[begin:end] += fade
    np.save(at('terrain.npy'), (whole / weight[None, :, None]).astype('f2'))
    grade()


def picture_of(part, scale, samples, name):
    """Renders this much of the view (left, right, bottom, top, 0 to 1)."""
    import bpy
    from mathutils import Vector
    from PIL import Image
    from scipy.ndimage import gaussian_filter, map_coordinates
    if not os.path.exists(at('layout.npz')):
        layout()
    plan = np.load(at('layout.npz'))
    azimuths, eye = plan['azimuths'], plan['eye']
    half = math.tan(math.radians(BAKE['fov'] / 2)) * BAKE['width'] / BAKE['height']
    across = lambda t: BAKE['yaw'] + math.degrees(math.atan((t * 2 - 1) * half))
    # A little more than is in the picture, most of it on the side the sun throws shadows from.
    first, last = across(part[0]) - 1, across(part[1]) + 3
    mine = slice(*np.searchsorted(azimuths, (first, last)))
    def around(name):
        found = plan[name]
        bearing = np.degrees(np.arctan2(found[:, 0], found[:, 1]))
        found = found[(bearing > first) & (bearing < last)]
        return found[:, :3], found[:, 3]

    # Half Dome behind its face is one bare slab: all of it granite as the lidar has it, with none of the made-up
    # cliffs, nor the face's photograph, which sees it edge on and in another sun.
    grid = plan['grid'][:, mine]
    on = {k: plan['on_' + k][:, mine] for k in ('wall', 'wooded', 'stains', 'fresh', 'scrub', 'shown', 'above', 'rough', 'across', 'height')}
    level, bearing = np.hypot(grid[..., 0], grid[..., 1]), np.degrees(np.arctan2(grid[..., 0], grid[..., 1]))
    soft = lambda v: gaussian_filter(np.clip(v, 0, 1), 2)
    # (The face is only what's steep: not the level summit behind its brow.)
    great = half_dome(grid)[2] * np.clip((.80 - normals(grid)[..., 2]) / .25, 0, 1)
    slab = soft((grid[..., 2] - 100) / 50) * ((level > 4500) & (level < 6400)) * soft((bearing - 101.6) / .9) * soft(1 - great)
    # (Where it steepens the lidar's a few stray points, so its ledges fade out.)
    steepness = normals(grid)[..., 2]
    on['ledges'] = soft(np.maximum(on['above'], slab) * np.clip((steepness - .55) / .25, 0, 1))
    on['above'], on['slab'] = on['above'] + (1 - on['above']) * slab, slab
    for k in ('wall', 'scrub'):
        on[k] = on[k] * (1 - slab)
    # What the second photograph shows of it.
    u, w, seen = photographed(Ground(), grid, DOME, (45., 90.))
    left, top, right, bottom = DOME_CUT
    wide, tall = DOME['size']
    on['dome_across'], on['dome_height'] = (u * wide - left) / (right - left), 1 - ((1 - w) * tall - top) / (bottom - top)
    sunny = np.asarray(Image.open(picture('dome-lit.png')), 'f4') / 255
    found = map_coordinates(sunny, [(1 - on['dome_height']) * sunny.shape[0] - .5, on['dome_across'] * sunny.shape[1] - .5], order=1, mode='constant')
    on['dome'] = slab * soft((seen * found - .35) / .4)
    # Elsewhere on it, and by its brow, the first.
    on['shown'] = on['shown'] * (1 - on['dome']) * (1 - slab * np.clip((normals(grid)[..., 2] - .55) / .25, 0, 1))
    # What's left with no photograph worth the name: it wears the dome's own rock (mountain_material()'s `bare`).
    on['open'] = (1 - on['dome']) * soft(1 - great * 1.2) * (1 - np.clip(on['wooded'] * 1.2, 0, 1)) * (1 - .85 * np.clip((on['wall'] - .25) / .35, 0, 1))

    scene = fresh_scene(int(BAKE['width'] * scale), int(BAKE['height'] * scale), samples)
    material = mountain_material(eye)

    def rock(points, wall, wooded, stains, fresh, scrub, shown=None, above=None, rough=None, slab=None, ledges=None, dome=None, open=None, dome_across=None, dome_height=None, across=None, height=None):
        mesh = add_mesh(scene, points.reshape(-1, 3), quads(*points.shape[:2]), material).data
        for name, values in (('wall', wall), ('wooded', wooded), ('stains', stains), ('fresh', fresh), ('scrub', scrub), ('shown', shown), ('above', above), ('rough', rough), ('slab', slab), ('ledges', ledges), ('dome', dome), ('open', open)):
            if values is None:
                continue
            mesh.attributes.new(name, 'FLOAT', 'POINT').data.foreach_set('value', values.astype('f4').ravel())
        if across is not None:
            spot = np.stack([across, height, np.zeros_like(across)], -1).astype('f4')
            mesh.attributes.new('spot', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', spot.ravel())
            spot = np.stack([dome_across, dome_height, np.zeros_like(across)], -1).astype('f4')
            mesh.attributes.new('dome_spot', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', spot.ravel())
    rock(grid, **on)
    rest = plan['rest']
    rock(rest, np.zeros(rest.shape[:2]), np.ones(rest.shape[:2]), np.zeros(rest.shape[:2]), np.zeros(rest.shape[:2]), np.ones(rest.shape[:2]))
    # (One pine, the lightest: they are half a million triangles each, and a few pixels tall.)
    plant(scene, *around('trees'), collect('Trees', scanned('fir_tree_01', ('_01_a_LOD1', '_01_b_LOD1', '_01_c_LOD1'), tint=PINES) + scanned('pine_tree_01', ('_01_b_LOD1',), tint=PINES)))
    plant(scene, *around('shrubs'), collect('Shrubs', scanned('shrub_02', ('_LOD1',))))
    plant(scene, *around('stones'), collect('Boulders', [item for k in ('2', '4', '6') for item in scanned('namaqualand_boulder_0' + k, ('_LOD2',), 'width')]))
    add_light(scene, direction(**SUN), 15., SUNLIGHT, .012, 'photo', .55)
    camera = bpy.data.objects.new('Bake', bpy.data.cameras.new('Bake'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.sensor_fit = 'VERTICAL'
    camera.data.angle_y = math.radians(BAKE['fov'])
    camera.data.clip_start, camera.data.clip_end = 10, 30000
    camera.rotation_euler = Vector(direction(BAKE['yaw'], BAKE['pitch'])).to_track_quat('-Z', 'Y').to_euler()
    scene.render.use_border = scene.render.use_crop_to_border = True
    scene.render.border_min_x, scene.render.border_max_x, scene.render.border_min_y, scene.render.border_max_y = part
    render(scene, name)


def test(part, scale, samples):
    picture_of(part, scale, samples, 'test')
    grade(part)


def sunlit_air(azimuth, elevation, away):
    """What the air between the viewpoint and each spot sends back (r, g, b), what it lets through, and
    how much of the first is the sun's: the evening's light, step by step, where the cliffs to the
    west let it in. `azimuth` and `elevation` in degrees, along and down the picture; `away` in metres."""
    from scipy.ndimage import map_coordinates
    land, cell = Ground(), 40.
    sun = direction(**SUN)
    # How high the cliffs' shadow stands over each spot: whatever rises sunward of it, less the sun's slope.
    east, north = np.meshgrid(np.arange(-500, 14500, cell), np.arange(-9000, 7000, cell))
    flat = math.hypot(sun[0], sun[1])
    shadow = np.full(east.shape, -1e4)
    wide_east, wide_north = np.meshgrid(np.arange(-17000, 14500, cell), np.arange(-13500, 7000, cell))
    heights = land(wide_east + land.eye[0], wide_north + land.eye[1]) - VIEWPOINT[2]
    for far in np.arange(0, 16000, 40.):
        where = [(north + sun[1] / flat * far + 13500) / cell, (east + sun[0] / flat * far + 17000) / cell]
        shadow = np.maximum(shadow, map_coordinates(heights, where, order=1, mode='nearest') - far * sun[2] / flat)
    way = np.stack([np.sin(np.radians(azimuth)) * np.cos(np.radians(elevation)), np.cos(np.radians(azimuth)) * np.cos(np.radians(elevation)), np.sin(np.radians(elevation))])
    turn = np.clip((way * np.array(sun)[:, None, None]).sum(0), -1, 1)
    # How much each kind scatters this way from the sun: molecules evenly fore and aft, haze mostly on.
    molecules = 3 / (16 * math.pi) * (1 + turn ** 2)
    g = .60
    haze = (1 - g * g) / (4 * math.pi * (1 + g * g - 2 * g * turn) ** 1.5)
    back, through, golden, steps = np.zeros((*away.shape, 3)), np.ones((*away.shape, 3)), np.zeros(away.shape), 72
    step = away / steps
    # The sky's part, in the colour of the light that falls from it.
    with open(at('skylight.json')) as found:
        tinted = AIR['sky'] * np.array(json.load(found)) / np.array([2.692, 2.893, 4.925]) * .5
    # Mostly the evening's pink, with a touch of plain blue: all blue was too strong for the owner.
    sky_ = tinted * .75 + AIR['sky'] * .25
    for k in range(steps):
        x, y, z = way * (step * (k + .5))
        stands = map_coordinates(shadow, [(y + 9000) / cell, (x + 500) / cell], order=1, mode='nearest')
        # (The sun's a disc, and the air blurs its edge.)
        lit = np.clip((z - stands) / 70 + .5, 0, 1)
        thick = AIR['haze'] + AIR['valley'] * np.clip(-(z + 150) / 700, 0, 1.4)
        both = AIR['blue'] + thick[..., None]
        sent = lit[..., None] * AIR['sun'] * (AIR['blue'] * molecules[..., None] + (thick * haze)[..., None]) + sky_ * both * (.55 + .45 * lit[..., None])
        back += through * sent * step[..., None]
        golden += through[..., 0] * lit * step * (thick * haze + AIR['blue'][0] * molecules)
        through *= np.exp(-both * step[..., None])
    return back, through, golden


def grade(part=None):
    """Finishes the terrain's render: the colour, and the evening drawn over the near slope."""
    from PIL import Image
    from scipy.ndimage import map_coordinates, median_filter
    light = read_light('test') if part else np.load(at('terrain.npy')).astype('f4')
    alpha = light[..., 3]
    west, east, low, high = part or (0, 1, 0, 1)
    tall = math.tan(math.radians(BAKE['fov'] / 2))
    azimuth = BAKE['yaw'] + np.degrees(np.arctan((np.linspace(west, east, alpha.shape[1]) * 2 - 1) * tall * BAKE['width'] / BAKE['height']))
    elevation = BAKE['pitch'] + np.degrees(np.arctan((np.linspace(high, low, alpha.shape[0]) * 2 - 1) * tall))
    smooth = lambda t: (lambda c: c * c * (3 - 2 * c))(np.clip(t, 0, 1))
    # Shade climbs the slope that lies behind the quest card, so the eye goes to Half Dome.
    shade = np.outer(smooth((-1.2 - elevation) / 4.6), smooth((102 - azimuth) / 5))[..., None].astype('f4')
    lit = bleed(light[..., :3] / np.maximum(alpha, .02)[..., None], alpha)
    # The air: how far off each spot is, how high, and so how much haze lies between, thickest down
    # in the valley. It takes the colour of the evening sky, and takes the blue of the light first.
    away = np.clip((light[..., 4] - (1 - alpha)) / np.maximum(alpha, .02), 0, 1) * MIST
    # (Needles let a few rays slip through to the far distance: the middle of nine puts those right.)
    away = median_filter(bleed(away[..., None], alpha)[..., 0], 3)
    # Worked out coarsely, by distance as well as place, so no far ridge's air spills over a near one's edge.
    rows, cols = 176, 352
    a_, e_ = np.interp(np.linspace(0, 1, cols), np.linspace(0, 1, len(azimuth)), azimuth), np.interp(np.linspace(0, 1, rows), np.linspace(0, 1, len(elevation)), elevation)
    a_, e_ = np.meshgrid(a_, e_)
    stops = np.array([300, 700, 1200, 1900, 2800, 3800, 5000, 6300, 8000, 10500, 14000.])
    layers = [sunlit_air(a_, e_, np.full(a_.shape, d)) for d in stops]
    at_ = np.stack(np.meshgrid(np.linspace(0, rows - 1, away.shape[0]), np.linspace(0, cols - 1, away.shape[1]), indexing='ij')).astype('f4')
    deep = np.interp(away, np.concatenate([[0], stops]), np.arange(len(stops) + 1)).astype('f4')
    def between(k, channel=None):
        start = np.ones_like(layers[0][k]) if k == 1 else np.zeros_like(layers[0][k])
        block = np.stack([start] + [layer[k] for layer in layers])
        return map_coordinates((block if channel is None else block[..., channel]).astype('f4'), [deep, *at_], order=1)
    for c in range(3):
        lit[..., c] = lit[..., c] * between(1, c) + between(0, c)
    golden = between(2)
    rgb = develop(lit * (1 - shade * (1 - np.array([.62, .64, .72], 'f4'))), EXPOSURE)
    if part:
        Image.fromarray((np.dstack([rgb, alpha]).clip(0, 1) * 255).astype('u1')).save(at('test-cut.png'))
        return
    # How much sunlit air lies before each spot, for the page to move the light in: small, and soft.
    small = Image.fromarray(golden).resize((704, 352), Image.BOX)
    print('sunlit air', float(golden.max()), flush=True)
    Image.fromarray((np.asarray(small) / .012 * 255).clip(0, 255).astype('u1')).save(at('air.png'))
    # The skyline's coverage goes in the alpha, kept off zero so no colour is lost there.
    Image.fromarray((np.dstack([rgb, .15 + .85 * alpha]).clip(0, 1) * 255).astype('u1')).save(at('terrain.png'))


# The shelf, in the figure's scene (kitsuneRig.js: y up, metres). His seat there, his placed matrix,
# and the camera's level heading, read from the running scene (/quests?debug).
SEAT = (-.5595, -1.2617, -12.2131)
FIGURE = ((-.181638, 0, -.934447, -.714625), (0, .951936, 0, -.496936), (.934447, 0, -.181638, -12.616507), (0, 0, 0, 1))
HEADING = (-.27249, -.96216)
def figure(figure_path):
    """How much of the sun and of the open sky reaches each point of him, sitting on the shelf: two
    bytes a vertex, in the model's own order (square roots; the sun's is its visibility alone)."""
    import bpy
    from mathutils import Matrix, Vector
    up_z = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    scene = fresh_scene(64, 64, 96)
    n = Nodes('White')
    surface, output = n.add('ShaderNodeBsdfDiffuse'), n.add('ShaderNodeOutputMaterial')
    surface.inputs[0].default_value = (.5, .5, .5, 1)
    n.put(surface.outputs[0], output.inputs[0])
    ledge = np.fromfile(at('shelf.positions'), '<f4').reshape(-1, 3)
    corners = np.fromfile(at('shelf.indices'), '<u4').reshape(-1, 3)
    ground = bpy.data.meshes.new('Ledge')
    ground.from_pydata([(x, -z, y) for x, y, z in ledge.tolist()], [], corners.tolist())
    ground.materials.append(n.material)
    scene.collection.objects.link(bpy.data.objects.new('Ledge', ground))
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=figure_path)
    bpy.context.view_layer.update()
    for item in set(scene.objects) - before:
        if item.parent is None:
            item.matrix_world = up_z @ Matrix(FIGURE) @ up_z.inverted() @ item.matrix_world
    bpy.context.view_layer.update()
    him = max((item for item in set(scene.objects) - before if item.type == 'MESH'), key=lambda item: len(item.data.vertices))
    him.data.materials.clear()
    him.data.materials.append(n.material)
    out, across = Vector((HEADING[0], HEADING[1])), Vector((-HEADING[1], HEADING[0]))
    toward_sun = Vector((-out.x * .66 + across.x * .72, out.y * .66 - across.y * .72, .26)).normalized()  # build-ledge.py's SUN
    add_light(scene, toward_sun, math.pi, (1., 0., 0.), .02, (0., 0., 1.), 1.)
    baked = him.data.color_attributes.new('light', 'FLOAT_COLOR', 'POINT')
    him.data.color_attributes.active_color = baked
    bpy.ops.object.select_all(action='DESELECT')
    him.select_set(True)
    bpy.context.view_layer.objects.active = him
    bake = scene.render.bake
    bake.target, bake.use_pass_direct, bake.use_pass_indirect, bake.use_pass_color = 'VERTEX_COLORS', True, True, False
    bpy.ops.object.bake(type='DIFFUSE')
    count = len(him.data.vertices)
    colors, facing = np.empty(count * 4, 'f4'), np.empty(count * 3, 'f4')
    him.data.color_attributes['light'].data.foreach_get('color', colors)
    him.data.vertices.foreach_get('normal', facing)
    colors = colors.reshape(-1, 4)
    normal = facing.reshape(-1, 3) @ np.array(him.matrix_world.to_3x3().inverted().transposed()).T
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-6)
    toward = normal @ np.array(toward_sun)
    # Where he faces away from the sun there's no saying, nor any need.
    seen = np.where(toward > .12, colors[:, 0] / np.maximum(toward, .12), np.clip(colors[:, 0] * 4, 0, 1))
    light = np.sqrt(np.clip(np.stack([seen, colors[:, 2]], -1), 0, 1))
    print('vertices', count, 'sun', light[:, 0].mean(), 'sky', light[:, 1].mean(), flush=True)
    (light * 255 + .5).astype('u1').tofile(at('figure.light'))


# What of the captured sunset the page wears: how far round it from (degrees of its own), and how far up
# ours. It's drawn in, to twice as much sky across the picture as there'd be, so its clouds are whole.
# One evening has one sun. The capture's stands 180.8 round it, and is turned to where the mountains' does
# (SUN, behind the viewer), so the view is of the side facing it: never pick a prettier side than that.
# Shown twice as wide as life, so its clouds are seen whole; `middle` falls at bearing 107.5.
# How much light it sheds, against SUNLIGHT's 15.
SKYLIGHT = 7.
SUNSET = dict(sun=180.8, low=-1., high=24., floor=3., up=2.7, fire=.62, size=(3584, 1408))
SUNSET['middle'] = SUNSET['sun'] - (SUN['azimuth'] - 107.5)


def evening(photo, up, near, wide):
    """The captured sky in this evening's colours: a pale, glowing one, cream along the horizon and lavender
    above, its high cloud peach. `photo` its linear light, `up` how high each row looks (degrees), `near` and
    `wide` the blurs (pixels) that tell a cloud's own light from its surroundings'. Colours as on the screen, linear."""
    from scipy.ndimage import gaussian_filter
    blur = lambda v, size: gaussian_filter(v, size, mode=('nearest', 'wrap'))
    tone = photo @ np.array([.3, .5, .2], 'f4')
    shape = np.clip(tone / blur(tone, near), .5, 2.2)
    warmth = photo[..., 0] / photo[..., 2]
    ember = np.clip(np.clip((warmth - .62) / .62, 0, 1) * .75 + np.clip((warmth / blur(warmth, wide) - 1) / .22, 0, 1) * .55, 0, 1)[..., None]
    height = np.clip(np.asarray(up, 'f4'), 0, 90)[..., None]
    stops = (0, 5, 12, 24, 90)
    air = np.concatenate([np.interp(height, stops, v) for v in ((.92, .84, .66, .50, .36), (.83, .77, .61, .48, .37), (.80, .80, .73, .66, .56))], -1)
    cloud = np.concatenate([np.interp(height, stops, v) for v in ((1., 1., .97, .90, .80), (.62, .60, .56, .52, .48), (.36, .38, .42, .48, .52))], -1)
    shape = shape[..., None]
    return (air * shape ** .55 * (1 - ember) + cloud * shape ** .9 * ember).astype('f4')


def skylight():
    """The evening, all round, as light for the land: a rosier one than sky() shows, for plum shadows, and
    brighter towards its sun. Writes skylight.exr, and what falls from it in all, by colour."""
    import OpenEXR
    channels = OpenEXR.File(scan('EveningSkyHDRI022B_8K_HDR.exr')).channels()
    photo = (channels['RGB'] if 'RGB' in channels else channels['RGBA']).pixels[..., :3].astype('f4')
    rows, columns = photo.shape[0] // 4, photo.shape[1] // 4
    light = photo[:rows * 4, :columns * 4].reshape(rows, 4, columns, 4, 3).mean((1, 3)).clip(1e-4)
    up = (math.pi / 2 - (np.arange(rows) + .5) / rows * math.pi)[:, None]
    tone = light @ np.array([.3, .5, .2], 'f4')
    share = np.cos(up) * np.maximum(np.sin(up), 0) * (math.pi / rows) * (2 * math.pi / columns)
    glare = np.clip(tone / np.median(tone[:rows // 2]), .6, 4) ** .7
    light = evening(light, np.degrees(up) * np.ones((1, columns)), 60, 90) * glare[..., None]
    light[rows // 2:] = (.26, .18, .16)
    light = light * np.array([1.04, .96, .80], 'f4') # white balance: shade is pink-grey, not violet
    falls = (light * share[..., None]).sum((0, 1))
    much = SKYLIGHT / float(falls @ np.array([.2126, .7152, .0722]))
    OpenEXR.File({'type': OpenEXR.scanlineimage}, {'RGB': (light * much).astype('f4')}).write(at('skylight.exr'))
    with open(at('skylight.json'), 'w') as out:
        json.dump([round(float(v), 4) for v in falls * much], out)
    print('sky light', falls * much, flush=True)


def sky():
    """The far sky: a real one (ambientCG's DaySkyHDRI015B, CC0) with nothing in it but sweeping cirrus, in this
    evening's colours: light blue, cream low down, and the sun's last fire on the cloud. It all but
    keeps still. Low clouds are worked out live before it (yosemiteClouds.js), so it must have none of its own."""
    import OpenEXR
    from PIL import Image
    from scipy.ndimage import gaussian_filter, map_coordinates, minimum_filter
    channels = OpenEXR.File(scan('DaySkyHDRI015B_8K_HDR.exr')).channels()
    photo = (channels['RGB'] if 'RGB' in channels else channels['RGBA']).pixels[..., :3].astype('f4')
    rows, columns = photo.shape[:2]
    width, height = SUNSET['size']
    round_ = SUNSET['middle'] + np.linspace(-90, 74, width)
    up = np.linspace(SUNSET['high'], SUNSET['low'], height)[:, None]
    above = np.broadcast_to(SUNSET['floor'] + (up - SUNSET['low']) * SUNSET['up'], (height, width))
    at_ = [(90 - above) / 180 * rows - .5, np.broadcast_to(round_ / 360 * columns - .5, above.shape)]
    light = np.dstack([map_coordinates(photo[..., c], at_, order=3, mode='grid-wrap') for c in range(3)]).clip(1e-3)
    tone = light @ np.array([.3, .55, .15], 'f4')
    # How white each spot is, between the clearest blue about it and the whitest cloud: thin cloud stays thin.
    white = gaussian_filter(light[..., 0], 1) / gaussian_filter(light[..., 2], 1)
    small = white[::8, ::8]
    clear = gaussian_filter(np.percentile(small, 6, axis=1, keepdims=True) * .6 + minimum_filter(small, (61, 41)) * .4, (13, 9))
    more = white - np.asarray(Image.fromarray(clear.astype('f4')).resize((width, height), Image.BICUBIC))
    cloud = np.clip(more / np.percentile(more, 99.6), 0, 1) ** 1.15
    cloud = np.clip(cloud * 1.12, 0, 1)[..., None]
    shape = np.clip(tone / gaussian_filter(tone, 90), .6, 1.7)[..., None]
    stops = (-1, 1, 4, 9, 16, 26)
    by_height = lambda *each: np.concatenate([np.interp(up, stops, v) for v in each], -1)[:, None]
    # (Tuned by eye to the rock: the light that's on it is low and orange, so the sky's a little dim, and peach low down.)
    air = by_height((.94, .87, .68, .47, .345, .27), (.70, .725, .69, .595, .50, .43), (.58, .665, .755, .785, .765, .73))
    pale = by_height((1., 1., .98, .95, .92, .90), (.76, .77, .79, .80, .81, .82), (.60, .63, .70, .76, .80, .83))
    fire = by_height((1., 1., 1., .98, .95, .92), (.46, .48, .51, .56, .62, .68), (.20, .22, .27, .35, .46, .58))
    light = air * (1 - cloud) + (pale * (1 - SUNSET['fire']) + fire * SUNSET['fire']) * shape ** .7 * cloud
    most = light.max(-1, keepdims=True)
    graded = (light / (1 + most ** 6) ** (1 / 6)) ** (1 / 2.2)
    Image.fromarray((graded * 255 + np.random.default_rng(1).random(graded.shape)).clip(0, 255).astype('u1')).save(at('sky.png'))


{'fetch': fetch, 'photos': photos, 'walls': walls, 'scans': scans, 'layout': layout, 'terrain': terrain, 'grade': grade,
 'strip': lambda: picture_of([float(v) for v in sys.argv[4].split(',')], 1., int(sys.argv[5]), sys.argv[3]),
 'test': lambda: test([float(v) for v in sys.argv[3].split(',')], float(sys.argv[4]), int(sys.argv[5])), 'figure': lambda: figure(sys.argv[3]), 'skylight': skylight, 'sky': sky}[STAGE]()
