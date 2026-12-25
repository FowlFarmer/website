"""Builds the quests page's view from Yosemite Point (docs/yosemite-point-plan.md).

    python -m venv venv && venv/bin/pip install bpy rasterio pyproj scipy pillow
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


def stain(grid, wall):
    """Where water runs down the walls and blackens them: long upright streaks, in curtains."""
    x, y, z = np.moveaxis(grid, -1, 0)
    streak = fractal3(x / 15, y / 15, z / 900, 71, 3)
    curtain = fractal3(x / 170, y / 170, z / 420, 81, 3)
    return np.minimum(wall * 1.8, 1) * np.clip((streak + .75 * (curtain - .5) - .52) / .12, 0, 1)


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
    flat = np.stack([n[..., 0], n[..., 1], np.zeros_like(wall)], -1)
    flat /= np.maximum(np.linalg.norm(flat, axis=-1, keepdims=True), 1e-6)
    return grid + (flat * (wall * (relief - 15))[..., None]).astype('f4'), wall


def quads(rows, cols):
    i = np.arange(rows * cols).reshape(rows, cols)
    return np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)


def fresh_scene(width, height, samples):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    return scene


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
    air.inputs[0].default_value = (.44, .25, .56, 1)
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
                  .40, (.20, .17, .34), .70, (1, 1, 1))
    return n.mix(1., color, dusk, 'MULTIPLY')


def mountain_material():
    n = Nodes('Mountains')
    wall = n.add('ShaderNodeAttribute', attribute_name='wall').outputs['Fac']
    wooded = n.add('ShaderNodeAttribute', attribute_name='wooded').outputs['Fac']
    broad, grain, fine = n.noise(.006, 6), n.noise(.05, 9), n.noise(.22, 6)
    # Granite: pale, blotched warm and cool, stained black where water runs down the walls.
    granite = n.mix(n.ramp(broad, .35, (0, 0, 0), .65, (1, 1, 1)), (.40, .38, .37, 1), (.60, .56, .52, 1))
    granite = n.mix(.55, granite, n.ramp(grain, .3, (.55, .54, .56), .62, (1, 1, 1)), 'MULTIPLY')
    stains = n.add('ShaderNodeAttribute', attribute_name='stains').outputs['Fac']
    granite = n.mix(n.math('MULTIPLY', stains, .85), granite, (.10, .09, .11, 1))
    pale = n.ramp(n.noise(.05, 4, (1, 1, .06)), .60, (0, 0, 0), .72, (1, 1, 1))
    granite = n.mix(n.math('MULTIPLY', n.math('MULTIPLY', pale, wall), .45), granite, (.72, .68, .63, 1))
    litter = n.mix(fine, (.05, .055, .03, 1), (.15, .12, .08, 1))
    color = n.mix(n.ramp(n.math('ADD', wooded, n.math('MULTIPLY', n.math('SUBTRACT', grain, .5), 1.1)), .42, (0, 0, 0), .58, (1, 1, 1)), granite, litter)
    surface = n.add('ShaderNodeBsdfDiffuse')
    n.put(evening(n, color), surface.inputs[0])
    n.put(n.bump(n.math('ADD', grain, n.math('MULTIPLY', fine, .3)), .55, 7), surface.inputs['Normal'])
    return haze(n, surface.outputs[0])


def conifers():
    """Three rough conifers a metre tall: ragged skirts of boughs, narrowing to a tip."""
    import bpy
    n = Nodes('Conifer')
    tint = n.add('ShaderNodeObjectInfo').outputs['Random']
    surface = n.add('ShaderNodeBsdfDiffuse')
    n.put(evening(n, n.mix(tint, (.030, .050, .024, 1), (.085, .100, .042, 1))), surface.inputs[0])
    material = haze(n, surface.outputs[0])
    trees = bpy.data.collections.new('Conifers')
    for seed, (spread, tiers) in enumerate(((.17, 7), (.13, 8), (.21, 6))):
        rng = np.random.default_rng(seed)
        points, faces = [], []
        for tier in range(tiers):
            t = tier / tiers
            low, high = .10 + .86 * t, min(1.0, .10 + .86 * t + .30 * (1 - t) + .10)
            reach = spread * (1 - t) ** .8 * rng.uniform(.8, 1.15)
            first, sides = len(points), 9
            turn = rng.uniform(0, 1)
            for k in range(sides):
                angle = (k + turn) / sides * 2 * math.pi
                out = reach * (1.0 if k % 2 else .62) * rng.uniform(.8, 1.2)
                points.append((out * math.cos(angle), out * math.sin(angle), low - (.03 if k % 2 else -.02)))
            points.append((rng.normal(0, .006), rng.normal(0, .006), high))
            faces += [(first + k, first + (k + 1) % sides, first + sides) for k in range(sides)]
        mesh = bpy.data.meshes.new('Conifer')
        mesh.from_pydata(points, [], faces)
        mesh.materials.append(material)
        trees.objects.link(bpy.data.objects.new('Conifer', mesh))
    return trees


def plant(scene, places, heights):
    """An instanced conifer at each of `places`."""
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
    kinds.inputs['Collection'].default_value = conifers()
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


def alpenglow(rgb):
    """The grade: sunlit rock pushed towards orange-pink, shade left violet."""
    light = rgb @ np.array([.3, .59, .11])
    warm = np.clip((rgb[..., 0] - rgb[..., 2] + .10) / .22, 0, 1) * np.clip((light - .30) / .35, 0, 1) * .46
    return rgb * (1 - warm[..., None]) + warm[..., None] * light[..., None] * np.array([1.34, .84, .70])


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
    print('trees', len(places), flush=True)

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

    def rock(points, wall, wooded, stains):
        mesh = add_mesh(scene, points.reshape(-1, 3), quads(*points.shape[:2]), material).data
        for name, values in (('wall', wall), ('wooded', wooded), ('stains', stains)):
            mesh.attributes.new(name, 'FLOAT', 'POINT').data.foreach_set('value', values.astype('f4').ravel())
    rock(grid, wall, wooded, stain(grid, wall))
    # The rest of the way round, coarser: out of sight, but it throws the evening's shadows.
    rest = ground.polar(np.linspace(last - .5, first + 360.5, 420),
                        np.concatenate([np.arange(CLEAN_ZONE, 3000, 25.), np.arange(3000, 8000, 60.)]))
    rock(rest, np.zeros(rest.shape[:2]), np.ones(rest.shape[:2]), np.zeros(rest.shape[:2]))
    plant(scene, places, tall)
    add_light(scene, direction(**SUN), 12., (1., .40, .17), .02, (.28, .30, .85), .40)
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
    name = 'test' if part else 'terrain'
    scene.render.filepath = at(name + '-raw.png')
    bpy.ops.render.render(write_still=True)
    raw = np.asarray(Image.open(at(name + '-raw.png')).convert('RGBA')).astype('f4') / 255
    rgb, alpha = alpenglow(raw[..., :3]), raw[..., 3]
    if part:
        sky = np.array([.95, .60, .70])
        Image.fromarray(((rgb * alpha[..., None] + sky * (1 - alpha[..., None])).clip(0, 1) * 255).astype('u1')).save(at('test.png'))
        return
    grade()


def grade():
    """Finishes the terrain's render: the colour, and the evening drawn over the near slope."""
    from PIL import Image
    raw = np.asarray(Image.open(at('terrain-raw.png')).convert('RGBA')).astype('f4') / 255
    rgb, alpha = alpenglow(raw[..., :3]), raw[..., 3]
    rows, columns = alpha.shape
    tall = math.tan(math.radians(BAKE['fov'] / 2))
    azimuth = BAKE['yaw'] + np.degrees(np.arctan(np.linspace(-1, 1, columns) * tall * columns / rows))
    elevation = BAKE['pitch'] + np.degrees(np.arctan(np.linspace(1, -1, rows) * tall))
    smooth = lambda t: (lambda c: c * c * (3 - 2 * c))(np.clip(t, 0, 1))
    # Shade climbs the slope that lies behind the quest card, so the eye goes to Half Dome.
    shade = np.outer(smooth((-1.2 - elevation) / 4.6), smooth((102 - azimuth) / 5))[..., None].astype('f4')
    rgb = rgb * (1 - shade * (1 - np.array([.40, .39, .62], 'f4')))
    # The skyline's coverage goes in the alpha, kept off zero so no colour is lost there.
    picture = np.dstack([bleed(rgb, alpha), .15 + .85 * alpha])
    Image.fromarray((picture.clip(0, 1) * 255).astype('u1')).save(at('terrain.png'))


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
    scene = fresh_scene(*(int(v * scale) for v in SHELF_TEXTURE), 48)
    n = Nodes('Granite')
    surface, output = n.add('ShaderNodeBsdfPrincipled'), n.add('ShaderNodeOutputMaterial')
    surface.inputs['Roughness'].default_value = .78
    # Pale granite, blotched warm and cool, with dark lichen gathering in patches and rust where water
    # has sat. (The finest speckle is the page's own: grain().)
    rock = n.ramp(n.noise(.8, 6), .34, (.40, .36, .35), .66, (.64, .57, .52))
    lichen = n.math('MULTIPLY', n.ramp(n.noise(5.5, 8), .54, (0, 0, 0), .60, (1, 1, 1)), n.ramp(n.noise(.55, 4), .46, (0, 0, 0), .62, (1, 1, 1)))
    rust = n.ramp(n.noise(1.1, 7), .56, (0, 0, 0), .72, (1, 1, 1))
    rock = n.mix(n.math('MULTIPLY', rust, .35), rock, (.52, .33, .22, 1))
    rock = n.mix(n.math('MULTIPLY', lichen, .62), rock, (.15, .14, .15, 1))
    n.put(n.mix(1., rock, n.ramp(n.noise(26, 4), .36, (.80, .79, .81), .54, (1, 1, 1)), 'MULTIPLY'), surface.inputs['Base Color'])
    n.put(n.bump(n.math('ADD', n.noise(2.6, 5), n.math('MULTIPLY', n.noise(17, 6), .08)), .30, .10), surface.inputs['Normal'])
    n.put(surface.outputs[0], output.inputs[0])

    # One broad sheet of granite, level where he sits, rounding off smoothly at its lip.
    out = Vector((HEADING[0], HEADING[1]))
    across = Vector((-HEADING[1], HEADING[0]))
    # Rows bunch up towards the lip, where the surface turns.
    # and columns towards him.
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
    toward_sun = Vector((-out.x * .75 + across.x * .62, out.y * .75 - across.y * .62, .26))
    add_light(scene, toward_sun, 7.5, (1., .43, .22), .03, (.36, .37, .82), .42)

    # The light, straight down onto it: one picture that maps back by position.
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
    scene.render.filepath = at('shelf-raw.png')
    bpy.ops.render.render(write_still=True)
    raw = np.asarray(Image.open(at('shelf-raw.png')).convert('RGBA')).astype('f4') / 255
    Image.fromarray((bleed(raw[..., :3], raw[..., 3]).clip(0, 1) * 255).astype('u1')).save(at('shelf.png'))


