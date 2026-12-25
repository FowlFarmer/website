"""Builds the quests page's view from Yosemite Point (docs/yosemite-point-plan.md).

    python -m venv venv && venv/bin/pip install bpy rasterio pyproj scipy pillow OpenEXR
    venv/bin/python scripts/assets/build-yosemite.py WORK fetch     # lidar, once
    venv/bin/python scripts/assets/build-yosemite.py WORK scans     # rock, trees and sky, once (~1.5 GB)
    venv/bin/python scripts/assets/build-yosemite.py WORK terrain   # mesh + baked picture (half an hour)
    venv/bin/python scripts/assets/build-yosemite.py WORK grade     # only its colours, from the last render
    venv/bin/python scripts/assets/build-yosemite.py WORK grain
    venv/bin/python scripts/assets/build-yosemite.py WORK shelf assets/kitsune/plain.glb
    venv/bin/python scripts/assets/build-yosemite.py WORK sky
    venv/bin/python scripts/assets/build-yosemite.py WORK figure assets/kitsune/plain.glb
    node scripts/assets/optimize-yosemite.mjs WORK

WORK is a scratch folder outside the repo (the lidar is ~200 MB). `shelf` needs a plain copy of
keria.glb, only to cast his shadow (assets/kitsune/README.md says how to make one).

The rock, ground, plants and evening sky are scans and photographs from Poly Haven (CC0).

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

import numpy as np

WORK, STAGE = sys.argv[1], sys.argv[2]
os.makedirs(WORK, exist_ok=True)
at = lambda name: os.path.join(WORK, name)
scan = lambda name: os.path.join(WORK, 'scans', name)

VIEWPOINT = (37.75623, -119.59290, 2113 + 2.4)  # latitude, longitude, eye height (m)
CLEAN_ZONE = 420
# The camera the light is baked from: wide enough for every screen shape and the mouse's turn.
# optimize-yosemite.mjs passes it on to the page (yosemiteBackdrop.js) in yosemite.json.
BAKE = dict(yaw=101.0, pitch=-4.5, fov=36.0, width=5632, height=2816)
SUN = dict(azimuth=257.0, elevation=6.0)
EXPOSURE = .80
MIST = 14000.
AIR = dict(clear=3.2e-5, valley=1.1e-4, color=(.62, .50, .74))
# Its sky is a photograph (scans()), whose sun is at this bearing; this turns it to ours.
SKY_TURN = 307.7 - SUN['azimuth']
SKY, SKY_EXPOSURE, SKY_SHIFT = (4096, 1456), .46, -24.
TILE = ('https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/CA_YosemiteNP_2019_D19/TIFF/'
        'USGS_1M_11_x27y{}_CA_YosemiteNP_2019_D19.tif')
WINDOW = (270300, 4176000, 277600, 4182900)
FAR_TILES = dict(zoom=14, west=-119.66, north=37.79, columns=8, rows=6)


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
    """Poly Haven's scans, into WORK/scans."""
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
    for size in ('2k', '16k'):
        get(files('belfast_sunset_puresky')['hdri'][size]['hdr']['url'], f'sky_{size}.hdr')
    for name, size in (('marble_cliff_05', '4k'), ('marble_cliff_04', '2k'), ('aerial_rocks_01', '4k'), ('aerial_rocks_04', '4k'), ('rock_boulder_dry', '4k')):
        found = files(name)
        for kind, short in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('Displacement', 'disp')):
            end = 'jpg' if 'jpg' in found[kind][size] else 'png'
            get(found[kind][size][end]['url'], f'{name}_{short}.{end}')
    for name in ('fir_tree_01', 'pine_tree_01', 'shrub_02', 'namaqualand_boulder_02', 'namaqualand_boulder_04', 'namaqualand_boulder_06'):
        blend = files(name)['blend']['1k']['blend']
        get(blend['url'], f'{name}/{name}.blend')
        for path, file in blend.get('include', {}).items():
            get(file['url'], f'{name}/{path}')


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
    return across, down, on * ((level > 4500) & (level < 6200))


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
    relief = 4.2 * plate - 15 * crack(120, 1100, 31, 26) - 6 * crack(46, 420, 33, 16)
    relief += 5 * (fractal3(x / 45, y / 45, z / 60, 41, 4) - .5)
    # Half Dome's face is sheer: shallow flutes and a few long cracks, not folds.
    on = half_dome(grid)[2]
    sheer = 10 + 1.3 * plate - 5 * crack(150, 1500, 35, 34) + 4 * (fractal3(x / 11, y / 11, z / 500, 43, 2) - .5)
    relief = relief * (1 - on) + sheer * on
    flat = np.stack([n[..., 0], n[..., 1], np.zeros_like(wall)], -1)
    flat /= np.maximum(np.linalg.norm(flat, axis=-1, keepdims=True), 1e-6)
    return grid + (flat * (wall * (relief - 15))[..., None]).astype('f4'), wall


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
        photo.image = bpy.data.images.load(scan('sky_2k.hdr'))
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

    def scan(self, name, size, turn=0., blend=.35):
        """A photographed surface laid over the scene from all sides, `size` metres to a repeat: its
        colour and its height."""
        import bpy
        place = self.add('ShaderNodeMapping')
        self.put(self.position.outputs['Position'], place.inputs[0])
        place.inputs['Scale'].default_value = (1 / size,) * 3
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
        node.inputs['Strength'].default_value, node.inputs['Distance'].default_value = strength, distance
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


