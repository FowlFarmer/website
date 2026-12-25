"""Builds the quests page's view from Yosemite Point (docs/yosemite-point-plan.md).

    python -m venv venv && venv/bin/pip install bpy rasterio pyproj scipy pillow OpenEXR
    venv/bin/python scripts/assets/build-yosemite.py WORK fetch     # lidar, once
    venv/bin/python scripts/assets/build-yosemite.py WORK terrain   # mesh + baked picture (half an hour)
    venv/bin/python scripts/assets/build-yosemite.py WORK grade     # only its colours, from the last render
    venv/bin/python scripts/assets/build-yosemite.py WORK grain
    venv/bin/python scripts/assets/build-yosemite.py WORK shelf assets/kitsune/plain.glb
    venv/bin/python scripts/assets/build-yosemite.py WORK clouds
    node scripts/assets/optimize-yosemite.mjs WORK

WORK is a scratch folder outside the repo (the lidar is ~200 MB). `shelf` needs a plain copy of
keria.glb, only to cast his shadow (assets/kitsune/README.md says how to make one).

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

VIEWPOINT = (37.75623, -119.59290, 2113 + 2.4)  # latitude, longitude, eye height (m)
CLEAN_ZONE = 420
# The camera the light is baked from: wide enough for every screen shape and the mouse's turn.
# optimize-yosemite.mjs passes it on to the page (yosemiteBackdrop.js) in yosemite.json.
BAKE = dict(yaw=101.0, pitch=-4.5, fov=36.0, width=5632, height=2816)
SUN = dict(azimuth=257.0, elevation=6.0)
EXPOSURE = .96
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
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = width, height
    # Everything is saved as light, not colour: 16-bit floats, graded afterwards (develop()).
    scene.render.image_settings.file_format = 'OPEN_EXR'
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
    import OpenEXR
    channels = OpenEXR.File(at(name + '.exr'), separate_channels=True).channels()
    return np.dstack([channels[c].pixels.astype('f4') for c in 'RGBA'])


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
    background = scene.world.node_tree.nodes['Background']
    background.inputs[0].default_value = (*sky, 1)
    background.inputs[1].default_value = sky_strength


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

    def bump(self, height, strength, distance):
        node = self.add('ShaderNodeBump')
        node.inputs['Strength'].default_value, node.inputs['Distance'].default_value = strength, distance
        self.put(height, node.inputs['Height'])
        return node.outputs[0]


def haze(n, surface):
    """Air in front of `surface`: thicker with distance, and lower in the valley."""
    place = n.add('ShaderNodeSeparateXYZ')
    n.put(n.position.outputs['Position'], place.inputs[0])
    distance = n.add('ShaderNodeCameraData').outputs['View Distance']
    deep = n.math('MULTIPLY', n.math('MAXIMUM', n.math('MULTIPLY', n.math('ADD', place.outputs[2], 250.), -.0011), 0.), .00012)
    depth = n.math('MULTIPLY', distance, n.math('ADD', deep, .000036))
    air = n.add('ShaderNodeEmission')
    air.inputs[0].default_value = (.30, .265, .43, 1)
    blend, output = n.add('ShaderNodeMixShader'), n.add('ShaderNodeOutputMaterial')
    n.put(n.math('SUBTRACT', 1., n.math('POWER', math.e, n.math('MULTIPLY', depth, -1.))), blend.inputs[0])
    n.put(surface, blend.inputs[1])
    n.put(air.outputs[0], blend.inputs[2])
    n.put(blend.outputs[0], output.inputs[0])
    return n.material


def evening(n, color):
    """The valley is already in the evening's shadow, below a soft line under Half Dome."""
    place = n.add('ShaderNodeSeparateXYZ')
    n.put(n.position.outputs['Position'], place.inputs[0])
    dusk = n.ramp(n.math('ADD', n.math('ADD', n.math('MULTIPLY', place.outputs[2], .0008), .62),
                         n.math('MULTIPLY', n.math('SUBTRACT', n.noise(.004, 6), .5), .12)),
                  .40, (.22, .21, .33), .70, (1, 1, 1))
    return n.mix(1., color, dusk, 'MULTIPLY')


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
    n = Nodes('Mountains')
    wall = n.add('ShaderNodeAttribute', attribute_name='wall').outputs['Fac']
    wooded = n.add('ShaderNodeAttribute', attribute_name='wooded').outputs['Fac']
    broad, grain, fine = n.noise(.006, 6), n.noise(.05, 9), n.noise(.22, 6)
    # Granite: pale, blotched warm and cool, stained black where water runs down the walls.
    granite = n.mix(n.ramp(broad, .35, (0, 0, 0), .65, (1, 1, 1)), (.40, .38, .37, 1), (.60, .56, .52, 1))
    granite = n.mix(.55, granite, n.ramp(grain, .3, (.55, .54, .56), .62, (1, 1, 1)), 'MULTIPLY')
    stains = n.add('ShaderNodeAttribute', attribute_name='stains').outputs['Fac']
    granite = n.mix(n.math('MULTIPLY', stains, .94), granite, (.055, .05, .06, 1))
    pale = n.ramp(n.noise(.05, 4, (1, 1, .06)), .60, (0, 0, 0), .72, (1, 1, 1))
    granite = n.mix(n.math('MULTIPLY', n.math('MULTIPLY', pale, wall), .45), granite, (.72, .68, .63, 1))
    fresh = n.add('ShaderNodeAttribute', attribute_name='fresh').outputs['Fac']
    granite = n.mix(n.math('MULTIPLY', fresh, .6), granite, (.80, .70, .56, 1))
    # Off the walls the rock is broken up by soil, dry grass and scrub, in patches of every size.
    scrub = n.add('ShaderNodeAttribute', attribute_name='scrub').outputs['Fac']
    patches = n.math('ADD', n.math('MULTIPLY', n.noise(.022, 10), .62), n.math('MULTIPLY', n.noise(.13, 8), .38))
    ground = n.mix(n.ramp(n.noise(.045, 7), .38, (0, 0, 0), .62, (1, 1, 1)), (.075, .080, .040, 1), (.215, .160, .095, 1))
    ground = n.mix(.6, ground, n.ramp(fine, .30, (.45, .45, .45), .68, (1.2, 1.2, 1.2)), 'MULTIPLY')
    cover = n.ramp(n.math('ADD', patches, n.math('MULTIPLY', n.math('SUBTRACT', scrub, .5), .34)), .44, (0, 0, 0), .54, (1, 1, 1))
    granite = n.mix(n.math('MULTIPLY', cover, n.ramp(scrub, .02, (0, 0, 0), .25, (1, 1, 1))), granite, ground)
    litter = n.mix(fine, (.05, .055, .03, 1), (.15, .12, .08, 1))
    color = n.mix(n.ramp(n.math('ADD', wooded, n.math('MULTIPLY', n.math('SUBTRACT', grain, .5), 1.1)), .42, (0, 0, 0), .58, (1, 1, 1)), granite, litter)
    # Joints, dark with soil and shadow, coming and going with the rock's broad patches; and three
    # sizes of relief in the normals: plates, joints, grain.
    # (never whole nets of them, which look like dried mud).
    joints = n.math('MULTIPLY', fractures(n, .013, (1, 1, .30), .020), n.ramp(n.noise(.014, 5), .53, (0, 0, 0), .62, (1, 1, 1)))
    color = n.mix(n.math('MULTIPLY', joints, .32), color, (.10, .085, .08, 1))
    surface = n.add('ShaderNodeBsdfPrincipled')
    n.put(evening(n, color), surface.inputs['Base Color'])
    n.put(n.math('SUBTRACT', .88, n.math('MULTIPLY', stains, .38)), surface.inputs['Roughness'])
    surface.inputs['Specular IOR Level'].default_value = .35
    relief = n.math('ADD', n.math('ADD', grain, n.math('MULTIPLY', fine, .3)), n.math('MULTIPLY', joints, -.22))
    n.put(n.bump(relief, .60, 7), surface.inputs['Normal'])
    return haze(n, surface.outputs[0])


