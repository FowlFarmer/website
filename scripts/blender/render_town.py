"""Renders the town behind the Lawson, once, as the scene's camera sees it: scanned trees one by one,
and the houses in layers by distance. The page stands the pictures up at their real distances
(src/components/scene/lawsonTown.js; scripts/assets/pack-lawson-town.mjs packs them).

    blender -b --python-exit-code 1 -P scripts/blender/render_town.py -- \
        trees <dusk-environment.hdr> <out dir> <samples> <scan.blend> <object[:bare]> ...
    blender -b --python-exit-code 1 -P scripts/blender/render_town.py -- \
        houses <dusk-environment.hdr> <out dir> <samples> <textures dir> [width] [layer:from:to]

    ... render_town.py -- shop <dusk-environment.hdr> <out dir> <samples> <textures dir> <width> <art dir>
        (render_shop.py: the Lawson's inside, with draw-shop-art.py's packets and posters)

    ... render_town.py -- forecourt <dusk-environment.hdr> <out dir> <samples> <textures dir> <pixels per metre at a metre>
        <art dir> <cars dir> <bake dir> [card ...]
        (render_forecourt.py: the cars and clutter on the tarmac, and their shadows on it)

The trees are Poly Haven's pine_tree_01, fir_tree_01 and tree_small_02 (CC0; 1k .blend files);
`:bare` leaves a tree's leaves off, for winter. The last argument draws part of one
layer, large, to look at closely. Metres, z up, in the store's frame (bake_lawson_dusk.py),
under the same sky. Writes linear, premultiplied half floats: <name>.npy and <name>.json.
"""
import json, math, random, sys, time
import bpy, numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
START = time.time()
STAGE, SKY, OUT, SAMPLES = args[0], args[1], args[2], int(args[3])
# The camera (sceneConfig.js).
EYE = Vector((-3.6013, -49.9978, 3.0157))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# --- The dusk sky, as bake_lawson_dusk.py has it.
world = bpy.data.worlds.new('Dusk'); scene.world = world; world.use_nodes = True
nt = world.node_tree; env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(SKY)
turn = nt.nodes.new('ShaderNodeMapping'); coord = nt.nodes.new('ShaderNodeTexCoord')
turn.inputs['Rotation'].default_value[2] = math.pi / 2
tint = nt.nodes.new('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.blend_type = 'MULTIPLY'; tint.inputs[0].default_value = 1
tint.inputs[7].default_value = (0.80, 0.82, 1.12, 1)
nt.links.new(coord.outputs['Generated'], turn.inputs['Vector']); nt.links.new(turn.outputs['Vector'], env.inputs['Vector'])
nt.links.new(env.outputs['Color'], tint.inputs[6]); nt.links.new(tint.outputs[2], nt.nodes['Background'].inputs['Color'])
nt.nodes['Background'].inputs['Strength'].default_value = 1.0

scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'; prefs.get_devices()
for dev in prefs.devices: dev.use = True
scene.cycles.device = 'GPU'; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6; scene.cycles.transparent_max_bounces = 24
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'OPEN_EXR'; scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'Raw'
lens = bpy.data.cameras.new('Eye'); lens.sensor_fit = 'HORIZONTAL'; lens.clip_end = 2000
camera = bpy.data.objects.new('Eye', lens); scene.collection.objects.link(camera); scene.camera = camera

def draw(name, width, height, **about):
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = width, height, 100
    scene.render.filepath = f'{OUT}/{name}.exr'
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(scene.render.filepath)
    np.save(f'{OUT}/{name}.npy', np.array(image.pixels[:], np.float32).reshape(height, width, 4)[::-1].astype(np.float16))
    json.dump(dict(width=width, height=height, **about), open(f'{OUT}/{name}.json', 'w'))
    print('DREW', name, width, height, about, flush=True)

def look(x0, x1, y0, y1):
    """Aims level, straight back, at the window x0..x1, y0..y1 (metres across at one metre off)."""
    camera.rotation_euler = (math.pi / 2, 0, 0)
    lens.sensor_width = 36; lens.lens = 36 / (x1 - x0)
    lens.shift_x = (x0 + x1) / 2 / (x1 - x0); lens.shift_y = (y0 + y1) / 2 / (x1 - x0)

def plane(size, color):
    bpy.ops.mesh.primitive_plane_add(size=size); o = bpy.context.object
    m = bpy.data.materials.new('Ground'); m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*color, 1)
    o.data.materials.append(m); o.visible_camera = False
    return o

