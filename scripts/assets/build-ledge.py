"""The ledge he sits on (docs/yosemite-handoff.md): whole scanned rocks, set together like Taft Point,
path-traced in the evening's light, and that light baked onto a mesh light enough for the page.

    venv/bin/python scripts/assets/build-ledge.py WORK fetch           # the scans, about 340 MB
    venv/bin/python scripts/assets/build-ledge.py WORK still OUT.png [0|1|2] [share of full size]
    venv/bin/python scripts/assets/build-ledge.py WORK bake [size]     # shelf.*, shelf-lit/-facing.png, grass.bin
    venv/bin/python scripts/assets/build-ledge.py WORK grass           # grass.bin alone

Put scripts/assets/gently.py in front of `bake`. WORK also needs plain.glb (plain-kitsune.mjs): he
casts his shadow, and skylight.exr (build-yosemite.py WORK skylight): the evening that lights it. Then: build-yosemite.py WORK figure, and optimize-yosemite.mjs WORK 64000 shelf,figure.
The scans are Poly Haven's (CC0), kept whole: rock pieced together from parts of them looked false."""
import json
import math
import os
import random
import sys

WORK, STAGE = os.path.abspath(sys.argv[1]), sys.argv[2]
at = lambda name: os.path.join(WORK, name)
BOULDER, CLIFF = 'namaqualand_boulder_03', 'namaqualand_cliff_02'

# Where he is, in the page's scene (kitsuneRig.js: y up, metres), and the way he faces, level.
SEAT = (-.5595, -1.2617, -12.2131)
FIGURE = ((-.181638, 0, -.934447, -.714625), (0, .951936, 0, -.496936), (.934447, 0, -.181638, -12.616507), (0, 0, 0, 1))
HEADING = (-.27249, -.96216)
# Towards the sun: to his right, behind him, up. (Round to the side of the mountains' own, so it rakes.)
SUN = (.72, -.66, .26)
# The rocks, in metres about his seat: to his right, ahead of him, up. `top`: a spot (right, ahead) and
# how high the rock's top is there. `share`: how finely it's drawn on the page. `keep`: its triangles there.
ROCKS = [
    dict(name=BOULDER, at=(.5, 0, -3), turn=62, size=(2.9, 2.9, 1.6), top=(0, -.1, 0), value=.98, share=1., keep=17000),  # the slab he's on
    dict(name=BOULDER, at=(3., -4., -5), turn=170, size=(2.2, 2.2, 1.7), top=(2.9, -3.8, -1.35), value=.98, share=.8, keep=9000),  # the step in front
    dict(name=BOULDER, at=(7.6, .6, -3), turn=-80, size=(3.2, 3., 2.4), top=(7., 0, .7), value=.98, share=.65, keep=8000),  # standing to his right
    dict(name=CLIFF, at=(9.6, -.6, -8.55), turn=-24, size=(1.2, 1.2, 1.2), value=1.25, share=.62, keep=20000),  # the wall
    dict(name=CLIFF, at=(13.2, -.9, -14.2), turn=-22, size=(-1.35, 1.35, 1.35), value=1.25, share=.36, keep=8000),
]
# The page's camera along its scroll (yosemiteFlight.js): off, round, over, and where he is on screen.
STOPS = ((26.65, -12, 5.46, .50, -.54), (34, -16, 5.2, .54, -.50), (42.4, -20.6, 5., .58, -.43), (52, -25, 4.8, .62, -.38), (63, -28, 4.6, .66, -.34), (70, -32, 4.3, .67, -.38), (78, -35, 4., .69, -.43))
# An upright phone's or tablet's, by how far off and how high it stands (the taller the screen, the higher).
UPRIGHT = tuple((off, round_, over + up * k, 0, -.6) for off, round_, over, up in ((23, -8, 8.4, 6.), (38, -10, 9., 7.), (65, -12, 10., 8.), (72, -14, 10.4, 8.)) for k in (0, .5, 1))