def trees():
    """The forest's plants, a metre tall, as two collections. Trees: three firs (ragged skirts of
    boughs, narrowing to a tip) and three open-crowned pines (clumps of needles about a bare trunk).
    Shrubs: low, lumpy clumps."""
    import bpy
    n = Nodes('Conifer')
    tint = n.add('ShaderNodeObjectInfo').outputs['Random']
    needles = evening(n, n.mix(tint, (.022, .038, .020, 1), (.070, .082, .036, 1)))
    # Light comes through the boughs as well as off them.
    surface, through, both = n.add('ShaderNodeBsdfDiffuse'), n.add('ShaderNodeBsdfTranslucent'), n.add('ShaderNodeMixShader')
    n.put(needles, surface.inputs[0])
    n.put(needles, through.inputs[0])
    both.inputs[0].default_value = .3
    n.put(surface.outputs[0], both.inputs[1])
    n.put(through.outputs[0], both.inputs[2])
    material = haze(n, both.outputs[0])
    trees, shrubs = bpy.data.collections.new('Trees'), bpy.data.collections.new('Shrubs')

    def keep(points, faces, into):
        mesh = bpy.data.meshes.new('Plant')
        mesh.from_pydata([tuple(p) for p in points], [], [tuple(int(i) for i in f) for f in faces])
        mesh.materials.append(material)
        into.objects.link(bpy.data.objects.new('Plant', mesh))

    # A clump: an icosahedron, split once, every corner pushed in or out at random.
    g = (1 + 5 ** .5) / 2
    corners = [(-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1)]
    sides20 = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
               (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]

    def clumps(rng, blobs):
        points, faces = [], []
        for middle, size in blobs:
            ball, split, tris = [np.array(c, float) for c in corners], {}, []

            def between(i, j):
                key = (min(i, j), max(i, j))
                if key not in split:
                    ball.append(ball[i] + ball[j])
                    split[key] = len(ball) - 1
                return split[key]
            for a, b, c in sides20:
                ab, bc, ca = between(a, b), between(b, c), between(c, a)
                tris += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
            first = len(points)
            points += [np.array(middle) + v / np.linalg.norm(v) * np.array(size) * rng.uniform(.55, 1.25) for v in ball]
            faces += [(a + first, b + first, c + first) for a, b, c in tris]
        return points, faces
    for seed in range(3):
        rng = np.random.default_rng(40 + seed)
        blobs = [((0, 0, .3), (.012, .012, .34))]
        for k in range(26):
            h = rng.uniform(.24, .97)
            out, turn = (.13 + .03 * seed / 2) * min(1, (1.02 - h) / .38) ** .7 * rng.uniform(.2, 1), rng.uniform(0, 6.283)
            wide = rng.uniform(.040, .075) * (1.3 - .7 * h)
            blobs.append(((out * math.cos(turn), out * math.sin(turn), h), (wide, wide, wide * .95)))
        keep(*clumps(rng, blobs), trees)
        rng = np.random.default_rng(60 + seed)
        keep(*clumps(rng, [((rng.normal(0, .5), rng.normal(0, .5), rng.uniform(.2, .5)), (.5, .5, .42)) for k in range(4)]), shrubs)
    for seed, (spread, tiers) in enumerate(((.15, 12), (.115, 14), (.19, 11))):
        rng = np.random.default_rng(seed)
        points, faces = [], []
        for tier in range(tiers):
            t = tier / tiers
            low, high = .10 + .86 * t, min(1.0, .10 + .86 * t + .20 * (1 - t) + .07)
            reach = spread * (1 - t) ** .8 * rng.uniform(.8, 1.15)
            first, sides = len(points), 13
            turn = rng.uniform(0, 1)
            for k in range(sides):
                angle = (k + turn) / sides * 2 * math.pi
                out = reach * (1.0 if k % 2 else .45) * rng.uniform(.6, 1.25)
                points.append((out * math.cos(angle), out * math.sin(angle), low - (.03 if k % 2 else -.02)))
            points.append((rng.normal(0, .006), rng.normal(0, .006), high))
            faces += [(first + k, first + (k + 1) % sides, first + sides) for k in range(sides)]
        keep(points, faces, trees)
    return trees, shrubs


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
    light = np.maximum(light * np.array([.98, .99, 1.09], 'f4'), 1e-5) * exposure
    # Clarity: lifts what differs from its surroundings, at the scale of a buttress and of a crack.
    stops = np.log2(light @ luma)
    size = light.shape[1] / 5632 * (1 if light.shape[1] > 3000 else 4)
    detail = .14 * (stops - gaussian_filter(stops, 46 * size)) + .20 * (stops - gaussian_filter(stops, 5 * size))
    light = light * 2 ** np.clip(detail, -.8, .55)[..., None]
    light = .18 * (light / .18) ** 1.06
    # ACES, as fitted by Stephen Hill: bright colours roll off towards white instead of clipping.
    into = np.array([[.59719, .35458, .04823], [.07600, .90834, .01566], [.02840, .13383, .83777]], 'f4')
    back = np.array([[1.60475, -.53108, -.07367], [-.10208, 1.10813, -.00605], [-.00327, -.07276, 1.07602]], 'f4')
    v = light @ into.T
    v = (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081)
    v = np.clip(v @ back.T, 0, 1)
    v = np.where(v <= .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-6) ** (1 / 2.4) - .055)
    tone = (v @ luma)[..., None]
    v = tone + (v - tone) * 1.05
    v = v + (1 - tone) ** 3 * np.array([.060, .056, .092], 'f4') + tone ** 2 * np.array([.018, .004, -.020], 'f4')
    return np.clip(v, 0, 1)