if STAGE == 'trees':
    plane(300, (0.035, 0.034, 0.032))
    source = args[4]
    for wanted in args[5:]:
        name, _, bare = wanted.partition(':')
        with bpy.data.libraries.load(source) as (there, here): here.objects = [name]
        tree = here.objects[0]; scene.collection.objects.link(tree)
        tree.location = (0, 0, 0); tree.hide_render = False
        if bare:
            none = bpy.data.materials.new('None'); none.use_nodes = True; none.node_tree.nodes.clear()
            clear = none.node_tree.nodes.new('ShaderNodeBsdfTransparent')
            none.node_tree.links.new(clear.outputs[0], none.node_tree.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
            for slot in tree.material_slots:
                if 'leaves' in slot.material.name or 'leaf' in slot.material.name: slot.material = none
        bpy.context.view_layer.update()
        depsgraph = bpy.context.evaluated_depsgraph_get()
        low, high = Vector((1e9,) * 3), Vector((-1e9,) * 3)
        for each in depsgraph.object_instances:
            if each.object.type != 'MESH' or each.object.name.startswith('Plane'): continue
            for c in each.object.bound_box:
                p = each.matrix_world @ Vector(c)
                low = Vector(map(min, low, p)); high = Vector(map(max, high, p))
        size = high - low; far = 90
        across = max(abs(low.x), abs(high.x), abs(low.y), abs(high.y)) * 1.04
        camera.location = (0, -far, 3)
        look(-across / far, across / far, -3 / far, (high.z * 1.02 - 3) / far)
        height = 896; width = round(height * 2 * across / (high.z * 1.02) / 2) * 2
        draw(name + ('_bare' if bare else ''), width, height, metres=[2 * across, high.z * 1.02], size=list(size))
        bpy.data.objects.remove(tree)

if STAGE in ('houses', 'shop', 'forecourt'):
    TEXTURES, WIDTH = args[4], int(args[5]) if len(args) > 5 else 4096
    CLOSE = args[6].split(':') if len(args) > 6 and STAGE == 'houses' else None
    random.seed(23)
    # Against the bright sky, a town is mostly shadow: exposed for the sky, as a photograph would be.
    nt.nodes['Background'].inputs['Strength'].default_value = 0.42
    dice = random.uniform

    # --- Materials: scans laid on by position, so nothing needs unwrapping; walls streaked by rain.
    def linear(hexed):
        c = [int(hexed[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    materials = {}
    def material(name, color, rough=0.8, metal=0.0, scan=None, metres=2.0, uv=False, worn=0.0, siding=0.0, glow=None, bump=0.5, punch=1.2, much=0.7):
        m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']
        new, join = t.nodes.new, t.links.new
        b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
        rgb = new('ShaderNodeRGB'); rgb.outputs[0].default_value = (*linear(color), 1); out = rgb.outputs[0]
        where = new('ShaderNodeNewGeometry').outputs['Position']
        def times(a, b_, amount=1.0):
            mix = new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = amount
            join(a, mix.inputs[6]); join(b_, mix.inputs[7]); return mix.outputs[2]
        normal = None
        if scan:
            place = new('ShaderNodeMapping'); place.inputs['Scale'].default_value = (1 / metres,) * 3
            join(new('ShaderNodeTexCoord').outputs['UV'] if uv else where, place.inputs['Vector'])
            def picture(kind, data):
                i = new('ShaderNodeTexImage'); i.image = bpy.data.images.load(f'{TEXTURES}/{scan}_{kind}.jpg', check_existing=True)
                if data: i.image.colorspace_settings.name = 'Non-Color'
                if not uv: i.projection = 'BOX'; i.projection_blend = 0.1
                join(place.outputs[0], i.inputs[0]); return i.outputs[0]
            # The scan evened to about 1 and its contrast raised, over the paint's colour: at a hundred
            # metres only the big stains and patches of it are left to see.
            photo = picture('diffuse', False); pixels = np.array(photo.node.image.pixels[:], np.float32).reshape(-1, 4)[:, :3]
            curve = new('ShaderNodeGamma'); curve.inputs[1].default_value = punch; join(photo, curve.inputs[0])
            lift = new('ShaderNodeMix'); lift.data_type = 'RGBA'; lift.blend_type = 'MULTIPLY'; lift.inputs[0].default_value = 1; lift.clamp_result = False
            join(curve.outputs[0], lift.inputs[6]); lift.inputs[7].default_value = (1 / float((pixels.mean(1) ** punch).mean()),) * 3 + (1,)
            mute = new('ShaderNodeHueSaturation'); mute.inputs['Saturation'].default_value = 0.55; join(lift.outputs[2], mute.inputs['Color'])
            out = times(out, mute.outputs[0], much); join(picture('rough', True), b.inputs['Roughness'])
            dents = new('ShaderNodeBump'); dents.inputs['Strength'].default_value = bump; dents.inputs['Distance'].default_value = 0.05
            tone = new('ShaderNodeRGBToBW'); join(photo, tone.inputs[0]); join(tone.outputs[0], dents.inputs['Height']); normal = dents.outputs[0]
        if siding:      # boards or panels, a groove every so often up the wall
            split = new('ShaderNodeSeparateXYZ'); join(where, split.inputs[0])
            wave = new('ShaderNodeMath'); wave.operation = 'PINGPONG'; wave.inputs[1].default_value = siding / 2; join(split.outputs[2], wave.inputs[0])
            ramp = new('ShaderNodeMapRange'); ramp.inputs[2].default_value = 0.014; ramp.inputs[3].default_value = 0.45; join(wave.outputs[0], ramp.inputs[0])
            out = times(out, ramp.outputs[0])
        if worn:
            place = new('ShaderNodeMapping'); place.inputs['Scale'].default_value = (1.1, 1.1, 0.6); join(where, place.inputs['Vector'])
            for size, low in ((1.0, 0.55), (0.35, 0.68)):
                noise = new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = size; noise.inputs['Detail'].default_value = 5; join(place.outputs[0], noise.inputs['Vector'])
                ramp = new('ShaderNodeMapRange'); ramp.inputs[1].default_value = 0.36; ramp.inputs[2].default_value = 0.6; ramp.inputs[3].default_value = low; join(noise.outputs[0], ramp.inputs[0])
                out = times(out, ramp.outputs[0], worn)
        if worn and scan and not uv:     # what makes a wall look old is less colour in it, unevenly dark: big ragged fields of it, and paint gone chalky
            for size, low, high, soft in ((0.33, 0.74, 1.08, 0.09), (0.9, 0.84, 1.06, 0.05), (3.1, 0.88, 1.04, 0.07)):
                noise = new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = size; noise.inputs['Detail'].default_value = 8; noise.inputs['Roughness'].default_value = 0.68; join(where, noise.inputs['Vector'])
                ramp = new('ShaderNodeMapRange'); ramp.inputs[1].default_value = 0.5 - soft; ramp.inputs[2].default_value = 0.5 + soft; ramp.inputs[3].default_value = low; ramp.inputs[4].default_value = high; join(noise.outputs[0], ramp.inputs[0])
                out = times(out, ramp.outputs[0], min(1, worn * 1.1))
        if worn:        # soot and damp: in every corner and under every eave, up from the ground, down in runs
            corner = new('ShaderNodeAmbientOcclusion'); corner.samples = 6; corner.inputs['Distance'].default_value = 0.9
            soot = new('ShaderNodeMapRange'); soot.inputs[1].default_value = 0.45; soot.inputs[2].default_value = 0.95; soot.inputs[3].default_value = 0.34; join(corner.outputs['AO'], soot.inputs[0])
            out = times(out, soot.outputs[0], worn)
            split = new('ShaderNodeSeparateXYZ'); join(where, split.inputs[0])
            ragged = new('ShaderNodeTexNoise'); ragged.inputs['Scale'].default_value = 1.3; ragged.inputs['Detail'].default_value = 4; join(where, ragged.inputs['Vector'])
            height = new('ShaderNodeMath'); height.operation = 'MULTIPLY_ADD'; height.inputs[1].default_value = -2.2; join(ragged.outputs[0], height.inputs[0]); join(split.outputs[2], height.inputs[2])
            damp = new('ShaderNodeMapRange'); damp.inputs[1].default_value = -1.0; damp.inputs[2].default_value = 0.7; damp.inputs[3].default_value = 0.42; join(height.outputs[0], damp.inputs[0])
            out = times(out, damp.outputs[0], worn)
            place = new('ShaderNodeMapping'); place.inputs['Scale'].default_value = (3.4, 3.4, 0.16); join(where, place.inputs['Vector'])
            runs = new('ShaderNodeTexNoise'); runs.inputs['Scale'].default_value = 1.6; runs.inputs['Detail'].default_value = 3; join(place.outputs[0], runs.inputs['Vector'])
            run = new('ShaderNodeMapRange'); run.inputs[1].default_value = 0.54; run.inputs[2].default_value = 0.68; run.inputs[3].default_value = 1.0; run.inputs[4].default_value = 0.62; join(runs.outputs[0], run.inputs[0])
            out = times(out, run.outputs[0], worn * 0.8)
        join(out, b.inputs['Base Color'])
        if normal: join(normal, b.inputs['Normal'])
        if glow:        # a lit room behind its curtain: folds, brightest near the ceiling lamp
            split = new('ShaderNodeSeparateXYZ'); join(new('ShaderNodeTexCoord').outputs['UV'], split.inputs[0])
            folds = new('ShaderNodeTexNoise'); folds.noise_dimensions = '3D'; folds.inputs['Scale'].default_value = 7
            place = new('ShaderNodeMapping'); place.inputs['Scale'].default_value = (1, 1, 0.04); join(where, place.inputs['Vector']); join(place.outputs[0], folds.inputs['Vector'])
            up = new('ShaderNodeMapRange'); up.inputs[3].default_value = 0.35; up.inputs[4].default_value = 1.25; join(split.outputs[1], up.inputs[0])
            fold = new('ShaderNodeMapRange'); fold.inputs[1].default_value = 0.35; fold.inputs[2].default_value = 0.65; fold.inputs[3].default_value = 0.55; fold.inputs[4].default_value = 1.15; join(folds.outputs[0], fold.inputs[0])
            both = new('ShaderNodeMath'); both.operation = 'MULTIPLY'; join(up.outputs[0], both.inputs[0]); join(fold.outputs[0], both.inputs[1])
            much = new('ShaderNodeMath'); much.operation = 'MULTIPLY'; much.inputs[1].default_value = glow; join(both.outputs[0], much.inputs[0])
            b.inputs['Emission Color'].default_value = (*linear(color), 1); join(much.outputs[0], b.inputs['Emission Strength'])
        materials[name] = m
    for name, color, scan, metres, bump, worn in (
            ('Wall cream', 'ccc0a9', 'worn_mossy_plasterwall', 5.2, 0.5, 0.62), ('Wall white', 'c6c4bd', 'worn_mossy_plasterwall', 5.6, 0.5, 0.62), ('Wall sand', 'b3a58f', 'worn_plaster_wall', 4.4, 0.5, 0.62),
            ('Wall grey', '8c8d90', 'worn_corrugated_iron', 2.0, 1.0, 0.8), ('Wall brown', '74604e', 'weathered_planks', 1.9, 1.0, 0.7), ('Wall blue', '6f8492', 'corrugated_iron_02', 1.7, 1.0, 0.8),
            ('Boards', '5a4636', 'weathered_planks', 1.7, 1.0, 0.7), ('Boards grey', '6e6a64', 'wood_planks_grey', 1.8, 1.0, 0.7), ('Tin', '735443', 'rusty_corrugated_iron', 1.5, 1.0, 0.7), ('Tin grey', '87898a', 'worn_corrugated_iron', 1.6, 1.0, 0.8)):
        material(name, color, scan=scan, metres=metres, bump=bump, worn=worn, much=0.55 if 'plaster' in scan else 0.75)
    material('Metal roof', '4a5058', scan='rusty_metal_02', metres=5.5, worn=0.8, bump=0.2, punch=1.7, much=1.0); material('Metal roof red', '6b3a2e', scan='rusty_painted_metal', metres=2.6, uv=True, bump=0.8)
    material('Tile roof', '4d5057', scan='roof_07', metres=2.5, uv=True, bump=1.0, worn=0.85); material('Tile roof brown', '5e4c3e', scan='roof_07', metres=2.7, uv=True, bump=1.0, worn=0.85)
    material('Tile rib', '4b4e55', scan='worn_mossy_plasterwall', metres=2.2, punch=1.6, much=0.9)
    material('Ridge', '33363c', 0.5, worn=0.5); material('Soffit', '9b958a', 0.8); material('Fascia', '3a3330', 0.6); material('Gutter', '4a4440', 0.4)
    material('Frame', '8d9096', 0.35, 0.7); material('Frame dark', '2b2725', 0.4, 0.5); material('Shutter', '85837d', scan='rusty_metal_shutter', metres=2.0, worn=0.5, much=0.5)
    material('Glass', '0b0d10', 0.04); material('Curtain', '8f887c', 0.9); material('Door', '4a3024', 0.5); material('Plastic', 'b9b7ae', 0.5, worn=0.4); material('Dark', '101112', 0.7)
    material('Block', '8b8985', scan='worn_mossy_plasterwall', metres=3.6, worn=0.9); material('Coping', '807e7a', 0.9, worn=0.8); material('Earth', '2c2a22', 0.95, worn=0.5)
    material('Lit warm', 'ffbd80', 0.9, glow=0.34); material('Lit amber', 'ff9a48', 0.9, glow=0.2); material('Lit pale', 'ffd09a', 0.9, glow=0.3); material('Lit cool', 'dcebff', 0.9, glow=0.32); material('Lamp', 'fff0d8', 0.9, glow=5.0)

    for name, color in (('Cloth white', 'd8d4cc'), ('Cloth navy', '27324c'), ('Cloth red', '94352f'), ('Cloth pink', 'c79a98'), ('Cloth grey', '77797c'), ('Cloth blue', '6f93b4'), ('Cloth mustard', 'b08a3e'), ('Tarp', '2f62a0'), ('Red plastic', 'a22a20'), ('Reed', '8d7647')): material(name, color, 0.95)
    def run_of(name, color, low=0.42, high=0.66):       # a run of dirt, fading as it falls
        m = bpy.data.materials.new(name); m.use_nodes = True; m.node_tree.nodes.clear(); t = m.node_tree      # a run of dirt, fading as it falls
        mix, clear, dirt = t.nodes.new('ShaderNodeMixShader'), t.nodes.new('ShaderNodeBsdfTransparent'), t.nodes.new('ShaderNodeBsdfDiffuse'); dirt.inputs[0].default_value = (*color, 1)
        at = t.nodes.new('ShaderNodeTexCoord'); split = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(at.outputs['UV'], split.inputs[0])
        streak = t.nodes.new('ShaderNodeTexNoise'); streak.inputs['Scale'].default_value = 9; streak.inputs['Detail'].default_value = 3; squash = t.nodes.new('ShaderNodeMapping'); squash.inputs['Scale'].default_value = (1, 1, 0.05)
        t.links.new(t.nodes.new('ShaderNodeNewGeometry').outputs['Position'], squash.inputs['Vector']); t.links.new(squash.outputs[0], streak.inputs['Vector'])
        sharp = t.nodes.new('ShaderNodeMapRange'); sharp.inputs[1].default_value = low; sharp.inputs[2].default_value = high; t.links.new(streak.outputs[0], sharp.inputs[0])
        fade = t.nodes.new('ShaderNodeMath'); fade.operation = 'MULTIPLY'; t.links.new(sharp.outputs[0], fade.inputs[0]); t.links.new(split.outputs[1], fade.inputs[1])
        t.links.new(fade.outputs[0], mix.inputs[0]); t.links.new(clear.outputs[0], mix.inputs[1]); t.links.new(dirt.outputs[0], mix.inputs[2]); t.links.new(mix.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs[0]); materials[name] = m
    run_of('Stain', (0.018, 0.014, 0.011)); run_of('Rust run', (0.13, 0.042, 0.014), 0.38, 0.6); run_of('Moss run', (0.020, 0.030, 0.012), 0.30, 0.6); run_of('Pale run', (0.42, 0.40, 0.36), 0.45, 0.7)

    import os
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import house_clutter
    house_clutter.materials(globals())

    # --- Shapes, a mesh to each material in each layer.
    layer, parts = None, {}             # (layer, material) -> corners, faces, and a UV for each face corner
    turned = Matrix()
    def unseen(): return CLOSE and layer != CLOSE[0]      # not worth making for a close look elsewhere
    def add(name, corners, faces, uvs=None):
        if unseen(): return
        at, sides, flat = parts.setdefault((layer, name), ([], [], [])); first = len(at)
        at.extend((turned @ Vector(c))[:] for c in corners); sides.extend([first + k for k in f] for f in faces)
        flat.extend(uvs or ((0, 0),) * sum(map(len, faces)))
    CUBE = [(x, y, z) for x in (-.5, .5) for y in (-.5, .5) for z in (-.5, .5)]
    SIDES = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    def box(name, at, size, turn=0.0):
        c, s = math.cos(turn), math.sin(turn)
        add(name, [(at[0] + x * size[0] * c - y * size[1] * s, at[1] + x * size[0] * s + y * size[1] * c, at[2] + z * size[2]) for x, y, z in CUBE], SIDES)
    def rod(name, a, b, r, sides=8):
        a, b = Vector(a), Vector(b); d = (b - a).normalized(); u = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))).normalized(); v = d.cross(u)
        ring = [(u * math.cos(k / sides * math.tau) + v * math.sin(k / sides * math.tau)) * r for k in range(sides)]
        add(name, [a + q for q in ring] + [b + q for q in ring], [(k, (k + 1) % sides, sides + (k + 1) % sides, sides + k) for k in range(sides)] + [tuple(range(sides))[::-1], tuple(range(sides, 2 * sides))])
    def sheet(name, corners, uvs=None):
        add(name, corners, [tuple(range(len(corners)))], uvs or ((0, 0), (1, 0), (1, 1), (0, 1)))

    def slope(name, eave0, eave1, top1, top0):
        """One pitch of a roof, its courses level: tiles by scan, sheet metal by its standing seams."""
        a, b, c, d = map(Vector, (eave0, eave1, top1, top0)); along = (b - a).normalized(); up = (d - a) - along * (d - a).dot(along); rise = up.length; up.normalize()
        flat = lambda p: ((p - a).dot(along), (p - a).dot(up))
        points = [a, b, c] + ([d] if (d - c).length > 0.01 else [])
        sheet(name, points, [flat(p) for p in points])
        under = up.cross(along).normalized() * 0.1
        if under.z > 0: under = -under
        sheet('Soffit', [p + under for p in points[::-1]])
        if name.startswith(('Metal', 'Tile')) and layer != 'far':
            left, right = flat(d)[0] / rise, ((b - a).length - flat(c)[0]) / rise
            tiled = name.startswith('Tile'); step, x = (0.3, 0.15) if tiled else (0.42, 0.21)
            # Tiles: each course's lip, and the round of every column.
            course = 0.28
            while tiled and course < rise:
                l, h = course * left, (b - a).length - course * right; q = a + up * course - under * 0.35; rod('Tile rib', q + along * l, q + along * h, 0.022, 4); course += 0.28
            while x < (b - a).length:
                reach = min(rise, x / left if left > 0.01 else rise, ((b - a).length - x) / right if right > 0.01 else rise)
                p = a + along * x; rod('Tile rib' if tiled else name, p - under * 0.12, p + up * reach - under * 0.12, 0.05 if tiled else 0.022, 5 if tiled else 4); x += step

    def roof(name, w, d, z, eave, pitch, gable):
        X, Y = w / 2 + eave, d / 2 + eave; rise = Y * pitch; z -= eave * pitch * 0.4
        ridge = X if gable else max(0.25, X - Y)
        c = [(-X, -Y, z), (X, -Y, z), (X, Y, z), (-X, Y, z)]; r0, r1 = (-ridge, 0, z + rise), (ridge, 0, z + rise)
        slope(name, c[0], c[1], r1, r0); slope(name, c[2], c[3], r0, r1)
        if gable:
            for s in (-1, 1):
                for y in (-1, 1): rod('Fascia', (s * X, y * Y, z - 0.02), (s * X, 0, z + rise - 0.02), 0.07, 4)
        else:
            slope(name, c[1], c[2], r1, r1); slope(name, c[3], c[0], r0, r0)
            for corner, r in ((c[0], r0), (c[3], r0), (c[1], r1), (c[2], r1)): rod('Ridge', corner, r, 0.075, 6)
        rod('Ridge', (r0[0] - 0.05, 0, r0[2] + 0.05), (r1[0] + 0.05, 0, r1[2] + 0.05), 0.12, 8)
        for y in (-1, 1): box('Fascia', (0, y * (Y - 0.02), z - 0.06), (2 * X, 0.03, 0.17)); rod('Gutter', (-X, y * (Y + 0.05), z - 0.06), (X, y * (Y + 0.05), z - 0.06), 0.055, 8)
        return rise

    # Scanned things (Poly Haven, CC0), copied about.
    scans, placed = {}, []
    def prop(name, at, face=0.0, size=1.0, tip=0.0):
        if unseen(): return
        if name not in scans:
            before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{TEXTURES}/props/{name}/{name}.gltf'); new = set(bpy.data.objects) - before
            bpy.context.view_layer.update(); scans[name] = [(o.data, o.matrix_world.copy()) for o in new if o.type == 'MESH' and 'LOD1' not in o.name and 'LOD2' not in o.name]
            for o in new: bpy.data.objects.remove(o)
            if name == 'covered_car':   # its cover, in the usual silver
                # The cover is what's over the car: not its wheels.
                for m in {data.materials[f.material_index] for data, home in scans[name] for f in data.polygons if (home @ f.center).z > 0.9}:
                    b = m.node_tree.nodes['Principled BSDF'].inputs['Base Color']
                    if b.links:
                        pale = m.node_tree.nodes.new('ShaderNodeHueSaturation'); pale.inputs['Saturation'].default_value = 0.3; pale.inputs['Value'].default_value = 5
                        source = b.links[0].from_socket; m.node_tree.links.new(source, pale.inputs['Color']); m.node_tree.links.new(pale.outputs[0], b)
                    print('CAR', m.name, bool(b.links), flush=True)
        for data, home in scans[name]:
            o = bpy.data.objects.new(f'{layer} {name}', data); scene.collection.objects.link(o); placed.append((layer, o))
            o.matrix_world = turned @ Matrix.Translation(at) @ Matrix.Rotation(math.radians(face), 4, 'Z') @ Matrix.Rotation(math.radians(tip), 4, 'X') @ Matrix.Scale(size, 4) @ home

    flying = {}                # (layer, material) -> garments: corners with how far each hangs below its line, columns, rows, its own time
    flues = []
    CLOTHS = ['Cloth white', 'Cloth white', 'Cloth navy', 'Cloth red', 'Cloth pink', 'Cloth grey', 'Cloth blue', 'Cloth mustard']
    def cloth(name, x, y, z, w, h, sleeves=False):
        """Something hung from a line at z, in folds."""
        a, b, lean = dice(0, 6), dice(5, 9), dice(-0.08, 0.08); C, R = 9, 5
        if STAGE == 'houses' and layer in ('near', 'mid'):
            if unseen(): return
            wide, C, R = w * (1.25 if sleeves else 1), 6, 5; grid = []
            for k in range(R + 1):
                for i in range(C + 1):
                    u = i / C - 0.5; reach = w if not sleeves else w * (1.0 if k > 2 else 1.75 if k == 1 else 1.55 if k == 2 else 0.8); fall = h * k / R - (0.05 if sleeves and k == 0 and i == C // 2 else 0) + (0.10 * abs(u) * 2 if sleeves and k in (1, 2) else 0)
                    grid.append((turned @ Vector((x + u * reach + lean * k / R, y + 0.05 * (0.3 + k / R) * math.sin(a + (u + .5) * b * w * 1.4), z - fall)), min(1, h * k / R / 1.4)))
            flying.setdefault((layer, name), []).append((grid, C, R, random.Random(a).random())); return
        point = lambda i, k: (x + (i / C - 0.5) * w * (1 - 0.05 * math.sin(k)) + lean * k / R, y + 0.05 * (0.3 + k / R) * math.sin(a + i / C * b * w * 1.4), z - h * k / R - 0.03 * math.sin(a + i))
        for i in range(C):
            for k in range(R): sheet(name, [point(i, k + 1), point(i + 1, k + 1), point(i + 1, k), point(i, k)])
        if sleeves:
            for s in (-1, 1): sheet(name, [(x + s * w * 0.5, y, z - 0.3), (x + s * w * 0.95, y + 0.02, z - 0.42), (x + s * w * 0.9, y, z - 0.22), (x + s * w * 0.42, y, z)])
    def laundry(x0, x1, y, z):
        rod('Frame', (x0 - 0.15, y, z), (x1 + 0.15, y, z), 0.016, 6); x = x0 + 0.2
        while x < x1 - 0.3:
            kind = random.random()
            if kind < 0.45: cloth(random.choice(CLOTHS), x + 0.25, y, z - 0.03, 0.5, dice(0.55, 0.75), True); x += dice(0.55, 0.8)
            elif kind < 0.8: cloth(random.choice(CLOTHS), x + 0.18, y, z, 0.34, dice(0.6, 0.85)); x += dice(0.4, 0.5)
            else: cloth(random.choice(CLOTHS[:2] + ['Cloth blue']), x + 0.6, y, z, 1.15, dice(1.1, 1.35)); x += 1.3
    def bedding(x, y, z, w):
        name = random.choice(('Cloth white', 'Cloth pink', 'Cloth blue', 'Cloth mustard')); drop = dice(0.65, 0.8)
        box(name, (x, y - 0.07, z - drop / 2), (w, 0.07, drop)); box(name, (x, y, z + 0.03), (w, 0.2, 0.09)); box(name, (x, y + 0.08, z - 0.2), (w, 0.07, 0.4))

    panes = []                         # each window made for the house in hand (house_clutter.py)
    def window(x, y, z, w, h, state, dark=False):
        """A sliding pair on the wall facing -y, middle at x, z."""
        panes.append((turned.copy(), x, y, z, w, h, state))
        f = 'Frame dark' if dark else 'Frame'; t = 0.05
        for a, s in (((x, y - 0.05, z + h / 2), (w + 0.1, 0.13, t)), ((x, y - 0.07, z - h / 2), (w + 0.16, 0.18, t)), ((x - w / 2, y - 0.05, z), (t, 0.13, h)), ((x + w / 2, y - 0.05, z), (t, 0.13, h))): box(f, a, s)
        if state == 'shut':
            box('Shutter', (x, y - 0.04, z), (w, 0.03, h))
            for i in range(int(h / 0.09)): rod('Shutter', (x - w / 2, y - 0.058, z - h / 2 + i * 0.09), (x + w / 2, y - 0.058, z - h / 2 + i * 0.09), 0.012, 4)
        else:
            for s, back in ((-1, 0.0), (1, 0.025)):
                if state == 'dark': sheet('Glass', [(x + s * w / 4 - w / 4, y - 0.02 - back, z - h / 2), (x + s * w / 4 + w / 4, y - 0.02 - back, z - h / 2), (x + s * w / 4 + w / 4, y - 0.02 - back, z + h / 2), (x + s * w / 4 - w / 4, y - 0.02 - back, z + h / 2)])
            if state != 'dark':
                gap = dice(0, 0.28) * w if random.random() < 0.4 else 0; cut = dice(-0.3, 0.3) * w
                spans = [(x - w / 2, x + cut - gap / 2), (x + cut + gap / 2, x + w / 2)] if gap else [(x - w / 2, x + w / 2)]
                for a, b in spans: sheet(state, [(a, y - 0.012, z - h / 2), (b, y - 0.012, z - h / 2), (b, y - 0.012, z + h / 2), (a, y - 0.012, z + h / 2)])
                sheet('Lit amber', [(x - w / 2, y - 0.006, z - h / 2), (x + w / 2, y - 0.006, z - h / 2), (x + w / 2, y - 0.006, z + h / 2), (x - w / 2, y - 0.006, z + h / 2)], ((0, 0), (1, 0), (1, .3), (0, .3)))
            box(f, (x, y - 0.045, z), (0.055, 0.05, h))
        # What a sill collects: the wall below it stained, a reed blind, a half-drawn shutter, things inside.
        low = max(0.42, z - h / 2 - dice(0.7, 1.5))
        if z - h / 2 > 0.6: sheet('Stain', [(x - w / 2 - 0.12, y - 0.013, low), (x + w / 2 + 0.12, y - 0.013, low), (x + w / 2 + 0.05, y - 0.013, z - h / 2), (x - w / 2 - 0.05, y - 0.013, z - h / 2)])
        odd = random.random()
        if odd < 0.13 and w > 1:
            for i in range(int(h * 1.05 / 0.05)): rod('Reed', (x - w * 0.42, y - 0.18 - i * 0.004, z + h / 2 - i * 0.05), (x + w * 0.38, y - 0.18 - i * 0.004, z + h / 2 - i * 0.05), 0.021, 4)
        elif odd < 0.24: box('Shutter', (x - w / 4, y - 0.07, z), (w / 2, 0.03, h))
        elif odd < 0.4 and state == 'dark': sheet('Curtain', [(x - w / 2 + 0.05, y - 0.047, z - h / 2), (x - w * dice(0.05, 0.3), y - 0.047, z - h / 2), (x - w * dice(0.1, 0.3), y - 0.047, z + h / 2), (x - w / 2 + 0.05, y - 0.047, z + h / 2)])
        if state.startswith('Lit'):
            for _ in range(random.randint(1, 4)): bw, bh = dice(0.07, 0.3), dice(0.1, 0.42); box('Dark', (x + dice(-0.4, 0.4) * w, y - 0.016, z - h / 2 + bh / 2), (bw, 0.006, bh))
        if random.random() < 0.7: box('Shutter' if not dark else 'Frame dark', (x, y - 0.12, z + h / 2 + 0.14), (w + 0.12, 0.24, 0.24))

    def cooler(x, y, z):
        box('Plastic', (x, y - 0.2, z + 0.29), (0.8, 0.3, 0.56)); 
        for r in (0.21, 0.13, 0.05): rod('Dark', (x - 0.12, y - 0.352 - (0.21 - r) * 0.02, z + 0.3), (x - 0.12, y - 0.356 - (0.21 - r) * 0.02, z + 0.3), r, 16)
        rod('Plastic', (x + 0.45, y - 0.05, z + 0.3), (x + 0.45, y - 0.05, z + 2.1), 0.035, 6)

    def state(lit):
        r = random.random()
        if r < lit: return random.choice(('Lit warm', 'Lit warm', 'Lit amber', 'Lit pale', 'Lit cool'))
        return 'shut' if r > 0.86 else 'dark'

    def where_near(): return layer == 'near'
    def house(x, y, w, d, turn, wall, cover, floors=2, lit=0.16, gable=False, wing=0, balcony=False, skirt=False):
        global turned
        turned = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.radians(turn), 4, 'Z')
        front, high = -d / 2, 2.8 * floors + 0.35; dark = random.random() < 0.4; taken = []; panes.clear()
        box(wall, (0, 0, high / 2 + 0.2), (w, d, high - 0.4)); box('Coping', (0, 0, 0.2), (w + 0.06, d + 0.06, 0.42))
        # The ground floor often in boards or tin, and somewhere a sheet or two of tin over old damage.
        if random.random() < 0.55: box(random.choice(('Boards', 'Boards grey', 'Tin', 'Tin grey')), (0, 0, 1.5), (w + 0.05, d + 0.05, 2.5))
        for _ in range(random.randint(1, 3)): box(random.choice(('Tin', 'Tin grey', 'Boards grey')), (dice(-0.4, 0.4) * w, front - 0.03, dice(0.9, high - 1.2)), (dice(0.8, 2.2), 0.04, dice(0.8, 1.8)))
        eave = dice(0.55, 0.8); pitch = dice(0.3, 0.42); rise = roof(cover, w, d, high, eave, pitch, gable)
        if gable:
            for s in (-1, 1): sheet(wall, [(s * w / 2, -d / 2, high - 0.02), (s * w / 2, d / 2, high - 0.02), (s * w / 2, 0, high + d / 2 * pitch)], ((0, 0), (1, 0), (.5, 1)))
        for s in (-1, 1): rod('Gutter', (s * (w / 2 - 0.12), front - 0.06, 0.2), (s * (w / 2 - 0.12), front - 0.06, high - 0.25), 0.04, 6)
        if skirt and floors > 1:        # the lower storey's own roof, all round
            for a in range(4):
                keep = turned; turned = turned @ Matrix.Rotation(a * math.pi / 2, 4, 'Z')
                long, deep = (w, d) if a % 2 == 0 else (d, w); out = 1.25
                slope(cover, (-long / 2 - out, -deep / 2 - out, 2.72), (long / 2 + out, -deep / 2 - out, 2.72), (long / 2, -deep / 2, 3.24), (-long / 2, -deep / 2, 3.24))
                box('Fascia', (0, -deep / 2 - out + 0.02, 2.66), (long + 2 * out, 0.03, 0.16)); rod('Gutter', (-long / 2 - out, -deep / 2 - out - 0.05, 2.66), (long / 2 + out, -deep / 2 - out - 0.05, 2.66), 0.055, 8)
                turned = keep
        cells = max(2, int(w // 2.7))
        for level in range(floors):
            for i in range(cells):
                at = -w / 2 + (i + 0.5) * w / cells + dice(-0.2, 0.2)
                if level == 0 and i == 0 and wing <= 0:      # the front door, under its little roof
                    box('Door', (at, front - 0.03, 1.25), (0.95, 0.08, 2.1)); box('Frame dark', (at, front - 0.02, 1.3), (1.15, 0.05, 2.3)); taken.append((0, at - 1.05, at + 1.05, 0, 2.8)); box(cover, (at, front - 0.6, 2.62), (2.0, 1.2, 0.1))
                    box('Lamp', (at + 0.75, front - 0.08, 2.0), (0.12, 0.1, 0.2)) if random.random() < 0.5 else None
                    continue
                tall = random.random() < (0.6 if level == 0 or balcony else 0.15); small = not tall and random.random() < 0.3
                ww, hh = (1.7, 1.95) if tall else (0.75, 0.75) if small else (1.65, 1.1)
                window(at, front, 0.45 + 2.8 * level + (1.0 if tall else 1.75 if small else 1.5), ww, hh, state(lit), dark)
            # and the sides, seen at a slant
            for s in (-1, 1):
                keep = turned; turned = turned @ Matrix.Rotation(s * math.pi / 2, 4, 'Z')
                for at in (-d / 4, d / 4):
                    if random.random() < 0.6: window(at, -w / 2, 0.45 + 2.8 * level + 1.5, random.choice((0.75, 1.6)), 1.0, state(lit * 0.7), dark)
                turned = keep
        if balcony and floors > 1:
            bw = w * dice(0.45, 0.7); bx = (w - bw) / 2 * random.choice((-1, 1))
            box(wall, (bx, front - 0.65, 2.98), (bw, 1.3, 0.16)); box(random.choice((wall, 'Plastic')), (bx, front - 1.27, 3.5), (bw, 0.06, 0.9)); rod('Frame', (bx - bw / 2, front - 1.27, 4.05), (bx + bw / 2, front - 1.27, 4.05), 0.03, 6)
            taken.append((0, bx - bw / 2 - 0.1, bx + bw / 2 + 0.1, 2.8, high))
            for s in (-1, 1): box('Frame', (bx + s * bw / 2, front - 0.65, 3.5), (0.05, 1.3, 0.95)); rod('Frame', (bx + s * (bw / 2 - .1), front - 1.2, 0.2), (bx + s * (bw / 2 - .1), front - 1.2, 2.9), 0.045, 6)
            cooler(bx + dice(-1, 1), front, 3.06); laundry(bx - bw / 2 + 0.3, bx + bw / 2 - 0.3, front - 1.0, 4.95); bedding(bx + dice(-0.25, 0.25) * bw, front - 1.27, 4.05, dice(0.9, 1.4))
        for _ in range(random.randint(1, 2)): cooler(dice(-w / 2 + 1, w / 2 - 1), front, 0.42)
        if where_near():                # the yard's own mess, against the wall and beside it
            for i in range(2): dice(0, 360)
            house_clutter.cylinders(globals(), w / 2 - 1.0, front)
            box('Plastic', (w / 2 - 1.9, front - 0.14, 1.75), (0.48, 0.24, 0.72)); prop(random.choice(('power_box_01', 'utility_box_01')), (-w / 2 + 0.55, front - 0.05, 1.9), 0)
            rod('Plastic', (-w / 2 + 0.55, front - 0.05, 2.3), (-w / 2 + 0.55, front - 0.05, high - 0.4), 0.03, 6); rod('Plastic', (w / 2 - 1.9, front - 0.05, 2.1), (w / 2 - 1.9, front - 0.05, high - 0.5), 0.045, 6)
            hung = random.random() < 0.85
            if hung: laundry(-w / 2 + 1.2, w / 2 - 3, front - 2.6, 2.05)
            for s in (-w / 2 + 1.0, w / 2 - 2.8) if hung else (): rod('Frame', (s, front - 2.6, 0), (s, front - 2.6, 2.1), 0.025, 6)
            prop('ladder_sectioned_01', (w * dice(-0.2, 0.3), front - 0.55, 0), 0, 1.0, -9)
            for i in range(5): prop(random.choice(('plastic_crate_01', 'plastic_crate_02', 'plastic_crate_03')), (-w / 2 - 0.7, front + 0.6 + dice(-.05, .05), i * 0.29), dice(-12, 12), 1.0)
        if random.random() < 0.6:      # the aerial
            a = Vector((dice(-1.5, 1.5), 0.3, high + rise - 0.2)); rod('Frame', a, a + Vector((0, 0, 1.9)), 0.02, 5)
            rod('Frame', a + Vector((-0.8, 0, 1.75)), a + Vector((0.7, 0.2, 1.75)), 0.014, 4)
            for i in range(8): p = a + Vector((-0.75 + i * 0.2, i * 0.027, 1.75)); rod('Frame', p + Vector((0, -0.28, 0)), p + Vector((0, 0.28, 0)), 0.008, 3)
        if wing:                        # a lower part to one side, with its own roof
            keep = turned; side = 1 if wing > 0 else -1; ww = abs(wing); wd = d * 0.75
            turned = turned @ Matrix.Translation((side * (w / 2 + ww / 2 - 0.05), -d * 0.06, 0))
            box(wall, (0, 0, 1.6), (ww, wd, 2.9)); roof(cover, ww, wd, 3.05, 0.6, 0.3, False)
            window(0, -wd / 2, 1.45, min(2.4, ww * 0.6), 1.95, state(max(lit, 0.4)), dark); seen = panes[-1:]
            if layer != 'far': house_clutter.dress(globals(), ww, wd, 3.05, 0, 0.6, 0.3, 1, 0, False, False, False, seen, [(3 if side > 0 else 1, -d, d, 0, 4)], False)
            turned = keep; taken.append((1 if side > 0 else 3, -d, d, 0, 4.4))
        if skirt: taken.extend((a, -20, 20, 2.55, 3.35) for a in range(4))
        if layer != 'far' or random.Random(x).random() < 0.45: house_clutter.dress(globals(), w, d, high, rise, eave, pitch, floors, wing, balcony, skirt, gable, panes, taken)
        turned = Matrix()

    covers = ['Metal roof', 'Metal roof', 'Tile roof', 'Tile roof', 'Tile roof brown', 'Metal roof red']
    walls = ['Wall cream', 'Wall white', 'Wall sand', 'Wall grey', 'Wall brown', 'Wall blue']

    CLOSE_OFF = STAGE != 'houses'
    def slump(p):
        """How far a house has moved here since it was built: walls out of true, eaves and ridges sagging between what holds them."""
        s = math.sin; x, y, z = p; up = min(1, z / 5)
        return Vector((0.07 * up * s(x * 0.31 + y * 0.23 + 1) + 0.022 * s(z * 1.9 + x * 0.7), 0.07 * up * s(x * 0.43 - y * 0.2), 0.075 * up * s(x * 0.55 + y * 0.37) + 0.040 * up * s(x * 1.7 + y * 1.3 + 2) + 0.016 * up * s(x * 4.1 - y * 3.1)))
    def settle(me):
        import bmesh
        bm = bmesh.new(); bm.from_mesh(me)
        for _ in range(4):
            long = [e for e in bm.edges if e.calc_length() > 1.1]
            if not long: break
            bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
        for v in bm.verts: v.co += slump(v.co)
        bm.to_mesh(me); bm.free()

    def assemble():
        layers = {}
        for (where, name), (at, sides, flat) in parts.items():
            me = bpy.data.meshes.new(name); me.from_pydata(at, [], sides); me.materials.append(materials[name])
            me.uv_layers.new().data.foreach_set('uv', np.array(flat, np.float32).ravel())
            if where in ('near', 'mid', 'wall') and not CLOSE_OFF and name != 'Line': settle(me)
            o = bpy.data.objects.new(f'{where} {name}', me); scene.collection.objects.link(o); layers.setdefault(where, []).append(o)
        for where, o in placed: layers.setdefault(where, []).append(o)
        return layers

    if STAGE == 'shop':
        import os
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import render_shop
        layer = 'shop'; render_shop.furnish(globals(), args[6]); assemble()
        nt.nodes['Background'].inputs['Strength'].default_value = 0.3
        # Through the windows and a little round them, for the camera's sway.
        off = -5.05 - EYE.y; x0, x1, y0, y1 = (-9.3 - EYE.x) / off, (9.3 - EYE.x) / off, (0.1 - EYE.z) / off, (3.6 - EYE.z) / off
        height = round((y1 - y0) / (x1 - x0) * WIDTH / 4) * 4; y1 = y0 + height * (x1 - x0) / WIDTH
        camera.location = EYE; look(x0, x1, y0, y1); draw('shop', WIDTH, height, y=-0.6, window=[x0, x1, y0, y1])
        raise SystemExit

    # The lot's back wall: blocks with a coping, posts, a run of mesh fence on the left.
    layer = 'wall'
    for i in range(24):
        x = -12 - i * 4.0; tall = 1.12 + (0.2 if i % 9 > 5 else 0)
        box('Block', (x - 2, 15, tall / 2), (3.96, 0.14, tall)); box('Coping', (x - 2, 15, tall + 0.03), (3.99, 0.2, 0.07)); box('Block', (x, 15.02, tall / 2), (0.3, 0.22, tall + 0.02))
        if 6 < i:
            for k in range(3): rod('Frame', (x - k * 1.33, 15, tall), (x - k * 1.33, 15, tall + 0.85), 0.02, 5)
            for k in range(4): rod('Frame', (x, 15, tall + 0.12 + k * 0.24), (x - 4, 15, tall + 0.12 + k * 0.24), 0.008, 3)
            for k in range(50): rod('Frame', (x - k * 0.08, 15, tall + 0.1), (x - k * 0.08, 15, tall + 0.85), 0.004, 3)

    for x0, x1, name, top in ((-38, -30, 'Tin', 1.9), (-30, -26.4, 'Tin grey', 1.75), (-60.5, -52, 'Boards grey', 1.8), (-87, -79, 'Tin grey', 1.9), (-120, -108, 'Boards', 1.8)):
        x = x0                          # old sheeting behind it, no two sheets quite level
        while x < x1: box(name, (x + 0.45, 15.5 + dice(-.03, .03), top / 2 + dice(-.06, .06)), (0.92, 0.03, top), dice(-.02, .02)); x += 0.9
    layer = 'lot'                       # what's been left along it
    turned = Matrix(); prop('covered_car', (-27.5, 11.9, 0), 78)
    for x, y, n in ((-15.2, 13.6, 5), (-15.85, 13.7, 4), (-16.5, 13.5, 2), (-47.2, 13.8, 3), (-71, 13.7, 4)):
        for i in range(n): prop(random.choice(('plastic_crate_01', 'plastic_crate_02', 'plastic_crate_03')), (x, y, i * 0.29), dice(-10, 10), 1.15)
    for name, x, y, size in (('metal_trash_can', -18.2, 13.7, 1.0), ('trashbag', -19.0, 13.5, 1.0), ('trashbag', -19.6, 13.8, 0.9), ('barrel_03', -40.3, 13.7, 1.0), ('barrel_03', -41.1, 13.8, 1.0), ('old_tyre', -42.2, 13.8, 1.0), ('cardboard_box_01', -20.4, 13.7, 1.3),
                             ('plastic_monobloc_chair_01', -35.2, 13.6, 1.0), ('planter_box_01', -37.4, 13.8, 1.1), ('metal_trash_can', -55, 13.7, 1.0), ('trashbag', -56, 13.7, 1.0), ('old_tyre', -66, 13.8, 1.0), ('barrel_03', -88, 13.7, 1.0)): prop(name, (x, y, 0), dice(0, 360), size)
    prop('ladder_sectioned_01', (-44.6, 14.2, 0), 0, 1.0, -14)
    for i in range(110): prop(random.choice(('weed_plant_02', 'nettle_plant')), (-13 - i * 0.95 + dice(-.5, .5), 14.75 + dice(-.25, .1), 0), dice(0, 360), dice(1.6, 3.6))

    if STAGE == 'forecourt':
        import os
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import render_forecourt
        wanted = [a.split(':')[-1] for a in args[9:]]; render_forecourt.furnish(globals(), *args[6:9], wanted)
        how = render_forecourt.model if any(a.startswith('solid:') for a in args[9:]) else render_forecourt.modelled if any(a.startswith('model:') for a in args[9:]) else render_forecourt.shoot; how(globals(), wanted)
        raise SystemExit

    def garage(x, y, turn, w=6.2, d=5.4):
        global turned
        turned = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.radians(turn), 4, 'Z')
        box('Shutter', (0, 0, 1.3), (w, d, 2.6)); box('Metal roof', (0, 0, 2.68), (w + 0.3, d + 0.4, 0.16))
        for k in (-1, 1):
            for i in range(26): rod('Shutter', (k * w / 4 - w / 4 + 0.15, -d / 2 - 0.02, 0.1 + i * 0.09), (k * w / 4 + w / 4 - 0.15, -d / 2 - 0.02, 0.1 + i * 0.09), 0.02, 4)
            box('Frame dark', (k * w / 2, -d / 2 - 0.02, 1.3), (0.14, 0.1, 2.6))
        box('Frame dark', (0, -d / 2 - 0.02, 1.3), (0.16, 0.1, 2.6)); house_clutter.dress(globals(), w, d, 2.7, 0, 0.1, 0, 1, 0, False, False, False, [], [(0, -w, w, 0, 4)], False, True); turned = Matrix()

    def flats(x, y, turn, bays, floors):
        """A small block of flats from its landing side: doors, a lamp by some, railings."""
        global turned
        turned = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.radians(turn), 4, 'Z')
        w, d = bays * 5.6, 8.0; box('Wall grey', (0, 0, floors * 1.42 + 0.3), (w, d, floors * 2.84 + 0.6))
        for f in range(floors):
            z = f * 2.84 + 0.25
            box('Coping', (0, -d / 2 - 0.75, z - 0.08), (w, 1.5, 0.18)); box('Wall white', (0, -d / 2 - 1.46, z + 0.55), (w, 0.08, 1.1))
            for b in range(bays):
                at = -w / 2 + b * 5.6
                box('Door', (at + 1.2, -d / 2 - 0.02, z + 1.05), (0.85, 0.06, 2.0)); window(at + 3.3, -d / 2, z + 1.5, 1.2, 0.95, 'Lit amber' if random.random() < 0.2 else 'dark')
                if random.random() < 0.5: box('Lamp', (at + 2.0, -d / 2 - 0.1, z + 2.1), (0.22, 0.08, 0.1))
        box('Coping', (0, 0, floors * 2.84 + 0.7), (w + 0.4, d + 2.6, 0.22)); rod('Frame', (w / 3, 0, floors * 2.84), (w / 3, 0, floors * 2.84 + 3.2), 0.03, 5)
        turned = Matrix()

    # No two alike, none square to the view, and never in a row: after what stands round the real shop.
    layer = 'near'
    house(-73, 43, 10.5, 8, -34, 'Wall cream', 'Metal roof', wing=5.2, balcony=True)
    garage(-56.5, 37, -10)
    house(-46, 45, 11.5, 8.2, 22, 'Wall sand', 'Tile roof', floors=1, gable=True, lit=0.3)
    house(-106, 46, 9.5, 8, 28, 'Wall sand', 'Tile roof', skirt=True); garage(-91, 38, 6, 3.4, 5); house(-126, 42, 11, 8, -24, 'Wall grey', 'Metal roof', floors=1, wing=4)
    for a, b, sag in (((-60, 30.2, 6.9), (-68, 40, 5.3), 0.5), ((-60, 30.2, 6.7), (-44, 41.5, 3.9), 0.7), ((-25, 22.2, 6.9), (-41, 42, 4.0), 0.9), ((-60, 30.2, 7.0), (-103, 42, 5.4), 1.2)):
        a, b = Vector(a), Vector(b); last = a        # the houses' own wires, off the poles
        for i in range(1, 21): q = a.lerp(b, i / 20) - Vector((0, 0, sag * 4 * i / 20 * (1 - i / 20))); rod('Line', last, q, 0.016, 4); last = q
    box('Tarp', (-54, 34.6, 2.79), (2.6, 2.4, 0.05), 0.2); box('Tarp', (-54.1, 33.3, 2.55), (2.6, 0.04, 0.5), 0.2)
    layer = 'mid'
    house(-59, 69, 8.5, 7.6, 38, 'Wall grey', 'Tile roof', gable=True)
    house(-36.5, 73, 9.2, 7.4, -31, 'Wall sand', 'Tile roof', skirt=True)
    house(-25.5, 64, 9.6, 7, 17, 'Wall white', 'Metal roof', floors=1, wing=-3.4)
    house(-81, 76, 10, 7.8, -27, 'Wall blue', 'Metal roof', gable=True); house(-98, 72, 9, 7.6, 41, 'Wall white', 'Tile roof brown', floors=1)
    house(-122, 72, 9, 7.6, 33, 'Wall brown', 'Tile roof', skirt=True); house(-139, 66, 10, 8, -20, 'Wall cream', 'Metal roof'); house(-152, 74, 9, 8, 24, 'Wall blue', 'Tile roof', gable=True)
    layer = 'far'
    for y, gap in ((98, 9), (112, 7), (128, 6), (148, 4), (172, 3), (200, 2)):
        x = -22 - (y - 96) * 0.12 - dice(0, 6)
        while x > -20 - (y + 50) * 1.4:
            w = dice(8, 13)
            if y > 140 and x < -95 and random.random() < 0.06: flats(x - 12, y, dice(-30, 30), 4, 3); x -= 30; continue
            house(x - w / 2, y + dice(-5, 5), w, dice(6.8, 8.5), random.choice((-1, 1)) * dice(12, 48), random.choice(walls), random.choice(covers), 1 if random.random() < 0.45 else 2, 0.14, random.random() < 0.5, skirt=random.random() < 0.4); x -= w + dice(1, gap)

    layers = assemble()
    earth = plane(700, linear('2c2a22'))
    # By the wall, the ground shows as the shade things leave on it.
    shade = plane(1, linear('2c2a22')); shade.scale = (130, 5.1, 1); shade.location = (-72, 12.3, 0.004); shade.visible_camera = shade.is_shadow_catcher = True
    # The last of the sun's glow, low from the right: soft, but from one side, so things have a shape.
    glow = bpy.data.lights.new('Afterglow', 'SUN'); glow.energy = 0.42; glow.angle = math.radians(16); glow.color = (1.0, 0.60, 0.42)
    o = bpy.data.objects.new('Afterglow', glow); o.rotation_euler = Vector((0.80, -0.52, 0.27)).to_track_quat('Z', 'Y').to_euler(); scene.collection.objects.link(o)
    for at in ((-60, 29, 6.2), (-33, 58, 5.6), (-84, 56, 6.0)):     # street lamps
        lamp = bpy.data.lights.new('Street', 'POINT'); lamp.energy = 60; lamp.color = (1.0, 0.90, 0.78); lamp.shadow_soft_size = 0.12
        o = bpy.data.objects.new('Street', lamp); o.location = at; o.visible_camera = False; scene.collection.objects.link(o)

    print('BUILT', len(bpy.data.objects), time.time() - START, flush=True)
    # The washing: out of the pictures but for its shade; its light baked, a colour a corner.
    hung = []
    for (where, name), garments in flying.items():
        at, sides, drop, when = [], [], [], []
        for grid, C, R, own in garments:
            first = len(at); at.extend(p + slump(p) for p, _ in grid); drop.extend(q for _, q in grid); when.extend([own] * len(grid))
            sides.extend((first + k * (C + 1) + i, first + k * (C + 1) + i + 1, first + (k + 1) * (C + 1) + i + 1, first + (k + 1) * (C + 1) + i) for k in range(R) for i in range(C))
        me = bpy.data.meshes.new(f'Washing {where} {name}'); me.from_pydata(at, [], [f if (at[f[1]] - at[f[0]]).cross(at[f[3]] - at[f[0]]).dot(EYE - at[f[0]]) > 0 else f[::-1] for f in sides]); me.materials.append(materials[name]); me.shade_smooth()
        o = bpy.data.objects.new(me.name, me); scene.collection.objects.link(o); o.visible_camera = False; hung.append((o, where, name, drop, when))
    camera.location = EYE; left, right = -1.40, 0.02
    for name, y, low, high in (('lot', 9.6, -0.35, 2.7), ('wall', 15, -0.4, 2.6), ('near', 40, -0.4, 10.8), ('mid', 70, -0.6, 13.0), ('far', 130, -1.2, 14.0)):
        off = y - EYE.y; y0, y1 = (low - EYE.z) / off, (high - EYE.z) / off
        if CLOSE:
            if name != CLOSE[0]: continue
            left, right = float(CLOSE[1]), float(CLOSE[2])
        shade.hide_render = name != 'lot'
        for where, objects in layers.items():
            for o in objects: o.visible_camera = where == name
        height = round((y1 - y0) / (right - left) * WIDTH / 4) * 4; y1 = y0 + height * (right - left) / WIDTH
        look(left, right, y0, y1)
        draw(name, WIDTH, height, y=y, window=[left, right, y0, y1])
    if hung:
        thin = [o for o in scene.objects if o.name.split(' ', 1)[-1] in ('Rail', 'Steel', 'Frame', 'Frame dark', 'Clear sheet', 'Dark') or o.name.startswith('Washing')]
        for o in thin: o.hide_set(True)
        bpy.context.view_layer.update(); graph = bpy.context.evaluated_depsgraph_get(); out = []
        for o, *_ in hung:
            o['seen'] = [0 if scene.ray_cast(graph, v.co + (EYE - v.co).normalized() * 0.12, (EYE - v.co).normalized(), distance=(EYE - v.co).length * 0.5)[0] else 1 for v in o.data.vertices]
        for o in thin: o.hide_set(False)
        bpy.ops.object.select_all(action='DESELECT')
        for o, *_ in hung: o.select_set(True); o.data.color_attributes.active_color = o.data.color_attributes.new('Light', 'FLOAT_COLOR', 'POINT')
        bpy.context.view_layer.objects.active = hung[0][0]; scene.cycles.use_denoising = False; scene.cycles.samples = 48
        scene.render.bake.use_pass_direct = scene.render.bake.use_pass_indirect = True; scene.render.bake.use_pass_color = False; bpy.ops.object.bake(type='DIFFUSE', target='VERTEX_COLORS')
        for o, where, name, drop, when in hung:
            own = next(n for n in materials[name].node_tree.nodes if n.type == 'RGB').outputs[0].default_value[:3]
            out.append({'layer': where, 'faces': [list(p.vertices) for p in o.data.polygons], 'at': [[round(c, 3) for c in v.co] for v in o.data.vertices], 'drop': [round(v, 3) for v in drop], 'when': [round(v, 3) for v in when], 'seen': list(o['seen']),
                        'color': [[round(c * l, 4) for c, l in zip(own, q.color[:3])] for q in o.data.color_attributes['Light'].data]})
        json.dump({'cloth': out, 'flues': [[where, *p] for where, p in flues]}, open(f'{OUT}/washing.json', 'w')); print('HUNG', sum(len(o['at']) for o in out), 'flues', len(flues), flush=True)