def fetch():
    import hashlib
    import urllib.request
    agent = {'User-Agent': 'asset-fetch/1.0'}
    for name in (BOULDER, CLIFF):
        found = json.load(urllib.request.urlopen(urllib.request.Request('https://api.polyhaven.com/files/' + name, headers=agent), timeout=60))['blend']['8k']['blend']
        root = os.path.realpath(at('scans8k/' + name))
        for path, file in [(name + '.blend', found), *found.get('include', {}).items()]:
            into = os.path.realpath(os.path.join(root, path))
            assert into.startswith(root + os.sep), path
            if os.path.exists(into) and os.path.getsize(into) == file['size']:
                continue
            os.makedirs(os.path.dirname(into), exist_ok=True)
            with urllib.request.urlopen(urllib.request.Request(file['url'], headers=agent), timeout=600) as source:
                data = source.read()
            assert hashlib.md5(data).hexdigest() == file['md5'], path
            with open(into, 'wb') as out:
                out.write(data)
            print(os.path.basename(into), flush=True)
    halve()


def halve():
    """Half-size copies of the scans' slopes and roughness: whole, they take more memory than a laptop has."""
    import numpy as np
    import OpenEXR
    for name in (BOULDER, CLIFF):
        for kind in ('nor_gl', 'rough'):
            whole = at(f'scans8k/{name}/textures/{name}_{kind}_8k.exr')
            half = whole.replace('_8k', '_half')
            if os.path.exists(half):
                continue
            with OpenEXR.File(whole, separate_channels=False) as file:
                channels = {}
                for key, channel in file.channels().items():
                    v = channel.pixels
                    v = (v[::2, ::2].astype('f4') + v[1::2, ::2] + v[::2, 1::2] + v[1::2, 1::2]) / 4
                    channels[key] = np.ascontiguousarray(v.astype('f2'))
            OpenEXR.File({'compression': OpenEXR.ZIP_COMPRESSION, 'type': OpenEXR.scanlineimage}, channels).write(half)
            print(os.path.basename(half), flush=True)