def bleed(rgb, alpha):
    """Spreads the picture past its edges, so filtering at a skyline never samples empty pixels."""
    from scipy.ndimage import distance_transform_edt
    nearest = distance_transform_edt(alpha < .98, return_distances=False, return_indices=True)
    return rgb[nearest[0], nearest[1]]


def terrain(part=None, scale=1., samples=24):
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
    print('trees', len(places), 'shrubs', len(shrubs), flush=True)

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
    firs, bush = trees()
    plant(scene, places, tall, firs)
    plant(scene, shrubs, low, bush)
    add_light(scene, direction(**SUN), 13., (1., .47, .24), .012, (.30, .33, .72), .62)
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
    rgb = develop(lit * (1 - shade * (1 - np.array([.62, .62, .72], 'f4'))), EXPOSURE)
    if part:
        rgb = rgb * alpha[..., None] + np.array([.95, .60, .70]) * (1 - alpha[..., None])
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


def shelf(figure_path, scale=1.):
    import bpy
    from mathutils import Matrix, Vector, noise
    from PIL import Image
    up_z = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # the page's y-up into Blender
    scene = fresh_scene(*(int(v * scale) for v in SHELF_TEXTURE), 64)
    n = Nodes('Granite')
    surface, flat, output = n.add('ShaderNodeBsdfDiffuse'), n.add('ShaderNodeEmission'), n.add('ShaderNodeOutputMaterial')
    # Pale granite, blotched warm and cool, with dark lichen gathering in patches and rust where water
    # has sat. (The finest speckle and relief are the page's own: grain().)
    rock = n.ramp(n.noise(.8, 6), .34, (.40, .36, .35), .66, (.64, .57, .52))
    lichen = n.math('MULTIPLY', n.ramp(n.noise(5.5, 8), .54, (0, 0, 0), .60, (1, 1, 1)), n.ramp(n.noise(.55, 4), .46, (0, 0, 0), .62, (1, 1, 1)))
    rust = n.ramp(n.noise(1.1, 7), .56, (0, 0, 0), .72, (1, 1, 1))
    rock = n.mix(n.math('MULTIPLY', rust, .35), rock, (.52, .33, .22, 1))
    rock = n.mix(n.math('MULTIPLY', lichen, .62), rock, (.15, .14, .15, 1))
    joints = n.math('MULTIPLY', fractures(n, .30, (1, 1, 1), .008), n.ramp(n.noise(.6, 4), .50, (0, 0, 0), .60, (1, 1, 1)))
    hollows = n.ramp(n.noise(3.4, 7), .40, (1, 1, 1), .47, (0, 0, 0))
    rock = n.mix(n.math('MULTIPLY', joints, .75), rock, (.09, .075, .07, 1))
    rock = n.mix(n.math('MULTIPLY', hollows, .30), rock, (.22, .18, .17, 1))
    color = n.mix(1., rock, n.ramp(n.noise(26, 4), .36, (.78, .77, .80), .54, (1, 1, 1)), 'MULTIPLY')
    relief = n.math('ADD', n.math('ADD', n.noise(2.6, 7), n.math('MULTIPLY', n.noise(17, 6), .14)),
                    n.math('ADD', n.math('MULTIPLY', joints, -.40), n.math('MULTIPLY', hollows, -.12)))
    normal = n.bump(relief, .75, .10)
    n.put(normal, surface.inputs['Normal'])
    surface.inputs[0].default_value = (1, 1, 1, 1)
    n.put(surface.outputs[0], output.inputs[0])

    # One broad sheet of granite, level where he sits, rounding off smoothly at its lip.
    out = Vector((HEADING[0], HEADING[1]))
    across = Vector((-HEADING[1], HEADING[0]))
    # Rows bunch up towards the lip, where the surface turns, and columns towards him.
    u = np.concatenate([np.linspace(-REACH['left'], 6, 230), np.linspace(6, REACH['right'], 60)[1:]])
    v = REACH['out'] - (REACH['near'] + REACH['out']) * np.linspace(0, 1, 90) ** 1.5
    v = np.interp(np.linspace(0, 1, 130), np.linspace(0, 1, 90), v)

    def height(a, b):
        wave = .32 * noise.noise(Vector((a * .22, 4, 1))) + .10 * noise.noise(Vector((a * .8, 7, 1)))
        # Distance in from the far lip and the left end, joined as one rounded corner.
        far, side = (REACH['out'] + wave - .25 - b) / 1.7, (a + REACH['left'] - .3) / 2.9
        inside = 1 - math.hypot(max(0, 1 - far), max(0, 1 - side))
        z = -.62 * (1 - min(inside, 1)) ** 2.4 if inside > 0 else -.62 - 5.5 * -inside
        z += .035 * noise.fractal(Vector((a * .5, b * .8, 0)), 1., 2., 4) + .009 * noise.fractal(Vector((a * 3, b * 3, 5)), 1., 2., 3)
        # Weathered sheets: a few broad, low steps where a layer has flaked away, and a pair of joints
        # running across, worn soft.
        for offset, drop, seed in ((.16, .13, 9), (-.12, .09, 23)):
            sheet = noise.noise(Vector((a * .16 + 2, b * .38, seed))) + .10 * noise.noise(Vector((a * 1.3, b * 1.6, seed)))
            z -= drop / (1 + math.exp(-(sheet - offset) * 46))
        for start, lean in ((-2.4, .5), (3.9, .34)):
            line = a - start + lean * b + .35 * noise.noise(Vector((b * .7, start, 3)))
            z -= .07 * math.exp(-(line / .06) ** 2) * min(1, max(0, .7 + noise.noise(Vector((b * .5, start, 8)))))
        return z

    level = height(0, 0)
    points, uv = [], []
    for b in v:
        for a in u:
            place = across * a + out * b
            points.append((SEAT[0] + place.x, SEAT[1] + .02 + height(a, b) - level, SEAT[2] + place.y))
            uv.append(((a + REACH['left']) / (REACH['left'] + REACH['right']), (b + REACH['near']) / (REACH['near'] + REACH['out'])))
    points = np.array(points, 'f4')
    faces = quads(len(v), len(u))
    points.astype('<f4').tofile(at('shelf.positions'))
    np.array(uv, '<f4').tofile(at('shelf.uvs'))
    # Counter-clockwise from above.
    np.concatenate([faces[:, [0, 2, 1]], faces[:, [0, 3, 2]]]).astype('<u4').tofile(at('shelf.indices'))
    add_mesh(scene, np.stack([points[:, 0], -points[:, 2], points[:, 1]], -1), faces[:, ::-1], n.material)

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
    toward_sun = Vector((-out.x * .75 + across.x * .62, out.y * .75 - across.y * .62, .26))
    add_light(scene, toward_sun, math.pi, (1., 0., 0.), .03, (0., 0., 1.), 1.)

    # Straight down onto it: pictures that map back by position.
    width, depth = REACH['left'] + REACH['right'], REACH['near'] + REACH['out']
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
    n.put(normal, halve.inputs[0])
    halve.inputs['Scale'].default_value, shift.inputs[1].default_value = .5, (.5, .5, .5)
    n.put(halve.outputs[0], shift.inputs[0])
    n.put(shift.outputs[0], flat.inputs[0])
    # Into the page's axes: its z is Blender's -y.
    save('shelf-normal', render(scene, 'shelf-normal'), lambda v: np.dstack([v[..., 0], 1 - v[..., 1], v[..., 2]]))


