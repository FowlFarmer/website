"""Builds the quests page's view from Yosemite Point (docs/yosemite-point-plan.md).

    python -m venv venv && venv/bin/pip install bpy rasterio pyproj scipy pillow
    venv/bin/python scripts/assets/build-yosemite.py WORK fetch     # lidar, once
    venv/bin/python scripts/assets/build-yosemite.py WORK terrain   # mesh + baked picture (minutes)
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
BAKE = dict(yaw=101.0, pitch=-4.5, fov=36.0, width=4096, height=2048)
SUN = dict(azimuth=268.0, elevation=5.0)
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

    def polar(self, azimuths, distances, smooth=None):
        from scipy.ndimage import gaussian_filter
        a, r = np.radians(azimuths)[None, :], distances[:, None]
        x, y = r * np.sin(a), r * np.cos(a)
        z = self((x + self.eye[0]).ravel(), (y + self.eye[1]).ravel()).reshape(x.shape) - VIEWPOINT[2]
        if smooth:
            z = gaussian_filter(z, smooth)
        # The Earth's curve, less what the air bends back.
        return np.stack([x, y, z - r ** 2 / (2 * 6371000 * 1.16)], -1).astype('f4')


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


def mountain_material():
    n = Nodes('Mountains')
    normal, place = n.add('ShaderNodeSeparateXYZ'), n.add('ShaderNodeSeparateXYZ')
    n.put(n.position.outputs['Normal'], normal.inputs[0])
    n.put(n.position.outputs['Position'], place.inputs[0])
    height = place.outputs[2]
    streaks, patches, fine = n.noise(.03, 8, (1, 1, .07)), n.noise(.004, 6), n.noise(.06, 6)
    rock = n.mix(n.ramp(streaks, .35, (0, 0, 0), .65, (1, 1, 1)),
                 n.ramp(patches, .3, (.30, .28, .28), .7, (.42, .39, .37)),
                 n.ramp(patches, .3, (.50, .47, .45), .7, (.60, .57, .54)))
    forest = n.ramp(fine, .3, (.018, .035, .022), .7, (.05, .075, .04))
    # Trees hold on the gentler slopes and thin out towards the high domes.
    gentle = n.ramp(n.math('ADD', normal.outputs[2], n.math('MULTIPLY', n.math('SUBTRACT', fine, .5), .55)),
                    .66, (0, 0, 0), .80, (1, 1, 1))
    low = n.ramp(n.math('ADD', n.math('MULTIPLY', height, .0012), n.math('MULTIPLY', patches, .6)),
                 .32, (1, 1, 1), .62, (.12, .12, .12))
    color = n.mix(n.math('MULTIPLY', gentle, low), rock, forest)
    # The valley is already in the evening's shadow, below a soft line under Half Dome.
    dusk = n.ramp(n.math('ADD', n.math('ADD', n.math('MULTIPLY', height, .0008), .62),
                         n.math('MULTIPLY', n.math('SUBTRACT', patches, .5), .12)),
                  .40, (.20, .17, .34), .74, (1, 1, 1))
    surface = n.add('ShaderNodeBsdfDiffuse')
    n.put(n.mix(1., color, dusk, 'MULTIPLY'), surface.inputs[0])
    n.put(n.bump(n.math('ADD', streaks, n.math('MULTIPLY', fine, .6)), .55, 14), surface.inputs['Normal'])
    # Haze: thicker with distance, and lower in the valley.
    distance = n.add('ShaderNodeCameraData').outputs['View Distance']
    deep = n.math('MULTIPLY', n.math('MAXIMUM', n.math('MULTIPLY', height, -.0009), 0.), .00010)
    depth = n.math('MULTIPLY', distance, n.math('ADD', deep, .00006))
    haze = n.add('ShaderNodeEmission')
    haze.inputs[0].default_value = (.42, .27, .60, 1)
    blend, output = n.add('ShaderNodeMixShader'), n.add('ShaderNodeOutputMaterial')
    n.put(n.math('SUBTRACT', 1., n.math('POWER', math.e, n.math('MULTIPLY', depth, -1.))), blend.inputs[0])
    n.put(surface.outputs[0], blend.inputs[1])
    n.put(haze.outputs[0], blend.inputs[2])
    n.put(blend.outputs[0], output.inputs[0])
    return n.material


def direction(azimuth, elevation):
    a, e = math.radians(azimuth), math.radians(elevation)
    return math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)


def alpenglow(rgb):
    """The grade: sunlit rock pushed towards orange-pink, shade left violet."""
    light = rgb @ np.array([.3, .59, .11])
    warm = np.clip((rgb[..., 0] - rgb[..., 2] + .10) / .22, 0, 1) * np.clip((light - .30) / .35, 0, 1) * .62
    return rgb * (1 - warm[..., None]) + warm[..., None] * light[..., None] * np.array([1.34, .84, .70])


def bleed(rgb, alpha):
    """Spreads the picture past its edges, so filtering at a skyline never samples empty pixels."""
    from scipy.ndimage import distance_transform_edt
    nearest = distance_transform_edt(alpha < .98, return_distances=False, return_indices=True)
    return rgb[nearest[0], nearest[1]]


def terrain():
    import bpy
    from mathutils import Vector
    from PIL import Image
    ground = Ground()
    half = math.degrees(math.atan(math.tan(math.radians(BAKE['fov'] / 2)) * BAKE['width'] / BAKE['height']))
    left, right = BAKE['yaw'] - half - 1.5, BAKE['yaw'] + half + 1.5
    azimuths = np.linspace(left, right, 1300)
    distances = np.concatenate([np.arange(CLEAN_ZONE, 7000, 5.), np.arange(7000, 13500, 18.)])
    grid = ground.polar(azimuths, distances, (1., .8))

    # For the page: the same surface on a coarser grid, without what no view can see.
    keep_rows, keep_cols = np.arange(0, len(distances), 3), np.arange(0, len(azimuths), 2)
    page = grid[np.ix_(keep_rows, keep_cols)]
    rise = np.degrees(np.arctan2(page[..., 2], np.hypot(page[..., 0], page[..., 1])))
    skyline = np.maximum.accumulate(rise, axis=0)
    faces = quads(*rise.shape)
    seen = (rise > skyline - 1.0) & (rise > -26)
    faces = faces[seen.ravel()[faces].any(axis=1)]
    page.reshape(-1, 3).astype('<f4').tofile(at('terrain.positions'))
    np.concatenate([faces[:, [0, 1, 2]], faces[:, [0, 2, 3]]]).astype('<u4').tofile(at('terrain.indices'))
    json.dump(BAKE, open(at('bake.json'), 'w'))

    scene = fresh_scene(BAKE['width'], BAKE['height'], 10)
    material = mountain_material()
    add_mesh(scene, grid.reshape(-1, 3), quads(*grid.shape[:2]), material)
    # The rest of the way round, coarser: out of sight, but it throws the evening's shadows.
    rest = ground.polar(np.linspace(right - .5, left + 360.5, 420),
                        np.concatenate([np.arange(CLEAN_ZONE, 3000, 25.), np.arange(3000, 8000, 60.)]))
    add_mesh(scene, rest.reshape(-1, 3), quads(*rest.shape[:2]), material)
    add_light(scene, direction(**SUN), 7.5, (1., .36, .17), .02, (.30, .33, .85), .42)
    camera = bpy.data.objects.new('Bake', bpy.data.cameras.new('Bake'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.sensor_fit = 'VERTICAL'
    camera.data.angle_y = math.radians(BAKE['fov'])
    camera.data.clip_start, camera.data.clip_end = 10, 30000
    camera.rotation_euler = Vector(direction(BAKE['yaw'], BAKE['pitch'])).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = at('terrain-raw.png')
    bpy.ops.render.render(write_still=True)
    raw = np.asarray(Image.open(at('terrain-raw.png')).convert('RGBA')).astype('f4') / 255
    rgb = bleed(alpenglow(raw[..., :3]), raw[..., 3])
    Image.fromarray((rgb.clip(0, 1) * 255).astype('u1')).save(at('terrain.png'))


# The shelf, in the figure's scene (kitsuneRig.js: y up, metres). His seat there, his placed matrix,
# and the camera's level heading, read from the running scene (/quests?debug).
SEAT = (-.5595, -1.2617, -12.2131)
FIGURE = ((-.181638, 0, -.934447, -.714625), (0, .951936, 0, -.496936), (.934447, 0, -.181638, -12.616507), (0, 0, 0, 1))
HEADING = (-.27249, -.96216)
# How far it reaches from his seat: left and right across the view, towards the camera and out.
REACH = dict(left=5.6, right=18., near=8.5, out=1.9)
SHELF_TEXTURE = (2048, 1024)


def shelf(figure_path):
    import bpy
    from mathutils import Matrix, Vector, noise
    from PIL import Image
    up_z = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # the page's y-up into Blender
    scene = fresh_scene(*SHELF_TEXTURE, 96)
    n = Nodes('Granite')
    surface, output = n.add('ShaderNodeBsdfPrincipled'), n.add('ShaderNodeOutputMaterial')
    surface.inputs['Roughness'].default_value = .78
    speckle = n.ramp(n.noise(42, 2), .36, (.50, .49, .51), .5, (1, 1, 1))
    n.put(n.mix(1., n.ramp(n.noise(.7, 5), .35, (.34, .32, .32), .65, (.50, .47, .45)), speckle, 'MULTIPLY'), surface.inputs['Base Color'])
    n.put(n.bump(n.noise(9, 8), .35, .03), surface.inputs['Normal'])
    n.put(surface.outputs[0], output.inputs[0])

    # One broad sheet of granite, level where he sits, rounding off smoothly at its lip.
    out = Vector((HEADING[0], HEADING[1]))
    across = Vector((-HEADING[1], HEADING[0]))
    # Rows bunch up towards the lip, where the surface turns.
    u = np.linspace(-REACH['left'], REACH['right'], 190)
    v = REACH['out'] - (REACH['near'] + REACH['out']) * np.linspace(0, 1, 90) ** 1.5

    def height(a, b):
        wave = .32 * noise.noise(Vector((a * .22, 4, 1))) + .10 * noise.noise(Vector((a * .8, 7, 1)))
        # Distance in from the far lip and the left end, joined as one rounded corner.
        far, side = (REACH['out'] + wave - .25 - b) / 1.7, (a + REACH['left'] - .3) / 2.9
        inside = 1 - math.hypot(max(0, 1 - far), max(0, 1 - side))
        z = -.62 * (1 - min(inside, 1)) ** 2.4 if inside > 0 else -.62 - 5.5 * -inside
        z += .035 * noise.fractal(Vector((a * .5, b * .8, 0)), 1., 2., 4) + .009 * noise.fractal(Vector((a * 3, b * 3, 5)), 1., 2., 3)
        sheet = noise.noise(Vector((a * .14 + 2, b * .40, 9)))
        return z - .09 / (1 + math.exp(-(sheet - .16) * 50))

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
    add_light(scene, toward_sun, 4.8, (1., .42, .22), .035, (.42, .42, .80), .45)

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


{'fetch': fetch, 'terrain': terrain, 'shelf': lambda: shelf(sys.argv[3]), 'clouds': clouds}[STAGE]()