def mountain_material():
    """Photographed rock and ground, each laid on at several sizes, so there is real detail whether a
    wall is one kilometre off or six, and no repeat to be seen."""
    n = Nodes('Mountains')
    fact = lambda name: n.add('ShaderNodeAttribute', attribute_name=name).outputs['Fac']
    wall, wooded, scrub = fact('wall'), fact('wooded'), fact('scrub')
    broad = n.noise(.006, 6)
    near, near_height = n.scan('marble_cliff_05', 26, .4)
    middle, middle_height = n.scan('marble_cliff_05', 170, 1.9)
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
    # Off the walls: broken rock, gravel, grass and scrub, from the air.
    stony, stony_height = n.scan('aerial_rocks_01', 85, .7)
    grassy, grassy_height = n.scan('aerial_rocks_04', 70, 2.2)
    which = n.ramp(n.noise(.011, 7), .42, (0, 0, 0), .58, (1, 1, 1))
    ground = n.mix(which, n.mix(1., n.tint(stony, .55, .8), (1., .92, .80, 1), 'MULTIPLY'), n.mix(1., n.tint(grassy, .6, .9), (1., .88, .72, 1), 'MULTIPLY'))
    patches = n.math('ADD', n.math('MULTIPLY', n.noise(.022, 10), .62), n.math('MULTIPLY', n.noise(.13, 8), .38))
    cover = n.ramp(n.math('ADD', patches, n.math('MULTIPLY', n.math('SUBTRACT', scrub, .5), .34)), .44, (0, 0, 0), .52, (1, 1, 1))
    cover = n.math('MULTIPLY', cover, n.ramp(scrub, .02, (0, 0, 0), .25, (1, 1, 1)))
    color = n.mix(cover, granite, ground)
    color = n.mix(n.ramp(n.math('ADD', wooded, n.math('MULTIPLY', n.math('SUBTRACT', patches, .5), 1.1)), .42, (0, 0, 0), .58, (.75, .75, .75)), color, (.045, .036, .022, 1))
    height = n.mix(cover, near_height, n.mix(which, stony_height, grassy_height))
    normal = n.bump(far_height, .8, 22)
    normal = n.bump(middle_height, .9, 5.5, normal)
    normal = n.bump(height, .9, 1.3, normal)
    surface, output = n.add('ShaderNodeBsdfPrincipled'), n.add('ShaderNodeOutputMaterial')
    n.put(color, surface.inputs['Base Color'])
    surface.inputs['Roughness'].default_value = .82
    surface.inputs['Specular IOR Level'].default_value = .35
    n.put(normal, surface.inputs['Normal'])
    n.put(surface.outputs[0], output.inputs[0])
    return n.material


def scanned(name, wanted, size='height'):
    """Scanned plants or rocks as a collection to instance: every object whose name ends in one of
    `wanted`, standing on the ground, one metre tall (or across)."""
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
    v = v + (1 - tone) ** 3 * np.array([.060, .056, .092], 'f4') + tone ** 2 * np.array([.018, .004, -.020], 'f4')
    return np.clip(v, 0, 1)


def bleed(rgb, alpha):
    """Spreads the picture past its edges, so filtering at a skyline never samples empty pixels."""
    from scipy.ndimage import distance_transform_edt
    nearest = distance_transform_edt(alpha < .98, return_distances=False, return_indices=True)
    return rgb[nearest[0], nearest[1]]