def grain():
    """Granite up close, for tiling over the shelf: its micro relief (the slope across and along, in
    red and green) and its speckle (blue: mid grey, dark mica, pale quartz)."""
    from PIL import Image
    from scipy.ndimage import distance_transform_edt, gaussian_filter
    size = 1024
    rng = np.random.default_rng(12)
    layer = lambda s: (lambda v: (v - v.mean()) / v.std())(gaussian_filter(rng.normal(size=(size, size)), s, mode='wrap'))
    # Crystals: cells about random seeds, each its own height and shade.
    seeds = np.ones((size * 3, size * 3), bool)
    spots = rng.integers(0, size, (5200, 2))
    shade = np.zeros((size, size))
    shade[spots[:, 0], spots[:, 1]] = rng.normal(size=len(spots))
    for i in range(3):
        for j in range(3):
            seeds[spots[:, 0] + i * size, spots[:, 1] + j * size] = False
    nearest = distance_transform_edt(seeds, return_distances=False, return_indices=True)[:, size:2 * size, size:2 * size] % size
    crystal = shade[nearest[0], nearest[1]]
    pits = np.clip((layer(5) - 1.3) / .6, 0, 1)
    relief = gaussian_filter(crystal, 1.0, mode='wrap') * 1.1 + layer(1.5) * .5 + layer(7) * 2.6 + layer(22) * 5 - pits * 5
    slope = lambda axis: (np.roll(relief, -1, axis) - np.roll(relief, 1, axis)) / 2
    tone = .5 + .075 * gaussian_filter(crystal, .6, mode='wrap') + .035 * layer(9)
    tone = tone - .30 * (gaussian_filter((crystal < -1.25).astype(float), .7, mode='wrap')) + .12 * gaussian_filter((crystal > 1.4).astype(float), .7, mode='wrap') - .08 * pits
    picture = np.dstack([.5 - slope(1) * .20, .5 - slope(0) * .20, tone + .5 - tone.mean()])
    Image.fromarray((np.clip(picture, 0, 1) * 255 + .5).astype('u1')).save(at('grain.png'))