def build():
    """The scene: the rocks, rubble and dry grass where they'd gather, him, the sun and the sky."""
    import bpy
    from mathutils import Matrix, Vector
    from mathutils.noise import fractal
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    settings = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('METAL', 'OPTIX', 'CUDA'):
        try:
            settings.compute_device_type = kind
            settings.get_devices()
            scene.cycles.device = 'GPU'
            break
        except TypeError:
            continue
    for device in settings.devices:
        device.use = device.type != 'CPU'
    scene.view_settings.view_transform, scene.view_settings.look = 'AgX', 'AgX - Medium High Contrast'
    right, ahead = Vector((-HEADING[1], -HEADING[0], 0)), Vector((HEADING[0], -HEADING[1], 0))
    origin = Vector((SEAT[0], -SEAT[2], SEAT[1] + .015))
    about = Matrix(((right.x, ahead.x, 0, origin.x), (right.y, ahead.y, 0, origin.y), (0, 0, 1, origin.z), (0, 0, 0, 1)))

    scans = {}
    def scanned(name, detail=0):
        if (name, detail) not in scans:
            with bpy.data.libraries.load(at(f'scans8k/{name}/{name}.blend')) as (inside, into):
                into.objects = [next(o for o in inside.objects if o.endswith(f'LOD{detail}'))]
            scans[name, detail] = into.objects[0]
            for picture in bpy.data.images:
                light = bpy.path.abspath(picture.filepath, library=picture.library).replace('_8k.exr', '_half.exr')
                if light.endswith('_half.exr') and picture.filepath != light and os.path.exists(light):
                    picture.filepath = light
        return scans[name, detail]
    def weathered(material, value):
        """Greyer than the scan, towards the Sierra's granite."""
        material = material.copy()
        tree = material.node_tree
        body = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
        photo = body.inputs['Base Color'].links[0].from_socket
        tone, tint = tree.nodes.new('ShaderNodeHueSaturation'), tree.nodes.new('ShaderNodeMix')
        tone.inputs['Saturation'].default_value, tone.inputs['Value'].default_value = .72, value
        tint.data_type, tint.blend_type, tint.inputs[0].default_value, tint.inputs[7].default_value = 'RGBA', 'MULTIPLY', 1, (1., .95, .88, 1)
        tree.links.new(photo, tone.inputs['Color'])
        tree.links.new(tone.outputs[0], tint.inputs[6])
        tree.links.new(tint.outputs[2], body.inputs['Base Color'])
        return material
    rocks = []
    for rock in ROCKS:
        item = scanned(rock['name']).copy()
        item.data = item.data.copy()
        scene.collection.objects.link(item)
        item.data.materials[0] = weathered(item.data.materials[0], rock['value'])
        item.matrix_world = about @ Matrix.Translation(rock['at']) @ Matrix.Rotation(math.radians(rock['turn']), 4, 'Z') @ Matrix.Diagonal((*rock['size'], 1))
        if 'top' in rock:
            bpy.context.view_layer.update()
            a, b, height = rock['top']
            inside = item.matrix_world.inverted()
            _, hit, _, _ = item.ray_cast(inside @ (about @ Vector((a, b, 30))), (inside.to_3x3() @ Vector((0, 0, -1))).normalized())
            item.matrix_world = Matrix.Translation((0, 0, origin.z + height - (item.matrix_world @ hit).z)) @ item.matrix_world
        rocks.append(item)
    bpy.context.view_layer.update()

    # Rubble: on the flats, thickest against whatever stands over them.
    rng, graph = random.Random(4), bpy.context.evaluated_depsgraph_get()
    spots = []
    for _ in range(9000):
        a, b = rng.uniform(-3, 9), rng.uniform(-7.5, 2.5)
        if math.hypot(a / 1.1, (b - .1) / .9) < 1:
            continue
        found, place, normal, *_ = scene.ray_cast(graph, about @ Vector((a, b, 6)), Vector((0, 0, -1)))
        if found and normal.z > .72 and (about.inverted() @ place).z > -6:
            over = sum(scene.ray_cast(graph, place + Vector((0, 0, .05)), Vector((math.cos(t * math.pi / 6), math.sin(t * math.pi / 6), .45)).normalized(), distance=.9)[0] for t in range(12)) / 12
            # Level about it, not a lip on a sheer face, where nothing would lodge or root.
            level = all((lambda hit: hit[0] and abs(hit[1].z - place.z) < .16)(scene.ray_cast(graph, place + Vector((x, y, .5)), Vector((0, 0, -1)))) for x, y in ((.16, 0), (-.16, 0), (0, .16), (0, -.16)))
            if level:
                spots.append((place, over))
    pebble = scanned(BOULDER, 3).data.copy()
    pebble.materials[0] = rocks[0].data.materials[0]
    stones, sizes = [], []
    for place, over in spots:
        if rng.random() < .02 + over * 1.1:
            size = min(.012 * (1 / max(rng.random(), .03)) ** .75, .22) * (.6 + over)
            stone = bpy.data.objects.new('Stone', pebble)
            scene.collection.objects.link(stone)
            stone.matrix_world = (Matrix.Translation(place - Vector((0, 0, size * .35))) @ Matrix.Rotation(rng.uniform(0, 6.28), 4, 'Z') @ Matrix.Rotation(rng.uniform(-.7, .7), 4, 'X')
                                  @ Matrix.Rotation(rng.choice((0, 1.57, 3.14)) + rng.uniform(-.4, .4), 4, 'Y') @ Matrix.Diagonal((size, size * rng.uniform(.6, 1), size * rng.uniform(.6, 1), 1)))
            stones.append(stone)
            sizes.append((size, stone.matrix_world.copy()))
    # As one: a bake tries every pixel against every object.
    for other in scene.objects:
        other.select_set(other in stones)
    bpy.context.view_layer.objects.active = stones[0]
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.join()
    rubble = stones[0]
    straw = bpy.data.materials.new('Straw')
    straw.use_nodes = True
    straw.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.30, .22, .09, 1)
    # Each blade on its own, not in tufts: thick where the rock holds soil, in hollows and against what
    # stands over it, but only in patches, by noise at several sizes. So there are mats, a few stems
    # straggling out of them, and long stretches with none.
    corners, faces, blades = [], [], []
    noise = lambda x, y, size, seed: fractal(Vector((x / size + seed * 7.3, y / size - seed * 3.1, seed * 1.7)), 1., 2.1, 4) / 1.2  # about -1 to 1
    beneath = lambda x, y: scene.ray_cast(graph, about @ Vector((x, y, 6)), Vector((0, 0, -1)))
    # Then only where the owner wants it (more, or any on a slope, was the rocks "growing hairs"): his rock's top,
    # but none to his left; the crack below it, a little to the right of where it would fall; some along the
    # level top of the rock to his right; and the one patch low on the wall.
    choice = random.Random(3)
    def kept(a, b, place, normal):
        high = (about.inverted() @ place).z
        if high < -2.4:
            return place
        if -.5 < high < .22 and a < 3.7:
            return place if a > -.30 and normal.z > .78 and choice.random() < .8 else None
        if a > 3.7:
            return place if normal.z > .90 and high > .55 and choice.random() < .34 else None
        if not (.9 < a < 2.1 and -3.75 < b < -2.9):
            return None
        # Along to the right, then towards the viewer until it's out from under his rock.
        for step in range(70):
            found, spot, slope, _, rock, _ = beneath(a + .42, b + .60 - step * .02)
            if found and rock.name.split('.')[0] == rocks[1].name.split('.')[0] and (rock.matrix_world.translation - rocks[1].matrix_world.translation).length < .01 and slope.z > .6:
                return spot
        return None
    for _ in range(420000):
        a, b = rng.uniform(-3, 9), rng.uniform(-7.5, 2.5)
        patch = noise(a, b, 1.9, 1) * .65 + noise(a, b, .42, 2) * .5 + noise(a, b, .11, 3) * .28
        if patch < .02 or math.hypot(a / 1.1, (b - .1) / .9) < 1:
            continue
        found, place, normal, *_ = beneath(a, b)
        if not found or normal.z < .55 or (about.inverted() @ place).z < -6:
            continue
        # How far the rock about it stands above it, near by and a little further: soil runs down to it.
        rises = []
        for reach in (.10, .34):
            turn = rng.uniform(0, 6.28)
            hits = [beneath(a + math.cos(turn + k * 1.571) * reach, b + math.sin(turn + k * 1.571) * reach) for k in range(4)]
            heights = [hit[1].z - place.z if hit[0] else -1. for hit in hits]
            rises.append(sum(max(min(h, reach * 1.6), -reach) for h in heights) / 4 / reach)
            if min(heights) < -reach * 2.2:  # a lip over a drop
                rises.append(-1.)
        soil = min(max(rises[0] * .9 + rises[1] * .8 - .05, 0) / .42, 1) if min(rises) > -.6 else 0
        # The tops have held on to more of it: thin soil all over, so it's the patches that decide there.
        on_top = (about.inverted() @ place).z > -.45 and normal.z > .8 and min(rises) > -.6
        if on_top:
            soil = max(soil, .42 * min(max(patch - .10, 0) / .30, 1))
        chance = soil * min(patch / .38, 1) ** 1.6
        if rng.random() > chance:
            continue
        # Most are short, a few reach up; taller in the thick of a patch. Some have been beaten flat.
        tall = (.045 + .30 * rng.random() ** 2.3) * (.55 + .75 * min(patch / .5, 1)) * (.7 + .3 * soil)
        if on_top and abs(a) < 1. and b < .2:  # not up over his back
            tall *= .55
        bend = rng.uniform(1.4, 2.6) if rng.random() < .13 else abs(rng.gauss(.35, .32))
        # They lean together, more or less, the way that patch has been blown and trodden.
        turn = noise(a, b, .8, 4) * 5. + rng.gauss(0, 1.15)
        wide, over = rng.uniform(.0016, .0040), min(max(rises[1], 0), 1)
        way = Vector((math.cos(turn), math.sin(turn), 0))
        spot = kept(a, b, place, normal)
        if spot is None:
            continue
        place = spot
        blades.append((place - Vector((0, 0, .012)), turn, tall, bend, wide, over))
        aside, first = Vector((-way.y, way.x, 0)) * wide, len(corners)
        for j in range(4):
            up = j / 3
            lean = bend * up * up
            middle = place + way * tall * lean / math.sqrt(1 + lean * lean) + Vector((0, 0, tall * up / math.sqrt(1 + .8 * lean * lean) - .012))
            corners += [middle - aside * (1 - up * .8), middle + aside * (1 - up * .8)]
        faces += [(first + 2 * j, first + 2 * j + 1, first + 2 * j + 3, first + 2 * j + 2) for j in range(3)]
    grass = bpy.data.objects.new('Grass', bpy.data.meshes.new('Grass'))
    grass.data.from_pydata([tuple(v) for v in corners], [], faces)
    grass.data.materials.append(straw)
    scene.collection.objects.link(grass)

    # Him, for his shadow.
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=at('plain.glb'))
    bpy.context.view_layer.update()
    up_z = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    cloth = bpy.data.materials.new('Cloth')
    cloth.use_nodes = True
    cloth.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.02, .02, .022, 1)
    him = list(set(scene.objects) - before)
    for item in him:
        if item.parent is None:
            item.matrix_world = up_z @ Matrix(FIGURE) @ up_z.inverted() @ item.matrix_world
        if item.type == 'MESH':
            item.data.materials.clear()
            item.data.materials.append(cloth)

    lamp = bpy.data.lights.new('Sun', 'SUN')
    lamp.energy, lamp.color, lamp.angle = 9, (1, .36, .08), .015
    sun = bpy.data.objects.new('Sun', lamp)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (right * SUN[0] + ahead * SUN[1] + Vector((0, 0, SUN[2]))).to_track_quat('Z', 'Y').to_euler()
    scene.world = bpy.data.worlds.new('Dusk')
    scene.world.use_nodes = True
    dusk = scene.world.node_tree.nodes['Background']
    # The mountains' own sky all round, turned so that its sun is over there too.
    dusk.inputs[1].default_value = .16
    tree = scene.world.node_tree
    where, turn, evening = (tree.nodes.new('ShaderNode' + kind) for kind in ('TexCoord', 'Mapping', 'TexEnvironment'))
    evening.image = bpy.data.images.load(at('skylight.exr'))
    way = right * SUN[0] + ahead * SUN[1]
    turn.inputs['Rotation'].default_value = (0, 0, -(math.radians(185.6 + 90) - math.atan2(way.x, way.y)))
    tree.links.new(where.outputs['Generated'], turn.inputs[0])
    tree.links.new(turn.outputs[0], evening.inputs[0])
    # Plum in the shade, as the page draws the mountains' (yosemiteBackdrop.js).
    plum = tree.nodes.new('ShaderNodeVectorMath')
    plum.operation = 'MULTIPLY'
    plum.inputs[1].default_value = (.95, .86, 1.32)
    tree.links.new(evening.outputs[0], plum.inputs[0])
    tree.links.new(plum.outputs[0], dusk.inputs[0])

    camera = bpy.data.objects.new('Page', bpy.data.cameras.new('Page'))
    scene.collection.objects.link(camera)
    scene.camera, camera.data.sensor_fit, camera.data.angle, camera.data.clip_end = camera, 'VERTICAL', math.radians(22), 1000
    def aim(off, round_, over, x, y, aspect=1.6):
        """Stands the camera where yosemiteFlight.js does, turned so that he's at x, y of the screen."""
        r, e, half = math.radians(round_), math.radians(over), math.tan(math.radians(11))
        from_him = (right * math.sin(r) - ahead * math.cos(r)) * math.cos(e) + Vector((0, 0, math.sin(e)))
        seen = Vector((x * half * aspect, y * half, -1)).normalized()
        pitch = math.asin(-from_him.z / math.hypot(seen.y, seen.z)) - math.atan2(seen.y, -seen.z)
        onward = -(seen.y * math.sin(pitch) + seen.z * math.cos(pitch))
        heading = math.atan2(-from_him.x, -from_him.y) - math.atan2(seen.x, onward)
        camera.matrix_world = (Matrix.Translation(about @ Vector((0, 0, .9)) + from_him * off) @ Matrix.Rotation(-heading, 4, 'Z') @ Matrix.Rotation(math.pi / 2 + pitch, 4, 'X'))
        return camera.matrix_world.translation.copy()
    return dict(scene=scene, rocks=rocks, rubble=rubble, sizes=sizes, grass=grass, blades=blades, sun=(right * SUN[0] + ahead * SUN[1] + Vector((0, 0, SUN[2]))).normalized(), him=him, aim=aim, about=about, scanned=scanned)