def terrain(part=None, scale=1., samples=28):
    """`part`: only this much of the picture (left, right, bottom, top, 0 to 1), for tests."""
    import bpy
    from mathutils import Vector
    from PIL import Image
    ground = Ground()
    ground.relax_walls()
    half = math.degrees(math.atan(math.tan(math.radians(BAKE['fov'] / 2)) * BAKE['width'] / BAKE['height']))
    left, right = BAKE['yaw'] - half - 1.5, BAKE['yaw'] + half + 1.5
    first, last = left, right
    if part:
        across = lambda t: BAKE['yaw'] + math.degrees(math.atan((t * 2 - 1) * math.tan(math.radians(half))))
        first, last = across(part[0]) - 1, across(part[1]) + 1
    azimuths = np.arange(first, last, .03)
    grid = ground.as_seen(azimuths, 1500)
    grid, wall = carve(grid)
    up = normals(grid)[..., 2]
    wooded = woods(*np.moveaxis(grid, -1, 0), up) * (1 - wall)

    # Scrub and soil hold wherever it isn't steep, and give out towards the bare high domes.
    scrub = np.clip((up - .62) / .26, 0, 1) * (1 - wall) * (1 - .75 * np.clip((grid[..., 2] - 230) / 200, 0, 1))
    # Half Dome itself is bare.
    level = np.hypot(grid[..., 0], grid[..., 1])
    scrub *= 1 - np.clip((grid[..., 2] - 260) / 90, 0, 1) * ((level > 4500) & (level < 6400))
    # A forest: spots at random over the ground, kept where it's wooded and the eye can see them.
    rng = np.random.default_rng(5)
    count = int(2600000 * (last - first) / (right - left))
    spots_a, spots_r = rng.uniform(first, last, count), np.sqrt(rng.uniform(CLEAN_ZONE ** 2, 8200 ** 2, count))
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
    keep = canopy & (rng.random(count) < wooded[row, column] * .95 + .012 * ((up[row, column] > .75) & (grid[row, column, 2] < 300)))
    places = grid[row, column][keep] - np.array([0, 0, 1.], 'f4')
    tall = tall[keep] * np.where(places[:, 2] > 250, .6, 1)
    bushes = canopy & ~keep & (rng.random(count) < .55 * scrub[row, column]) & (spots_r < 5200)
    shrubs, low = grid[row, column][bushes] - np.array([0, 0, .3], 'f4'), rng.uniform(1.5, 5.5, count)[bushes]
    loose = canopy & ~keep & ~bushes & (spots_r < 3200) & (rng.random(count) < .10 * (up[row, column] > .68))
    stones, wide = grid[row, column][loose] - np.array([0, 0, .4], 'f4'), (1.2 + 6 * rng.random(count) ** 5)[loose]
    print('trees', len(places), 'shrubs', len(shrubs), 'boulders', len(stones), flush=True)

    if not part:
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

    scene = fresh_scene(int(BAKE['width'] * scale), int(BAKE['height'] * scale), samples)
    material = mountain_material()

    def rock(points, wall, wooded, stains, fresh, scrub):
        mesh = add_mesh(scene, points.reshape(-1, 3), quads(*points.shape[:2]), material).data
        for name, values in (('wall', wall), ('wooded', wooded), ('stains', stains), ('fresh', fresh), ('scrub', scrub)):
            mesh.attributes.new(name, 'FLOAT', 'POINT').data.foreach_set('value', values.astype('f4').ravel())
    rock(grid, wall, wooded, *stain(grid, wall), scrub)
    # The rest of the way round, coarser: out of sight, but it throws the evening's shadows.
    rest = ground.polar(np.linspace(last - .5, first + 360.5, 420),
                        np.concatenate([np.arange(CLEAN_ZONE, 3000, 25.), np.arange(3000, 8000, 60.)]))
    rock(rest, np.zeros(rest.shape[:2]), np.ones(rest.shape[:2]), np.zeros(rest.shape[:2]), np.zeros(rest.shape[:2]), np.ones(rest.shape[:2]))
    plant(scene, places, tall, collect('Trees', scanned('fir_tree_01', ('_01_a_LOD1', '_01_b_LOD1', '_01_c_LOD1')) + scanned('pine_tree_01', ('_01_a_LOD1', '_01_b_LOD1', '_01_c_LOD1'))))
    plant(scene, shrubs, low, collect('Shrubs', scanned('shrub_02', ('_LOD1',))))
    plant(scene, stones, wide, collect('Boulders', [item for k in ('2', '4', '6') for item in scanned('namaqualand_boulder_0' + k, ('_LOD2',), 'width')]))
    add_light(scene, direction(**SUN), 14., (1., .47, .21), .012, 'photo', .55)
    camera = bpy.data.objects.new('Bake', bpy.data.cameras.new('Bake'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.sensor_fit = 'VERTICAL'
    camera.data.angle_y = math.radians(BAKE['fov'])
    camera.data.clip_start, camera.data.clip_end = 10, 30000
    camera.rotation_euler = Vector(direction(BAKE['yaw'], BAKE['pitch'])).to_track_quat('-Z', 'Y').to_euler()
    if part:
        scene.render.use_border = scene.render.use_crop_to_border = True
        scene.render.border_min_x, scene.render.border_max_x, scene.render.border_min_y, scene.render.border_max_y = part
    render(scene, 'test' if part else 'terrain')
    grade(part)


def grade(part=None):
    """Finishes the terrain's render: the colour, and the evening drawn over the near slope."""
    from PIL import Image
    from scipy.ndimage import map_coordinates, median_filter
    light = read_light('test' if part else 'terrain')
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
    high = away * np.sin(np.radians(elevation))[:, None]
    thick = away * (AIR['clear'] + AIR['valley'] * np.clip(-(high + 150) / 700, 0, 1.4))
    through = np.exp(-thick[..., None] * np.array([.86, 1., 1.22]))
    lit = (lit * through + (1 - through) * np.array(AIR['color'])).astype('f4')
    rgb = develop(lit * (1 - shade * (1 - np.array([.62, .62, .72], 'f4'))), EXPOSURE)
    if part:
        # Against its sky, as the page shows it.
        photo = np.asarray(Image.open(at('sky.png'))).astype('f4') / 255
        x, y = np.meshgrid((azimuth - 104 + 45) / 90 * SKY[0], (32 - np.maximum(elevation, 0)) / 32 * SKY[1])
        behind = np.dstack([map_coordinates(photo[..., c], [y, x], order=1, mode='nearest') for c in range(3)])
        rgb = rgb * alpha[..., None] + behind * (1 - alpha[..., None])
        Image.fromarray((rgb.clip(0, 1) * 255).astype('u1')).save(at('test.png'))
        return
    # The skyline's coverage goes in the alpha, kept off zero so no colour is lost there.
    Image.fromarray((np.dstack([rgb, .15 + .85 * alpha]).clip(0, 1) * 255).astype('u1')).save(at('terrain.png'))


# The shelf, in the figure's scene (kitsuneRig.js: y up, metres). His seat there, his placed matrix,
# and the camera's level heading, read from the running scene (/quests?debug).
SEAT = (-.5595, -1.2617, -12.2131)
FIGURE = ((-.181638, 0, -.934447, -.714625), (0, .951936, 0, -.496936), (.934447, 0, -.181638, -12.616507), (0, 0, 0, 1))
HEADING = (-.27249, -.96216)
# How far it reaches from his seat: left and right across the view, towards the camera and out.
REACH = dict(left=5.6, right=18., near=8.5, out=1.9)
SHELF_TEXTURE = (4096, 2048)


def photo_height(name, size, turn=0.):
    """A scanned surface's height as a function of place (metres), -.5 to .5, repeating every `size`."""
    from PIL import Image
    from scipy.ndimage import map_coordinates
    Image.MAX_IMAGE_PIXELS = None
    path = next(scan(f'{name}_disp.{end}') for end in ('png', 'jpg') if os.path.exists(scan(f'{name}_disp.{end}')))
    picture = np.asarray(Image.open(path).resize((2048, 2048))).astype('f4')
    picture = picture if picture.ndim == 2 else picture[..., 0]
    low, high = np.percentile(picture, (1, 99))
    picture = np.clip((picture - low) / (high - low), 0, 1) - .5

    def height(a, b):
        x, y = a * math.cos(turn) - b * math.sin(turn), a * math.sin(turn) + b * math.cos(turn)
        return map_coordinates(picture, [-y / size * 2048, x / size * 2048], order=1, mode='wrap')
    return height


def shelf(figure_path, scale=1.):
    """The ledge he sits on: sculpted broadly here, and in its detail by displacing millions of points
    with scanned rock. The page gets a light mesh, wearing the dense one's colour, light and normals."""
    import bpy
    from mathutils import Matrix, Vector
    from PIL import Image
    from scipy.ndimage import gaussian_filter, map_coordinates
    up_z = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # the page's y-up into Blender
    out, across = Vector((HEADING[0], HEADING[1])), Vector((-HEADING[1], HEADING[0]))
    width, depth = REACH['left'] + REACH['right'], REACH['near'] + REACH['out']

    # Heights on a grid over the whole ledge: a level sheet, rounding off at its far lip and left end.
    step = .0125 / min(scale, 1.)
    u, v = np.arange(-REACH['left'], REACH['right'], step), np.arange(-REACH['near'], REACH['out'], step)
    a, b = np.meshgrid(u, v)
    fbm = lambda size, seed, octaves=5, stretch=1.: fractal3(a / size + 50, b / size * stretch + 50, np.full_like(a, .5), seed, octaves) - .5
    wave = 1.1 * fbm(3.6, 1, 6)
    far, side = (REACH['out'] + wave - .35 - b) / 1.5, (a + REACH['left'] - .5 + 1.3 * fbm(2.6, 2, 6)) / 2.4
    inside = 1 - np.hypot(np.maximum(0, 1 - far), np.maximum(0, 1 - side))
    lip = np.where(inside > 0, -.62 * (1 - np.minimum(inside, 1)) ** 2.2, -.62 + 5.5 * np.minimum(inside, 0))
    z = lip + .34 * fbm(5.5, 3, 5, 1.5)
    # Sheets that have flaked away, their edges broken along the rock's own grain.
    plates = photo_height('marble_cliff_05', 11., .5)(a, b)
    for size, offset, drop, seed in ((4.6, .10, .17, 9), (3.1, .16, .10, 23), (2.0, .19, .06, 31)):
        sheet = fbm(size, seed, 6, 2.1) + .10 * plates
        z -= drop / (1 + np.exp(np.clip(-(sheet - offset) * 90, -40, 40)))
    # The scans themselves, big to small.
    z += .13 * plates + .075 * photo_height('marble_cliff_05', 4.3, 2.0)(a, b) + .040 * photo_height('rock_boulder_dry', 2.3, .9)(a, b)
    z += .013 * photo_height('rock_boulder_dry', .85, 2.6)(a, b)
    # Flattened and level where he sits.
    by_him = np.exp(-((a / 1.0) ** 2 + (b / .75) ** 2) ** 2)
    level = float((z * by_him).sum() / by_him.sum())
    z = (z - level) * (1 - .80 * by_him)

    place = lambda heights, a, b: np.stack([SEAT[0] + across.x * a + out.x * b, SEAT[1] + .015 + heights, SEAT[2] + across.y * a + out.y * b], -1)
    # The page's mesh: the same shape without its finest grain, rows bunched at the lip, where it turns.
    pu = np.concatenate([np.linspace(-REACH['left'], 6, 330), np.linspace(6, REACH['right'] - step, 90)[1:]])
    pv = REACH['out'] - step - (depth - 2 * step) * np.linspace(0, 1, 190) ** 1.4
    pa, pb = np.meshgrid(pu, pv)
    coarse = map_coordinates(gaussian_filter(z, .018 / step), [(pb + REACH['near']) / step, (pa + REACH['left']) / step], order=1, mode='nearest')
    place(coarse, pa, pb).astype('<f4').reshape(-1, 3).tofile(at('shelf.positions'))
    np.stack([(pa + REACH['left']) / width, (pb + REACH['near']) / depth], -1).astype('<f4').reshape(-1, 2).tofile(at('shelf.uvs'))
    faces = quads(*pa.shape)
    # Counter-clockwise from above.
    np.concatenate([faces[:, [0, 2, 1]], faces[:, [0, 3, 2]]]).astype('<u4').tofile(at('shelf.indices'))

    scene = fresh_scene(*(int(v * scale) for v in SHELF_TEXTURE), 48)
    n = Nodes('Granite')
    surface, flat, output = n.add('ShaderNodeBsdfDiffuse'), n.add('ShaderNodeEmission'), n.add('ShaderNodeOutputMaterial')
    weathered, _ = n.scan('rock_boulder_dry', 2.3, .9)
    small, _ = n.scan('rock_boulder_dry', .85, 2.6)
    broken, _ = n.scan('marble_cliff_05', 4.3, 2.0)
    broad, _ = n.scan('marble_cliff_05', 11., .5)
    rock = n.tint(weathered, .8, 1.0)
    for layer, much, lift in ((broken, .6, 1.8), (broad, .5, 1.8), (small, .35, 2.0)):
        rock = n.mix(much, rock, n.mix(1., n.tint(layer, .5, 1.), (lift, lift, lift, 1), 'MULTIPLY'), 'MULTIPLY')
    # Dirt settles in its hollows.
    dirt = n.add('ShaderNodeAttribute', attribute_name='hollow').outputs['Fac']
    color = n.mix(n.math('MULTIPLY', dirt, .75), rock, (.085, .066, .048, 1))
    surface.inputs[0].default_value = (1, 1, 1, 1)
    n.put(surface.outputs[0], output.inputs[0])
    dense = place(z, a, b).astype('f4').reshape(-1, 3)
    mesh = add_mesh(scene, np.stack([dense[:, 0], -dense[:, 2], dense[:, 1]], -1), quads(*a.shape), n.material).data
    hollow = np.clip((gaussian_filter(z, .10 / step) - z) / .030, 0, 1) + .6 * np.clip((gaussian_filter(z, .03 / step) - z) / .010, 0, 1)
    mesh.attributes.new('hollow', 'FLOAT', 'POINT').data.foreach_set('value', np.clip(hollow, 0, 1).astype('f4').ravel())

    # He casts his shadow, but isn't in the picture.
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=figure_path)
    bpy.context.view_layer.update()
    for item in set(scene.objects) - before:
        if item.parent is None:
            item.matrix_world = up_z @ Matrix(FIGURE) @ up_z.inverted() @ item.matrix_world
        item.visible_camera = False
    # The two lights each in their own colour, on white rock, so one render holds how much of each
    # reaches every spot: the sun in red (pi, so 1 is full on), the open sky in blue.
    toward_sun = Vector((-out.x * .75 + across.x * .62, out.y * .75 - across.y * .62, .30))
    add_light(scene, toward_sun, math.pi, (1., 0., 0.), .02, (0., 0., 1.), 1.)

    # Straight down onto it: pictures that map back by position.
    camera = bpy.data.objects.new('Top', bpy.data.cameras.new('Top'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = 'ORTHO'
    camera.data.sensor_fit = 'HORIZONTAL'
    camera.data.ortho_scale = width
    scene.render.pixel_aspect_y = depth / width * SHELF_TEXTURE[0] / SHELF_TEXTURE[1]
    if scene.render.pixel_aspect_y < 1:
        scene.render.pixel_aspect_x, scene.render.pixel_aspect_y = 1 / scene.render.pixel_aspect_y, 1
    middle = across * (width / 2 - REACH['left']) + out * (REACH['out'] - depth / 2)
    turn = math.atan2(-across.y, across.x)
    camera.matrix_world = Matrix.Translation((SEAT[0] + middle.x, -(SEAT[2] + middle.y), 20)) @ Matrix.Rotation(turn, 4, 'Z')

    def save(name, light, encode):
        Image.fromarray((encode(bleed(light[..., :3], light[..., 3])).clip(0, 1) * 255 + .5).astype('u1')).save(at(name + '.png'))
    light = render(scene, 'shelf-light')
    # As square roots, which keeps the shadows' steps fine.
    save('shelf-light', light, lambda v: np.sqrt(np.maximum(v[..., [0, 2, 1]] * (1, 1, 0), 0)))
    # Then the rock itself, unlit: its colour, and which way its surface faces.
    scene.cycles.samples, scene.cycles.use_denoising = 12, False
    n.put(flat.outputs[0], output.inputs[0])
    n.put(color, flat.inputs[0])
    save('shelf-color', render(scene, 'shelf-color'), lambda v: v ** (1 / 2.2))
    halve, shift = n.add('ShaderNodeVectorMath', operation='SCALE'), n.add('ShaderNodeVectorMath', operation='ADD')
    n.put(n.position.outputs['Normal'], halve.inputs[0])
    halve.inputs['Scale'].default_value, shift.inputs[1].default_value = .5, (.5, .5, .5)
    n.put(halve.outputs[0], shift.inputs[0])
    n.put(shift.outputs[0], flat.inputs[0])
    # Into the page's axes: its z is Blender's -y.
    save('shelf-normal', render(scene, 'shelf-normal'), lambda v: np.dstack([v[..., 0], 1 - v[..., 1], v[..., 2]]))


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
    toward_sun = Vector((-out.x * .75 + across.x * .62, out.y * .75 - across.y * .62, .30)).normalized()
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


def grain():
    """The scanned boulder close up, for tiling over the shelf: its fine slopes (across and along, in
    red and green) and its light and dark (blue)."""
    from PIL import Image
    from scipy.ndimage import gaussian_filter
    load = lambda kind: np.asarray(Image.open(next(scan(f'rock_boulder_dry_{kind}.{end}') for end in ('jpg', 'png') if os.path.exists(scan(f'rock_boulder_dry_{kind}.{end}')))).convert('RGB').resize((1024, 1024), Image.LANCZOS)).astype('f4') / 255
    slope, tone = load('nor'), load('diff').mean(-1)
    # Only what's fine: the broad shapes are in the shelf's own maps.
    tone = tone / np.maximum(gaussian_filter(tone, 40, mode='wrap'), .05) * .5
    fine = lambda v: v - gaussian_filter(v, 40, mode='wrap') + .5
    Image.fromarray((np.dstack([fine(slope[..., 0]), fine(slope[..., 1]), tone]).clip(0, 1) * 255 + .5).astype('u1')).save(at('grain.png'))


def sky():
    """The stretch of the photographed sky that the page can see, graded like the mountains."""
    import bpy
    from PIL import Image
    from scipy.ndimage import gaussian_filter, map_coordinates
    photo = bpy.data.images.load(scan('sky_16k.hdr'))
    columns, rows = photo.size
    pixels = np.empty(columns * rows * 4, 'f4')
    photo.pixels.foreach_get(pixels)
    pixels = pixels.reshape(rows, columns, 4)
    bearing, up = np.meshgrid(np.radians(104 + np.linspace(-45, 45, SKY[0]) + SKY_TURN + SKY_SHIFT), np.radians(np.linspace(32, 0, SKY[1])))
    # Blender's own way round, as it lit the mountains.
    u = np.arctan2(np.cos(bearing), -np.sin(bearing)) / (2 * math.pi) + .5
    at_x, at_y = u * columns - .5, np.maximum(up / math.pi + .5, .5 + 1.5 / rows) * rows - .5
    light = np.dstack([map_coordinates(pixels[..., c], [at_y, at_x], order=1, mode='wrap') for c in range(3)])
    # The evening's glow lies along the horizon in the haze, in front of the furthest cloud; the
    # clouds' undersides take its pink, and their shade the blue above.
    height = np.degrees(up)[..., None]
    tone = light.mean(-1, keepdims=True).astype('f4')
    # Contrast about the sky's own local brightness, so every cloud keeps its shape.
    around = gaussian_filter(tone[..., 0], 260, mode='nearest')[..., None]
    shape = np.clip(tone / around, .4, 2.2) ** 1.9
    light = light / tone * (around * .35 + .62) * shape
    lit = np.clip((shape - .75) / .7, 0, 1)
    light = light * (np.array([.86, .87, 1.04]) * (1 - lit) + np.array([1.42, .94, .90]) * lit)
    overhead = np.clip((height - 3) / 22, 0, 1) ** .8
    light = light * (1 - overhead * np.array([.58, .48, .28]))
    glow = np.array([1.62, .84, .80]) * np.clip(height / 2.2 + .55, 0, 1) + np.array([-.10, .02, .16]) * np.clip(1 - height / 2.2, 0, 1)
    veil = .66 * np.exp(-np.maximum(height - 1.0, 0) / 3.4)
    light = (light * (1 - veil) + glow * veil).astype('f4')
    graded = develop(light, SKY_EXPOSURE)
    Image.fromarray((graded * 255 + np.random.default_rng(1).random(graded.shape)).clip(0, 255).astype('u1')).save(at('sky.png'))


{'fetch': fetch, 'scans': scans, 'terrain': terrain, 'grade': grade,
 'test': lambda: terrain([float(v) for v in sys.argv[3].split(',')], float(sys.argv[4]), int(sys.argv[5])), 'shelf': lambda: shelf(sys.argv[3], float(sys.argv[4]) if len(sys.argv) > 4 else 1.), 'grain': grain, 'figure': lambda: figure(sys.argv[3]), 'sky': sky}[STAGE]()