def clouds():
    """Thin evening cloud over a stretch of sky: red how much, green how lit from below."""
    from PIL import Image
    width, height = 4096, 1024
    across, up = np.meshgrid(np.linspace(-45, 45, width), np.linspace(32, 0, height))

    def value(x, y, seed):
        table = np.random.default_rng(seed).random((256, 256))
        i, j = np.floor(x).astype(int), np.floor(y).astype(int)
        f, g = x - i, y - j
        f, g = f * f * (3 - 2 * f), g * g * (3 - 2 * g)
        pick = lambda a, b: table[b % 256, a % 256]
        return (pick(i, j) * (1 - f) + pick(i + 1, j) * f) * (1 - g) + (pick(i, j + 1) * (1 - f) + pick(i + 1, j + 1) * f) * g

    def layers(x, y, seed, count=7):
        total, size = 0, .5
        for octave in range(count):
            total = total + size * value(x, y, seed + octave)
            x, y, size = x * 2.03 + 7.1, y * 2.03 + 3.7, size / 2
        return total

    # Rows of thin altocumulus, combed out by the wind, their edges torn finer and finer.
    bend, tear = layers(across * .08, up * .3, 50, 5), layers(across * .5, up * 1.6, 70, 7)
    x, y = across * .085 + bend * 1.1 + tear * .10, up * .36 - across * .012 + bend * .9 + tear * .16
    body, below = layers(x, y, 3, 10), layers(x + .05, y - .20, 3, 10)
    ripple = layers(across * .9 + bend * 5, up * 3.6 + bend * 4, 90, 6)
    amount = np.clip((body + .13 * (ripple - .5) - .49) / .24, 0, 1) ** 1.35
    wisps = np.clip((layers(across * .05 + bend, up * 1.3 + across * .05 + bend * 2.4 + tear * .5, 30, 9) - .52) / .3, 0, 1) * .38
    amount = np.maximum(amount, wisps) * np.clip((up - 3.6) / 3.5, 0, 1) * np.clip((32 - up) / 6, 0, 1)
    # Lit from underneath, and thickest where it's darkest.
    lit = np.clip((body - below) * 4.4 + .62 - .30 * np.clip((body - .60) / .2, 0, 1) + .25 * (ripple - .5), 0, 1)
    Image.fromarray((np.dstack([amount, lit, np.zeros_like(lit)]) * 255).astype('u1')).save(at('clouds.png'))


{'fetch': fetch, 'terrain': terrain, 'grade': grade,
 'test': lambda: terrain([float(v) for v in sys.argv[3].split(',')], float(sys.argv[4]), int(sys.argv[5])), 'shelf': lambda: shelf(sys.argv[3], float(sys.argv[4]) if len(sys.argv) > 4 else 1.), 'grain': grain, 'clouds': clouds}[STAGE]()
