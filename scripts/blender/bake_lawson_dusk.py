"""Lights the Lawson at dusk in Cycles and bakes that light into its vertices, with the car park
around it (CherryBlossomScene.jsx draws the result; scripts/assets/pack-lawson-dusk.mjs packs it).

    blender -b --python-exit-code 1 -P scripts/blender/bake_lawson_dusk.py -- \
        store.glb rider.glb dusk-environment.hdr <out dir> [samples]

store.glb and rider.glb are public/models' lawson-mobile and bicycle-rider-512, unpacked
(pack-lawson-dusk.mjs --unpack). Everything is in the store's metres, z up, the shopfront facing -y.
Writes store-dusk.glb (every mesh with the light on it, linear, as _SKY and _LAMPS), and
the same two for the rider (a vertex each) and the ground: rider-sky.npy, lot-lamps.npy and so on.
"""
import math, random, sys
import bmesh, bpy, numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
STORE, RIDER, SKY, OUT = args[:4]
SAMPLES = int(args[4]) if len(args) > 4 else 256
random.seed(11)
# The ground that gets its own light map: x from, y from, width, depth (lotSurface.js has the same).
LOT = (-32.0, -32.0, 54.0, 32.0)
# Where the rider stands, from his pose in sceneConfig.js: worked out in the store's metres.
UNIT = 0.98618 / (9.49000072479248 + 9.573999404907227) * 13
RIDER_SCALE, RIDER_TURN = 1.18 / UNIT, math.radians(-70.125 - 1.146)
RIDER_AT = Vector((-3.55, -19.0, 0.4893 * RIDER_SCALE))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def linear(hexed):
    c = [int(hexed[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]

materials = {}
def material(name, color, rough=0.8, metal=0.0, glow=0.0):
    if name in materials: return materials[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    c = linear(color)
    b.inputs['Base Color'].default_value = (*c, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if glow:
        b.inputs['Emission Color'].default_value = (*c, 1)
        b.inputs['Emission Strength'].default_value = glow
    materials[name] = m
    return m

parts = {}   # material name -> bmesh, so each material is one draw
def into(name):
    return parts.setdefault(name, bmesh.new())

def box(name, center, size, bevel=0.0, turn=0.0):
    bm = into(name)
    made = bmesh.ops.create_cube(bm, size=1)['verts']
    at = Matrix.Translation(center) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Diagonal((*size, 1))
    bmesh.ops.transform(bm, matrix=at, verts=made)
    if bevel:
        edges = {e for v in made for e in v.link_edges}
        bmesh.ops.bevel(bm, geom=list(edges), offset=bevel, segments=2, affect='EDGES', profile=0.7)

def tube(name, a, b, r, sides=8, r2=None):
    bm = into(name); a, b = Vector(a), Vector(b)
    made = bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r, radius2=r2 or r, depth=(b - a).length)['verts']
    bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4(), verts=made)

# --- The store, its long edges cut up so the light has points to land on.
bpy.ops.import_scene.gltf(filepath=STORE)
store = [o for o in bpy.data.objects if o.type == 'MESH']
for o in list(store):
    bpy.context.view_layer.objects.active = o
    o.data.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix()
    big = {'Interior': 0.75, 'Warm': 1.3, 'Concrete': 2.4, 'Refrigerator': 1.3, 'Entrance': 0.8, 'Lightbox': 3.0, 'Frosted': 0.5}
    limit = next((v for k, v in big.items() if o.name.startswith(k)), None)
    if limit:
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
        for _ in range(6):
            long = [e for e in bm.edges if e.calc_length() > limit]
            if not long: break
            bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=False)
            bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        bm.to_mesh(o.data); bm.free()
        if 'custom_normal' in o.data.attributes: o.data.attributes.remove(o.data.attributes['custom_normal'])
        o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(32))

# --- The car park.
concrete = material('Kerb concrete', '8d8a86', 0.9)
for x in (-14.6, -12.1, -7.4, -4.9, 2.4, 4.9, 7.4, 9.9):        # wheel stops, a little knocked about
    box('Kerb concrete', (x + random.uniform(-.05, .05), -9.4 + random.uniform(-.06, .06), 0.055), (1.75, 0.16, 0.12), 0.03, random.uniform(-.02, .02))