def still(out, stop=1, share=.5):
    import bpy
    made = build()
    render = made['scene'].render
    made['aim'](*(STOPS[0], STOPS[2], STOPS[4])[stop])
    render.resolution_x, render.resolution_y, render.resolution_percentage, render.film_transparent = 2880, 1800, round(share * 100), True
    render.use_simplify, made['scene'].cycles.texture_limit_render = True, '4096'
    made['scene'].cycles.samples, render.filepath = 40, os.path.abspath(out)
    bpy.ops.render.render(write_still=True)


def grass(made=None):
    """The grass, blade by blade, for the page to blow about (yosemiteGrass.js), and what light reaches it."""
    import bpy
    import numpy as np
    from mathutils import Vector
    made = made or build()
    scene = made['scene']
    made['grass'].hide_viewport = True
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    rows = []
    for place, turn, tall, bend, wide, over in made['blades']:
        sunlit = np.mean([not scene.ray_cast(graph, place + Vector((0, 0, .02 + tall * up)), made['sun'])[0] for up in (.25, .6, .95)])
        # (The page's z runs the other way, so its turns do too.)
        rows.append((place.x, place.z, -place.y, -turn, tall, bend, wide, sunlit, 1 - .6 * over))
    made['grass'].hide_viewport = False
    np.array(rows, '<f4').tofile(at('grass.bin'))
    print('blades', len(rows), 'in the sun', sum(row[7] for row in rows), flush=True)