def grain():
    """Granite up close, for tiling over the shelf: mid grey, darker where the mica is."""
    from PIL import Image
    from scipy.ndimage import gaussian_filter
    rng = np.random.default_rng(12)
    layer = lambda size: (lambda v: (v - v.mean()) / v.std())(gaussian_filter(rng.normal(size=(512, 512)), size, mode='wrap'))
    tone = .5 + .055 * layer(1.0) + .05 * layer(2.6) + .035 * layer(9)
    tone -= .20 * np.clip((layer(1.7) - 1.25) / .5, 0, 1)
    tone += .12 * np.clip((layer(2.1) - 1.5) / .5, 0, 1)
    Image.fromarray((np.clip(tone + .5 - tone.mean(), 0, 1) * 255).astype('u1')).save(at('grain.png'))


def clouds():
    """Thin evening cloud over a stretch of sky: red how much, green how lit from below."""
    from PIL import Image
    width, height = 2048, 512
    across, up = np.meshgrid(np.linspace(-60, 60, width), np.linspace(32, 0, height))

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

    bend = layers(across * .08, up * .3, 50, 4)
    x, y = across * .075 + bend * 1.1, up * .36 - across * .012 + bend * .9
    body, below = layers(x, y, 3), layers(x + .05, y - .22, 3)
    amount = np.clip((body - .50) / .22, 0, 1)
    amount = amount ** 2 * (3 - 2 * amount) * np.clip((up - 3.6) / 3.5, 0, 1) * np.clip((32 - up) / 6, 0, 1)
    lit = np.clip((body - below) * 4 + .55, 0, 1)
    Image.fromarray((np.dstack([amount, lit, np.zeros_like(lit)]) * 255).astype('u1')).save(at('clouds.png'))


{'fetch': fetch, 'terrain': terrain, 'grade': grade,
 'test': lambda: terrain([float(v) for v in sys.argv[3].split(',')], float(sys.argv[4]), int(sys.argv[5])), 'shelf': lambda: shelf(sys.argv[3], float(sys.argv[4]) if len(sys.argv) > 4 else 1.), 'grain': grain, 'clouds': clouds}[STAGE]()