box('Kerb concrete', (-24, 7.2, 0.07), (28, 0.18, 0.16), 0.03)   # the lot's back edge

# Drinks machines against the store's left side.
material('Machine white', 'd8dade', 0.35); material('Machine red', 'a3201f', 0.35); material('Machine dark', '17191c', 0.4)
material('Machine light', 'eaf4ff', 0.4, glow=5.0)
cans = [('Can ' + str(i), c) for i, c in enumerate(('b8261f', '1f5aa8', 'e2b43a', '2f7d46', 'e9e6df', '5a3420', 'd9742b'))]
for n, c in cans: material(n, c, 0.35, glow=0.35)
for k, (x, body) in enumerate(((-11.0, 'Machine white'), (-12.12, 'Machine red'))):
    y = -4.35
    box(body, (x, y, 0.95), (1.03, 0.72, 1.83), 0.025)
    box('Machine dark', (x, y - 0.335, 1.32), (0.9, 0.08, 0.86), 0.01)
    box('Machine light', (x, y - 0.372, 1.775), (0.88, 0.02, 0.05))
    box('Machine light', (x, y - 0.378, 1.32), (0.86, 0.006, 0.80))
    for row in range(3):
        box('Machine dark', (x, y - 0.40, 0.955 + row * 0.27), (0.86, 0.05, 0.022))
        for i in range(9):
            n = cans[(i * 3 + row * 2 + k * 4 + random.randrange(3)) % 7][0]
            tube(n, (x - 0.38 + i * 0.095, y - 0.405, 0.968 + row * 0.27), (x - 0.38 + i * 0.095, y - 0.405, 1.12 + row * 0.27), 0.031)
            box('Machine light', (x - 0.38 + i * 0.095, y - 0.428, 0.945 + row * 0.27), (0.045, 0.006, 0.012))
    box('Machine dark', (x, y - 0.355, 0.36), (0.62, 0.03, 0.2), 0.01)
    box('Machine dark', (x + 0.36, y - 0.36, 0.76), (0.14, 0.02, 0.2), 0.005)

# A utility pole and its wires, off to the left behind.
material('Pole concrete', '6f6d6a', 0.9); material('Pole steel', '4c5055', 0.5, 0.6); material('Wire', '0c0d10', 0.7)
poles = [Vector((-25, 22, 0)), Vector((-60, 30, 0)), Vector((-100, 40, 0))]
for p in poles:
    tube('Pole concrete', p, p + Vector((0, 0, 10.4)), 0.17, 12, 0.11)
    for z, w in ((9.9, 1.9), (9.2, 1.5)):
        box('Pole steel', p + Vector((0, 0, z)), (0.09, w, 0.09))
        for s in (-1, -0.45, 0.45, 1): tube('Kerb concrete', p + Vector((0, s * w * 0.46, z + 0.04)), p + Vector((0, s * w * 0.46, z + 0.2)), 0.045, 6)
    tube('Pole steel', p + Vector((0.3, 0, 7.6)), p + Vector((0.3, 0, 8.5)), 0.24, 12)
    for z in (6.2, 6.7): box('Pole steel', p + Vector((0, 0, z)), (0.3, 0.3, 0.05))
def wire(a, b, sag, r=0.013):
    prev = None
    for i in range(25):
        t = i / 24
        q = a.lerp(b, t) - Vector((0, 0, sag * 4 * t * (1 - t)))
        if prev is not None: tube('Wire', prev, q, r, 3)
        prev = q
for a, b in ((poles[0], poles[1]), (poles[1], poles[2])):
    for dy, z, sag in ((-0.87, 10.1, 0.7), (0.0, 10.1, 0.75), (0.87, 10.1, 0.72), (-0.6, 9.4, 0.9), (0.6, 9.4, 0.86), (0, 6.7, 1.1), (0.05, 6.2, 1.3)):
        wire(a + Vector((0, dy, z)), b + Vector((0, dy, z)), sag, 0.02 if z < 7 else 0.012)