def bake(size=4096):
    import bpy
    import bmesh
    import numpy as np
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    made = build()
    grass(made)
    scene, aim = made['scene'], made['aim']

    # What the page ever sees: from its stops, with the pointer's sway, and from a phone's.
    eyes = [aim(off, round_ + sway, over + tip, x, y) for off, round_, over, x, y in STOPS + UPRIGHT for sway, tip in ((-3.5, 0), (0, 1.5), (3.5, 0), (0, -1.5))]
    whole, faces = [], []
    first = 0
    for rock in made['rocks']:
        mesh = rock.data
        points = np.empty(len(mesh.vertices) * 3, 'f4')
        mesh.vertices.foreach_get('co', points)
        matrix = np.array(rock.matrix_world)
        points = points.reshape(-1, 3) @ matrix[:3, :3].T + matrix[:3, 3]
        mesh.calc_loop_triangles()
        corners = np.empty(len(mesh.loop_triangles) * 3, 'i4')
        mesh.loop_triangles.foreach_get('vertices', corners)
        whole.append(points)
        faces.append(corners.reshape(-1, 3) + first)
        first += len(points)
    tree = BVHTree.FromPolygons(np.concatenate(whole).tolist(), np.concatenate(faces).tolist())
    def seen(place, normal):
        start = place + normal * .05
        for eye in eyes:
            way = eye - start
            if normal.dot(way) > -.15 * way.length and tree.ray_cast(start, way.normalized())[0] is None:
                return True
        return False

    def light_copy(source, matrix, keep, cull=True):
        """A copy in place, without what's never seen, thinned to `keep` triangles."""
        item = bpy.data.objects.new('Light', source.data.copy())
        scene.collection.objects.link(item)
        item.data.transform(matrix)
        if matrix.determinant() < 0:
            item.data.flip_normals()
        shape = bmesh.new()
        shape.from_mesh(item.data)
        if cull:
            shape.faces.ensure_lookup_table()
            shown = {face for face in shape.faces if seen(face.calc_center_median(), face.normal)}
            for _ in range(2):  # and a little round it
                shown |= {other for face in shown for corner in face.verts for other in corner.link_faces}
            bmesh.ops.delete(shape, geom=[face for face in shape.faces if face not in shown], context='FACES')
        bmesh.ops.triangulate(shape, faces=shape.faces)
        shape.to_mesh(item.data)
        count = len(shape.faces)
        shape.free()
        if count > keep:
            thin = item.modifiers.new('Thin', 'DECIMATE')
            thin.ratio = keep / count
            bpy.context.view_layer.objects.active = item
            for other in scene.objects:
                other.select_set(other is item)
            bpy.ops.object.modifier_apply(modifier='Thin')
        print('kept', source.name, len(item.data.polygons), flush=True)
        return item
    parts = [(light_copy(made['scanned'](rock['name'], 1 if rock['name'] == BOULDER else 1), item.matrix_world, rock['keep']), rock['share']) for rock, item in zip(ROCKS, made['rocks'])]
    pebble = made['scanned'](BOULDER, 3)
    parts += [(light_copy(pebble, matrix, 90), 1.) for big, matrix in made['sizes'] if big > .045 and seen(matrix.translation + Vector((0, 0, big)), Vector((0, 0, 1)))]

    # (A pebble can be in sight by its top and yet have no face that is.)
    parts = [(item, share) for item, share in parts if len(item.data.polygons)]

    def across(uv):
        one, two = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
        return float(np.abs(one[:, 0] * two[:, 1] - one[:, 1] * two[:, 0]).sum() / 2)
    # Each laid flat, as big in the picture as it's seen, then packed together.
    def edit(items, work):
        for other in scene.objects:
            other.select_set(other in items)
        bpy.context.view_layer.objects.active = items[0]
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.select_all(action='SELECT')
        work()
        bpy.ops.object.mode_set(mode='OBJECT')
    for item, share in parts:
        # (The scan's own cut, which is in few and large pieces; what's left of it after the thinning.)
        while len(item.data.uv_layers) > 1:
            item.data.uv_layers.remove(item.data.uv_layers[-1])
        item.data.uv_layers[0].name = 'Sheet'
        edit([item], lambda: bpy.ops.uv.average_islands_scale())
        # To metres, times its share.
        uv = np.empty(len(item.data.loops) * 2, 'f4')
        item.data.uv_layers[0].data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 3, 2)
        flat = across(uv)
        real = sum(face.area for face in item.data.polygons)
        item.data.uv_layers[0].data.foreach_set('uv', (uv * share * math.sqrt(real / max(flat, 1e-9))).astype('f4').ravel())
    light = parts[0][0]
    for other in scene.objects:
        other.select_set(any(other is item for item, _ in parts))
    bpy.context.view_layer.objects.active = light
    bpy.ops.object.join()
    edit([light], lambda: bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=1.6 / size, shape_method='CONCAVE'))
    light.data.polygons.foreach_set('use_smooth', np.ones(len(light.data.polygons), bool))
    uv = np.empty(len(light.data.loops) * 2, 'f4')
    light.data.uv_layers[0].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 3, 2)
    print('triangles', len(uv), 'filled', across(uv), flush=True)

    # For the page: one vertex for every corner that differs, y up.
    index, corner = np.empty(len(light.data.loops), 'i4'), np.empty(len(light.data.vertices) * 3, 'f4')
    light.data.loops.foreach_get('vertex_index', index)
    light.data.vertices.foreach_get('co', corner)
    corner = corner.reshape(-1, 3)[:, [0, 2, 1]] * [1, 1, -1]
    each = np.concatenate([index[:, None], np.round(uv.reshape(-1, 2) * 65536).astype('i4')], 1)
    _, first, back = np.unique(each, axis=0, return_index=True, return_inverse=True)
    corner[index[first]].astype('<f4').tofile(at('shelf.positions'))
    uv.reshape(-1, 2)[first].astype('<f4').tofile(at('shelf.uvs'))
    back.ravel().astype('<u4').tofile(at('shelf.indices'))

    # The light, from the full rocks onto it; seen from midway, for what little of it shines.
    # In quarters, each with the picture's own corner moved over it: whole, it needs four times the memory.
    half = size // 2
    picture = bpy.data.images.new('Bake', half, half, alpha=True, float_buffer=True)
    picture.colorspace_settings.name = 'Linear Rec.709'
    paper = bpy.data.materials.new('Paper')
    paper.use_nodes = True
    target = paper.node_tree.nodes.new('ShaderNodeTexImage')
    target.image = picture
    paper.node_tree.nodes.active = target
    light.data.materials.clear()
    light.data.materials.append(paper)
    light.data.polygons.foreach_set('material_index', np.zeros(len(light.data.polygons), 'i4'))
    aim(*STOPS[2])
    settings = scene.render.bake
    settings.use_selected_to_active, settings.cage_extrusion, settings.max_ray_distance, settings.view_from, settings.margin = True, .05, .14, 'ACTIVE_CAMERA', 6
    for other in scene.objects:
        other.select_set(other in made['rocks'] or other in (light, made['rubble']))  # (The grass moves, so it's the page's own: here it only throws its shade.)
    bpy.context.view_layer.objects.active = light
    scene.cycles.use_denoising = False
    if size < 4096:
        scene.render.use_simplify, scene.cycles.texture_limit_render = True, '2048'
    scene.cycles.samples = 72 if size >= 4096 else 48
    print('baking on', scene.cycles.device, [d.name for d in bpy.context.preferences.addons['cycles'].preferences.devices if d.use], flush=True)
    from PIL import Image
    render = scene.render
    render.image_settings.file_format, render.image_settings.color_mode = 'PNG', 'RGB'
    lit, facing = Image.new('RGB', (size, size)), Image.new('RGB', (size, size))
    settings.normal_space, settings.normal_r, settings.normal_g, settings.normal_b = 'OBJECT', 'POS_X', 'POS_Z', 'NEG_Y'
    samples = scene.cycles.samples
    whole_uv = np.empty(len(light.data.loops) * 2, 'f4')
    light.data.uv_layers[0].data.foreach_get('uv', whole_uv)
    for i in (0, 1):
        for j in (0, 1):
            light.data.uv_layers[0].data.foreach_set('uv', (whole_uv.reshape(-1, 2) * 2 - (i, j)).astype('f4').ravel())
            corner_ = (i * half, (1 - j) * half)
            scene.cycles.samples, picture.colorspace_settings.name = samples, 'Linear Rec.709'
            bpy.ops.object.bake(type='COMBINED', use_clear=True)
            picture.save_render(at('quarter.png'), scene=scene)  # through the film the stills were seen in
            lit.paste(Image.open(at('quarter.png')).convert('RGB'), corner_)
            scene.cycles.samples, picture.colorspace_settings.name = 8, 'Non-Color'
            bpy.ops.object.bake(type='NORMAL', use_clear=True)
            values = np.empty(half * half * 4, 'f4')
            picture.pixels.foreach_get(values)
            facing.paste(Image.fromarray((values.reshape(half, half, 4)[::-1, :, :3].clip(0, 1) * 255 + .5).astype('u1')), corner_)
            print('quarter', i, j, flush=True)
    os.remove(at('quarter.png'))
    lit.save(at('shelf-lit.png'))
    facing.save(at('shelf-facing.png'))


{'fetch': fetch, 'halve': halve, 'still': lambda: still(sys.argv[3], *(float(v) if '.' in v else int(v) for v in sys.argv[4:])), 'grass': grass, 'bake': lambda: bake(*map(int, sys.argv[3:]))}[STAGE]()