# The town beyond is pictures: render_town.py.

props = []
for name, bm in parts.items():
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    limit = {'Kerb concrete': 0.6, 'Machine white': 0.3, 'Machine red': 0.3}.get(name)
    for _ in range(5 if limit else 0):
        long = [e for e in bm.edges if e.calc_length() > limit]
        if long: bmesh.ops.subdivide_edges(bm, edges=long, cuts=1); bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    me.materials.append(materials[name]); props.append(o)
    me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(35))

# --- The rider, for his shadow and the light on him.
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=RIDER)
rider = next(o for o in set(bpy.data.objects) - before if o.type == 'MESH')
rider.data.transform(rider.matrix_world); rider.parent = None
rider.matrix_world = Matrix.Translation(RIDER_AT) @ Matrix.Rotation(RIDER_TURN, 4, 'Z') @ Matrix.Scale(RIDER_SCALE, 4)

# --- The ground, a grid to bake.
bpy.ops.mesh.primitive_plane_add(size=1); ground = bpy.context.object; ground.name = 'Lot'
ground.scale = (400, 400, 1); ground.data.materials.append(material('Asphalt', '3a3a3d', 0.9))
bpy.ops.mesh.primitive_plane_add(size=1, location=(LOT[0] + LOT[2] / 2, LOT[1] + LOT[3] / 2, 0.003))
patch = bpy.context.object; patch.name = 'Lot patch'; patch.scale = (LOT[2], LOT[3], 1)
patch.data.materials.append(bpy.data.materials['Asphalt'].copy())

# --- Light: the dusk sky, and the store's own.
world = bpy.data.worlds.new('Dusk'); scene.world = world; world.use_nodes = True
nt = world.node_tree; env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(SKY)
turn = nt.nodes.new('ShaderNodeMapping'); coord = nt.nodes.new('ShaderNodeTexCoord')
turn.inputs['Rotation'].default_value[2] = math.pi / 2
tint = nt.nodes.new('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.blend_type = 'MULTIPLY'; tint.inputs[0].default_value = 1
tint.inputs[7].default_value = (0.80, 0.82, 1.12, 1)
nt.links.new(coord.outputs['Generated'], turn.inputs['Vector']); nt.links.new(turn.outputs['Vector'], env.inputs['Vector'])
nt.links.new(env.outputs['Color'], tint.inputs[6]); nt.links.new(tint.outputs[2], nt.nodes['Background'].inputs['Color'])
nt.nodes['Background'].inputs['Strength'].default_value = 0.55

def shader(name): return next((m for m in bpy.data.materials if m.name.startswith(name)), None)
def emit(name, color, strength):
    b = shader(name).node_tree.nodes['Principled BSDF']
    for l in list(b.inputs['Emission Color'].links): shader(name).node_tree.links.remove(l)
    b.inputs['Emission Color'].default_value = (*color, 1); b.inputs['Emission Strength'].default_value = strength
emit('Fluorescent diffusers', (1.0, 0.93, 0.83), 7.0)
emit('Lightbox opal white', (0.93, 0.97, 1.0), 2.2)
emit('LAWSON cyan', (0.02, 0.32, 0.85), 1.1)
emit('LAWSON reference', (0.9, 0.96, 1.0), 1.6)
for name, tone in (('Blue tinted', 0.86), ('Frosted', 0.45)):
    m = shader(name); m.node_tree.nodes.clear()
    clear = m.node_tree.nodes.new('ShaderNodeBsdfTransparent'); clear.inputs[0].default_value = (tone, tone, tone, 1)
    m.node_tree.links.new(clear.outputs[0], m.node_tree.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
# Ceiling panels as area lights: the fluorescents alone are small and noisy to sample.
for x in (-6, -2, 2, 6):
    for y in (-3, 0.2, 3):
        light = bpy.data.lights.new('Ceiling', 'AREA'); light.shape = 'RECTANGLE'; light.size = 3.2; light.size_y = 0.5
        light.energy = 62; light.color = (1.0, 0.92, 0.81)
        o = bpy.data.objects.new('Ceiling', light); o.location = (x, y, 3.3); scene.collection.objects.link(o)

scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'; prefs.get_devices()
for dev in prefs.devices: dev.use = True
scene.cycles.device = 'GPU'; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = False
scene.cycles.max_bounces = 6; scene.cycles.diffuse_bounces = 5; scene.cycles.sample_clamp_indirect = 4
scene.render.bake.use_pass_direct = scene.render.bake.use_pass_indirect = True
scene.render.bake.use_pass_color = False

def bake(objects, target):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.bake(type='DIFFUSE', target=target)

# The sky's light and the lamps' apart, for pack-lawson-dusk.mjs to balance.
background = nt.nodes['Background'].inputs['Strength']
glowing = [(m, m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']) for m in bpy.data.materials
           if m.use_nodes and 'Principled BSDF' in m.node_tree.nodes]
strengths = [socket.default_value for _, socket in glowing]
lamps = [o for o in bpy.data.objects if o.type == 'LIGHT']
def only(sky):
    background.default_value = 1.0 if sky else 0.0
    for (_, socket), value in zip(glowing, strengths): socket.default_value = 0 if sky else value
    for lamp in lamps: lamp.hide_render = sky

skip = ('Blue tinted', 'Frosted')
lit = [o for o in store + props if not o.name.startswith(skip)]
# A vertex sunk inside another part bakes black, and each is noisy: average with its neighbours on
# the same surface.
def settle(o, name, passes, weight=0.5):
    me = o.data; n = len(me.vertices)
    c = np.zeros(n * 4, np.float32); me.color_attributes[name].data.foreach_get('color', c); c = c.reshape(n, 4)[:, :3]
    e = np.zeros(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2)
    for _ in range(passes):
        s = np.zeros_like(c); k = np.zeros(n)
        np.add.at(s, e[:, 0], c[e[:, 1]]); np.add.at(s, e[:, 1], c[e[:, 0]]); np.add.at(k, e.ravel(), 1)
        mean = s / np.maximum(k, 1)[:, None]
        c = np.where(k[:, None] > 0, c * (1 - weight) + mean * weight, c)
    me.color_attributes[name].data.foreach_set('color', np.hstack([c, np.ones((n, 1), np.float32)]).astype(np.float32).ravel())
    return c.astype(np.float32)

image = bpy.data.images.new('lot', 1024, 608, float_buffer=True)
nodes = patch.data.materials[0].node_tree.nodes
tex = nodes.new('ShaderNodeTexImage'); tex.image = image; nodes.active = tex
for name, sky in (('sky', True), ('lamps', False)):
    only(sky)
    ground.hide_render = False
    scene.cycles.samples = SAMPLES
    for o in lit + [rider]:
        o.data.color_attributes.active_color = o.data.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
    bake(lit + [rider], 'VERTEX_COLORS')
    for o in lit: settle(o, name, 2)
    np.save(f'{OUT}/rider-{name}.npy', settle(rider, name, 1, 0.35))
    ground.hide_render = True
    scene.cycles.samples = SAMPLES * 2
    bake([patch], 'IMAGE_TEXTURES')
    np.save(f'{OUT}/lot-{name}.npy', np.array(image.pixels[:], np.float32).reshape(608, 1024, 4)[::-1, :, :3])

bpy.ops.object.select_all(action='DESELECT')
for o in store + props: o.select_set(True)
for o in store + props:
    for name in ('sky', 'lamps'):
        if name in o.data.color_attributes: o.data.attributes[name].name = '_' + name.upper()
bpy.ops.export_scene.gltf(filepath=f'{OUT}/store-dusk.glb', use_selection=True, export_attributes=True,
                          export_vertex_color='NONE', export_apply=False)
for o in store + props: print('TRIS', o.name, len(o.data.polygons))
print('BAKED', sum(len(o.data.polygons) for o in store), 'store tris', sum(len(o.data.polygons) for o in props), 'props tris',
      sum(len(o.data.vertices) for o in store + props), 'verts')
