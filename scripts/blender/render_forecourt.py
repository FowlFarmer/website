"""What stands on the Lawson's tarmac and along the road before it, for render_town.py's `forecourt`
stage. Each thing is after photographs of the real Japanese one, and wears scanned surfaces (Poly Haven)
with their own relief. Each is a picture at its own distance, like the town's; lit by the dusk, the low
sun and the shop (bake_lawson_dusk.py's store-dusk.glb), whose windows show in the cars' paint.

What's where, and why. The road runs along the front of the lot, a level footway beside it. The power line
comes over the rooftops from the houses, crosses the lot to a pole on that footway, and goes on over the road.
On the pole, from the top, as Tokyo Electric has it (its rules for sharing poles, by way of TTPLAN's): high
voltage, transformer, low voltage, then, on an arm of their own at 6.7 m, others' cables, at least 0.6 m under the
low voltage and 1 m under the high, their joints 1 m or more from the pole. That pole takes 6,600 V off two of the three wires, through two
cutouts, to a transformer; its 100 V feeds the wires below and the shop. Guards stand either side of the
pole, the no-parking sign at the entrance it's for. The lorry has backed up to the
shop to unload, and the bays by the wall are let by the month.

Also writes wires.json, every wire's two ends; and what light things keep off the
ground: shade-sun.npy and shade-open.npy over GROUND, shade-sky.npy and shade-lamps.npy over LOT.

Metres, in the store's frame: the shopfront at y -5.05 facing -y, the camera at y -50."""
import json, math, os, random
import bpy, numpy as np
from mathutils import Matrix, Vector

LOT = (-32.0, -32.0, 54.0, 32.0)            # bake_lawson_dusk.py
GROUND = (-90.0, -36.0, 112.0, 60.0)        # lotSurface.js
SUN = (0.93, 0.25, 0.25)                    # toward it: low on the right, as it lies on Fuji
PANELS = ('notice', 'eatery', 'inn', 'plate', 'parking', 'band', 'post', 'plates', 'nopark', 'bins')     # draw-street-signs.py
ROAD_POLE = ((-9.35, -23.1, 0), 19.1)    # where, and how far its line is turned from straight back
BACK_POLES = (((-25, 22, 0), 48), ((-60, 30, 0), 77), ((-100, 40, 0), 77))
WINDOWS = {}                    # cards that show only part of what's on them: heights from and to
SHARED = {'pole-foot': 'pole', 'pole-head': 'pole'}
objects, wires, others = {}, [], {}


hulls = {}                                  # the hedges' own shapes, by name


def hull(name, x0, x1, y, deep, tall, r, step=0.045):
    """A hedge as the page has it: the clipped block, its corners round, knobbled as leaves leave it. The leaves
    are baked onto it (modelled())."""
    from mathutils import noise
    size, middle, at, faces = Vector((x1 - x0, deep, tall)), Vector(((x0 + x1) / 2, y, tall / 2 + 0.02)), [], []
    for axis, side in ((0, -1), (0, 1), (1, -1), (1, 1), (2, 1)):
        u, v = [k for k in range(3) if k != axis]; nu, nv = (max(2, round(size[k] / step)) for k in (u, v)); first = len(at)
        for i in range(nu + 1):
            for j in range(nv + 1):
                q = Vector((0, 0, 0)); q[axis] = side * size[axis] / 2; q[u] = (i / nu - 0.5) * size[u]; q[v] = (j / nv - 0.5) * size[v]
                inner = Vector([max(r - size[k] / 2, min(size[k] / 2 - r, q[k])) for k in range(3)]); way = (q - inner).normalized(); p = middle + inner + way * r
                at.append(p + way * (0.026 * noise.noise(p * 6.0) + 0.030 * noise.noise(p * 21.0) - 0.006))
        for i in range(nu):
            for j in range(nv): c = [first + i * (nv + 1) + j, first + (i + 1) * (nv + 1) + j, first + (i + 1) * (nv + 1) + j + 1, first + i * (nv + 1) + j + 1]; faces.append(c if (axis != 1) == (side > 0) else c[::-1])
    me = bpy.data.meshes.new(name + ' hull'); me.from_pydata(at, [], faces); plain = bpy.data.materials.new('Leaves'); plain.use_nodes = True; me.materials.append(plain); me.shade_smooth()
    o = bpy.data.objects.new(name + ' hull', me); o.visible_shadow = o.visible_diffuse = o.visible_glossy = o.visible_camera = False; bpy.context.scene.collection.objects.link(o); return o


def furnish(kit, art, cars, bake, only=()):
    box, rod, add, prop, materials, linear, scans = (kit[k] for k in ('box', 'rod', 'add', 'prop', 'materials', 'linear', 'TEXTURES'))
    scene = bpy.context.scene
    dice = random.uniform
    random.seed(71)
    def on(name, at=(0, 0, 0), face=0.0):
        kit['layer'] = name; kit['turned'] = Matrix.Translation(at) @ Matrix.Rotation(math.radians(face), 4, 'Z')

    # --- Surfaces: a scan's colour over the paint's, its roughness, and its height as relief; and where
    # paint has chipped (another scan says where), the rust under it.
    class Net:
        def __init__(self, name):
            self.m = bpy.data.materials.new(name); self.m.use_nodes = True; self.t = self.m.node_tree; self.b = self.t.nodes['Principled BSDF']
            self.at = self.new('ShaderNodeNewGeometry').outputs['Position']
        def new(self, kind): return self.t.nodes.new(kind)
        def join(self, a, b): self.t.links.new(a, b)
        def scan(self, name, kind, metres, stretch=1.0):
            place = self.new('ShaderNodeMapping'); place.inputs['Scale'].default_value = (1 / metres, 1 / metres, 1 / metres / stretch); place.inputs['Rotation'].default_value = getattr(self, 'spin', (0, 0, 0)); self.join(self.at, place.inputs['Vector'])
            i = self.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(f'{scans}/{name}_{kind}.jpg', check_existing=True); i.projection = 'BOX'; i.projection_blend = 0.25
            if kind != 'diffuse': i.image.colorspace_settings.name = 'Non-Color'
            self.join(place.outputs[0], i.inputs[0]); return i
        def grey(self, socket): n = self.new('ShaderNodeRGBToBW'); self.join(socket, n.inputs[0]); return n.outputs[0]
        def ramp(self, socket, a, b, c=0.0, d=1.0):
            n = self.new('ShaderNodeMapRange')
            for k, v in zip((1, 2, 3, 4), (a, b, c, d)): n.inputs[k].default_value = v
            self.join(socket, n.inputs[0]); return n.outputs[0]
        def mix(self, amount, a, b, how='MIX'):
            n = self.new('ShaderNodeMix'); n.data_type = 'RGBA'; n.blend_type = how; n.clamp_result = False
            for k, v in ((0, amount), (6, a), (7, b)):
                if isinstance(v, bpy.types.NodeSocket): self.join(v, n.inputs[k])
                else: n.inputs[k].default_value = v
            return n.outputs[2]
        def maths(self, how, *values):
            n = self.new('ShaderNodeMath'); n.operation = how
            for k, v in enumerate(values):
                if isinstance(v, bpy.types.NodeSocket): self.join(v, n.inputs[k])
                else: n.inputs[k].default_value = v
            return n.outputs[0]
        def light(self, image):
            """Its pixels as the renderer has them: linear, not as the file stores them."""
            p = np.array(image.pixels[:], np.float32).reshape(-1, 4)[::7, :3]; return np.where(p <= 0.04045, p / 12.92, ((p + 0.055) / 1.055) ** 2.4)
        def share(self, name, metres, part, soft=0.25, stretch=1.0):
            """1 over the darkest `part` of a scan, 0 over the rest."""
            photo = self.scan(name, 'diffuse', metres, stretch); grey = self.light(photo.image) @ np.array((0.2126, 0.7152, 0.0722), np.float32)
            a, b = (float(np.quantile(grey, q)) for q in (part * (1 - soft), min(1, part * (1 + soft)))); return self.ramp(self.grey(photo.outputs[0]), a, b, 1.0, 0.0)
        def even(self, name, metres, punch, keep=0.0, stretch=1.0):
            """A scan's colour, evened to about 1 and its contrast raised."""
            photo = self.scan(name, 'diffuse', metres, stretch); pixels = self.light(photo.image)
            curve = self.new('ShaderNodeGamma'); curve.inputs[1].default_value = punch; self.join(photo.outputs[0], curve.inputs[0])
            lifted = self.mix(1.0, curve.outputs[0], (1 / float((pixels.mean(1) ** punch).mean()),) * 3 + (1,), 'MULTIPLY')
            mute = self.new('ShaderNodeHueSaturation'); mute.inputs['Saturation'].default_value = keep; self.join(lifted, mute.inputs['Color']); return mute.outputs[0]

    def weather(n, color, dirt=0.4, runs=0.4):
        """Grime that gathers in corners and low down, and runs down from the top."""
        corner = n.new('ShaderNodeAmbientOcclusion'); corner.samples = 6; corner.only_local = True; corner.inputs['Distance'].default_value = 0.25
        color = n.mix(dirt, color, n.mix(n.ramp(corner.outputs['AO'], 0.35, 0.95), (0.16, 0.14, 0.12, 1), (1, 1, 1, 1)), 'MULTIPLY')
        if not runs: return color
        streak = n.maths('MULTIPLY', n.share('concrete_layers', 0.5, 0.35, 0.9, 9.0), runs)
        return n.mix(streak, color, n.mix(1.0, color, (0.42, 0.39, 0.36, 1), 'MULTIPLY'))

    def skin(name, color, scan, metres, rough=0.5, metal=0.0, punch=1.3, much=0.6, deep=0.002, chips=0.0, dirt=0.4, runs=0.4, keep=0.0, coat=0.0, stretch=1.0, spin=(0, 0, 0)):
        n = Net(name); n.spin = spin; b = n.b; b.inputs['Metallic'].default_value = metal; b.inputs['Coat Weight'].default_value = coat
        out = n.mix(much, (*linear(color), 1), n.even(scan, metres, punch, keep, stretch), 'MULTIPLY')
        sheen = n.maths('MULTIPLY', n.ramp(n.scan(scan, 'rough', metres, stretch).outputs[0], 0.0, 1.0, 0.45, 1.55), rough)
        height = n.scan(scan, 'disp', metres, stretch).outputs[0]
        if chips:
            gone = n.share('rusty_metal_04', 0.55, chips * 0.22)
            out = n.mix(gone, out, n.mix(1.0, n.scan('rusty_metal_05', 'diffuse', 0.4).outputs[0], (0.75, 0.75, 0.75, 1), 'MULTIPLY'))
            sheen = n.maths('ADD', sheen, n.maths('MULTIPLY', gone, 0.5)); height = n.maths('SUBTRACT', height, n.maths('MULTIPLY', gone, 0.6))
        n.join(weather(n, out, dirt, runs), b.inputs['Base Color']); n.join(sheen, b.inputs['Roughness'])
        relief = n.new('ShaderNodeBump'); relief.inputs['Strength'].default_value = 1.0; relief.inputs['Distance'].default_value = deep; n.join(height, relief.inputs['Height']); n.join(relief.outputs[0], b.inputs['Normal'])
        materials[name] = n.m; return n.m

    skin('Pole concrete', 'a39d92', 'brushed_concrete', 1.1, 0.9, punch=1.25, much=0.9, deep=0.010, dirt=0.35, runs=0.8, keep=0.4)
    skin('Galvanised', '868b8e', 'blue_metal_plate', 0.5, 0.60, 0.7, punch=2.0, much=0.8, dirt=0.6, runs=0.6)
    skin('Galvanised old', '9a9c9b', 'rusty_metal_04', 0.7, 0.6, 0.5, punch=1.0, much=0.7, chips=0.35, dirt=0.6, runs=0.6)
    skin('Porcelain', 'ece9e0', 'weathered_pvc_tank', 0.4, 0.16, dirt=0.7, runs=0.4, coat=0.4); skin('Porcelain red', '9c2f22', 'weathered_pvc_tank', 0.4, 0.2, dirt=0.5)
    skin('Tank grey', 'a9adaa', 'green_metal_rust', 0.8, 0.45, 0.1, punch=1.8, much=0.8, chips=0.12, dirt=0.7, runs=0.7)
    skin('Cable', '17171a', 'rubberized_track', 0.3, 0.55, dirt=0.2, runs=0)
    skin('Guard yellow', 'e59f10', 'green_metal_rust', 0.7, 0.42, punch=1.6, much=0.8, chips=0.42, dirt=0.5, runs=0.35)
    skin('Post white', 'dcdbd3', 'weathered_pvc_tank', 0.6, 0.45, punch=1.6, much=0.8, chips=0.52, dirt=0.5, runs=0.6)
    skin('Post box red', 'b81f1a', 'green_metal_rust', 0.8, 0.34, punch=1.5, chips=0.22, dirt=0.5, runs=0.5, coat=0.3)
    skin('Cone red', 'da3a17', 'weathered_pvc_tank', 0.5, 0.5, punch=1.7, much=0.8, dirt=0.7, runs=0.6); skin('Cone white', 'e4e2da', 'weathered_pvc_tank', 0.4, 0.4, punch=1.6, dirt=0.7, runs=0.6)
    skin('Rubber', '1b1b1c', 'rubberized_track', 0.25, 0.8, punch=1.3, dirt=0.3, runs=0); skin('Sack', 'cfcabd', 'concrete_layers', 0.5, 0.9, punch=1.5, deep=0.02, dirt=0.7)
    skin('Bin blue', '1f5fa0', 'weathered_pvc_tank', 0.6, 0.45, punch=1.7, dirt=0.6, runs=0.6); skin('Bin grey', 'a4a7a6', 'weathered_pvc_tank', 0.6, 0.45, punch=1.7, dirt=0.6, runs=0.6)
    skin('Bike silver', 'b4b8bb', 'blue_metal_plate', 0.4, 0.3, 0.9, chips=0.2, runs=0.1)
    for name, color in (('Bike green', '2f5a4a'), ('Bike red', '7d1f22'), ('Bike blue', '26406e')): skin(name, color, 'green_metal_rust', 0.4, 0.35, 0.1, chips=0.18, runs=0.1, coat=0.3)
    skin('Kerbstone', '9b978f', 'concrete_layers', 1.4, 0.9, punch=1.6, much=0.9, deep=0.015, dirt=0.6, runs=0.3, keep=0.4)
    skin('Aluminium', 'd3d6d7', 'blue_metal_plate', 1.6, 0.34, 0.7, punch=1.1, much=0.40, dirt=0.40, runs=0.14); skin('Chassis', '24262a', 'rusty_metal_04', 0.9, 0.7, 0.3, much=0.5, chips=0.3, dirt=0.6, runs=0)
    skin('Wheel white', 'd6d5cf', 'green_metal_rust', 0.6, 0.45, 0.1, chips=0.08, dirt=0.6); skin('Cab lining', '55585c', 'rubberized_track', 0.6, 0.9, runs=0); skin('Trim', '1a1b1d', 'rubberized_track', 0.4, 0.5, runs=0)
    def plain(name, color, rough, metal=0.0, alpha=1.0, glow=0.0):
        n = Net(name); n.b.inputs['Base Color'].default_value = (*linear(color), 1); n.b.inputs['Roughness'].default_value = rough; n.b.inputs['Metallic'].default_value = metal; n.b.inputs['Alpha'].default_value = alpha
        if glow: n.b.inputs['Emission Color'].default_value = (*linear(color), 1); n.b.inputs['Emission Strength'].default_value = glow
        materials[name] = n.m; return n
    plain('Window', '0a0d0e', 0.03, 0, 0.78); plain('Lens', 'd8dcdc', 0.08, 0.2); plain('Amber', 'd9691a', 0.12); plain('Red lens', 'a01414', 0.12); plain('Lamp face', 'eef4ff', 0.4, glow=7.0)
    film = plain('Film', 'ffffff', 0.10, 0, 0.05); crease = film.new('ShaderNodeBump'); crease.inputs['Distance'].default_value = 0.05; film.join(film.scan('concrete_layers', 'disp', 0.7).outputs[0], crease.inputs['Height']); film.join(crease.outputs[0], film.b.inputs['Normal'])
    skin('Number green', '2c6a4c', 'green_metal_rust', 0.5, 0.5)

    # The signs, all on one sheet, chipped and streaked by the same scans as the metal they're on.
    n = Net('Signs'); i = n.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(f'{art}/signs.png'); i.interpolation = 'Cubic'
    print_ = n.mix(0.55, i.outputs[0], n.even('weathered_pvc_tank', 0.8, 1.6), 'MULTIPLY')
    gone = n.share('rusty_metal_04', 0.8, 0.018)
    n.join(weather(n, n.mix(gone, print_, n.scan('rusty_metal_05', 'diffuse', 0.5).outputs[0]), 0.4, 0.55), n.b.inputs['Base Color'])
    n.join(n.ramp(n.scan('green_metal_rust', 'rough', 0.7).outputs[0], 0, 1, 0.25, 0.7), n.b.inputs['Roughness'])
    relief = n.new('ShaderNodeBump'); relief.inputs['Distance'].default_value = 0.002; n.join(n.maths('SUBTRACT', 1.0, gone), relief.inputs['Height']); n.join(relief.outputs[0], n.b.inputs['Normal']); materials['Signs'] = n.m
    n = Net('Bus sign'); i = n.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(f'{art}/busstop.png'); i.interpolation = 'Cubic'
    faded = n.mix(0.65, n.mix(0.16, i.outputs[0], (0.55, 0.55, 0.52, 1)), n.even('weathered_pvc_tank', 0.7, 1.7), 'MULTIPLY'); gone = n.share('rusty_metal_04', 0.6, 0.035)
    n.join(weather(n, n.mix(gone, faded, n.scan('rusty_metal_05', 'diffuse', 0.4).outputs[0]), 0.5, 0.6), n.b.inputs['Base Color']); n.join(n.ramp(n.scan('green_metal_rust', 'rough', 0.7).outputs[0], 0, 1, 0.3, 0.8), n.b.inputs['Roughness'])
    relief = n.new('ShaderNodeBump'); relief.inputs['Distance'].default_value = 0.002; n.join(n.maths('SUBTRACT', 1.0, gone), relief.inputs['Height']); n.join(relief.outputs[0], n.b.inputs['Normal']); materials['Bus sign'] = n.m
    skin('Shelter green', '4f6f60', 'green_metal_rust', 0.42, 0.5, punch=1.3, much=0.9, deep=0.004, chips=0.6, dirt=0.5, runs=0.5, keep=0.10); skin('Bench wood', '8d7b69', 'weathered_planks', 0.95, 0.85, punch=1.4, much=1.0, deep=0.010, dirt=0.4, runs=0.0, keep=0.45, spin=(0, math.pi / 2, 0))
    skin('Shelter roof', '8b9290', 'worn_corrugated_iron', 1.0, 0.7, 0.3, punch=1.4, much=1.0, deep=0.012, chips=0.4, dirt=0.5, runs=0.6, keep=0.9, spin=(math.pi / 2, 0, 0))
    # Its clear sheets, clouded by years of sun, scratched, green low down.
    n = Net('Shelter pane'); clouded = n.grey(n.even('weathered_pvc_tank', 0.9, 2.2)); scratched = n.share('green_metal_rust', 0.6, 0.10); at_z = n.new('ShaderNodeSeparateXYZ'); n.join(n.at, at_z.inputs[0])
    low = n.ramp(n.maths('MULTIPLY_ADD', clouded, -0.35, at_z.outputs[2]), -0.05, 0.75, 1.0, 0.0)
    n.join(n.mix(low, n.mix(0.8, (*linear('d6dcd6'), 1), n.even('weathered_pvc_tank', 0.9, 1.6, 0.5), 'MULTIPLY'), (0.065, 0.075, 0.045, 1)), n.b.inputs['Base Color'])
    n.join(n.maths('MINIMUM', 0.93, n.maths('ADD', n.ramp(clouded, 0.5, 1.5, 0.62, 0.30), n.maths('ADD', n.maths('MULTIPLY', low, 0.42), n.maths('MULTIPLY', scratched, 0.35)))), n.b.inputs['Alpha']); n.b.inputs['Roughness'].default_value = 0.35; materials['Shelter pane'] = n.m
    # The lettering on the lorry: see-through but for its letters, and worn through in places.
    n = Net('Haulier'); i = n.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(f'{art}/haulier.png'); n.join(i.outputs[0], n.b.inputs['Base Color']); n.b.inputs['Roughness'].default_value = 0.5
    n.join(n.maths('MULTIPLY', i.outputs[1], n.maths('SUBTRACT', 0.95, n.maths('MULTIPLY', n.share('rusty_metal_04', 1.1, 0.12), 0.12))), n.b.inputs['Alpha']); materials['Haulier'] = n.m

    def cell(name, u0=0.0, u1=1.0, v0=0.0, v1=1.0):
        k = PANELS.index(name); x, y = (k % 4, 1 - k // 4) if k < 8 else (4, 9 - k); e = 0.004
        return lambda u, v: ((x + e + (u0 + (u1 - u0) * u) * (1 - 2 * e)) / 5, (y + e + (v0 + (v1 - v0) * v) * (1 - 2 * e)) / 2)
    CORNERS = ((0, 0), (1, 0), (1, 1), (0, 1))
    def panel(name, x, y, z, w, h, lean=0.0, thick=0.0, **part):
        """Upright, facing -y, its middle at x, z; `lean`: how far back its top is."""
        uv = cell(name, **part); add('Signs', [(x - w / 2, y, z - h / 2), (x + w / 2, y, z - h / 2), (x + w / 2, y + lean, z + h / 2), (x - w / 2, y + lean, z + h / 2)], [(0, 1, 2, 3)], [uv(*c) for c in CORNERS])
        if thick: box('Galvanised', (x, y + thick / 2 + 0.001, z), (w, thick, h))
    def disc(name, x, y, z, r, material='Signs', sides=48, **part):
        ring = [(math.cos(k / sides * math.tau), math.sin(k / sides * math.tau)) for k in range(sides)]
        add(material, [(x + c * r, y, z + s * r) for c, s in ring], [tuple(range(sides))], [cell(name, **part)(0.5 + c / 2, 0.5 + s / 2) for c, s in ring] if material == 'Signs' else None)
    def wrapped(name, radius, z0, z1, a0, a1, off=0.004, n=16, **part):
        """Round a pole at the origin, from angle a0 to a1 (degrees, 0 facing the road)."""
        uv = cell(name, **part)
        for k in range(n):
            p, q = (math.radians(a0 + (a1 - a0) * t / n) for t in (k, k + 1)); at = lambda a, z: (math.sin(a) * (radius(z) + off), -math.cos(a) * (radius(z) + off), z)
            add('Signs', [at(p, z0), at(q, z0), at(q, z1), at(p, z1)], [(0, 1, 2, 3)], [uv(k / n, 0), uv((k + 1) / n, 0), uv((k + 1) / n, 1), uv(k / n, 1)])
    def bent(name, points, r, sides=10):
        for a, b_ in zip(points, points[1:]): rod(name, a, b_, r, sides)
    def cable(points, r, name='Cable', steps=10):
        """A smooth run through its points."""
        p = [Vector(q) for q in points]; p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]; run = []
        for k in range(1, len(p) - 2):
            for s in range(steps): t = s / steps; run.append(0.5 * (2 * p[k] + (p[k + 1] - p[k - 1]) * t + (2 * p[k - 1] - 5 * p[k] + 4 * p[k + 1] - p[k + 2]) * t ** 2 + (3 * p[k] - p[k - 1] - 3 * p[k + 1] + p[k + 2]) * t ** 3))
        bent(name, run + [p[-2]], r, 7)
    def turned(name, at, profile, axis='z', sides=20):
        """Turned on a lathe: (radius, distance along) from one end to the other."""
        put = lambda r, d, a: {'z': (at[0] + math.cos(a) * r, at[1] + math.sin(a) * r, at[2] + d), 'y': (at[0] + math.cos(a) * r, at[1] + d, at[2] + math.sin(a) * r), 'x': (at[0] + d, at[1] + math.cos(a) * r, at[2] + math.sin(a) * r)}[axis]
        points = [put(r, d, k / sides * math.tau) for r, d in profile for k in range(sides)]; rows = len(profile)
        add(name, points, [(j * sides + k, j * sides + (k + 1) % sides, (j + 1) * sides + (k + 1) % sides, (j + 1) * sides + k) for j in range(rows - 1) for k in range(sides)] + [tuple(range(sides))[::-1], tuple(range((rows - 1) * sides, rows * sides))])

    # --- The power line, as a Japanese company builds it (Wikimedia Commons, "Utility poles in Japan"
    # and "Pole-mounted transformers in Japan").
    HV, LV = ((-0.82, 10.65), (0.30, 10.65), (0.82, 10.65)), (7.90, 7.66, 7.42)
    thick = lambda z: 0.175 - 0.0068 * z
    def world(p): return tuple(round(v, 4) for v in kit['turned'] @ Vector(p))
    def pole(name, at, turn, feeds=True):
        """Local: x along the arms, y back along the line, the road at -y."""
        on(name, at, turn); ends = {}
        for z in range(11): turned('Pole concrete', (0, 0, z), [(thick(z), 0), (thick(z + 1), 1)], sides=32)
        turned('Pole concrete', (0, 0, 11), [(thick(11), 0), (thick(11.6), 0.62), (0.05, 0.67)], sides=32)
        def strap(z, r=0.012):
            turned('Galvanised', (0, 0, z), [(thick(z) + 0.001, 0), (thick(z) + 0.006, 0.002), (thick(z) + 0.006, 0.03), (thick(z) + 0.001, 0.032)], sides=32); box('Galvanised', (0, -thick(z) - 0.02, z + 0.016), (0.05, 0.04, 0.035)); rod('Galvanised', (-0.045, -thick(z) - 0.025, z + 0.016), (0.045, -thick(z) - 0.025, z + 0.016), 0.006, 6)
        def arm(z, w, x=0.0):
            y = -thick(z) - 0.045; box('Galvanised', (x, y, z), (w, 0.075, 0.075)); strap(z - 0.03); strap(z - 0.50)
            for s in (-1, 1): rod('Galvanised', (s * min(0.5, w / 2 - 0.1), y - 0.02, z - 0.03), (s * 0.05, -thick(z) - 0.012, z - 0.48), 0.013, 6)
            for k in range(int(w / 0.15)): rod('Cable', (x - w / 2 + 0.08 + k * 0.15, y - 0.0376, z), (x - w / 2 + 0.08 + k * 0.15, y - 0.0384, z), 0.009, 8)      # its bolt holes
            return y
        def pin(x, y, z):       # a high-voltage pin insulator, red-banded
            rod('Galvanised', (x, y, z), (x, y, z + 0.09), 0.012, 8); turned('Porcelain', (x, y, z + 0.06), [(0.030, 0), (0.072, 0.012), (0.066, 0.030), (0.040, 0.045), (0.056, 0.055), (0.052, 0.075), (0.034, 0.090), (0.034, 0.108), (0.046, 0.118), (0.044, 0.150), (0.022, 0.162)])
            turned('Porcelain red', (x, y, z + 0.060), [(0.0675, 0.018), (0.0685, 0.030)]); return z + 0.06 + 0.10
        y = arm(10.65, 1.8)
        for k, (x, z) in enumerate(HV): ends[f'hv{k}'] = (x, y - 0.045 * 0, pin(x, y, z + 0.037))
        # The earth wire, over everything.
        rod('Galvanised', (0, 0, 11.6), (0, 0, 11.95), 0.018, 8); box('Galvanised', (0, 0, 11.93), (0.05, 0.12, 0.05)); ends['earth'] = (0, 0, 11.95)
        # Low voltage: three wires on small porcelain reels, one over another.
        x = -thick(7) - 0.07; box('Galvanised', (x + 0.03, 0, 7.66), (0.012, 0.06, 0.74)); strap(7.96); strap(7.34)
        for k, z in enumerate(LV):
            turned('Porcelain', (x, 0, z - 0.035), [(0.028, 0), (0.040, 0.010), (0.040, 0.022), (0.024, 0.030), (0.024, 0.042), (0.040, 0.050), (0.040, 0.062), (0.028, 0.072)]); rod('Galvanised', (x, 0, z - 0.06), (x, 0, z + 0.06), 0.007, 6); box('Galvanised', (x + 0.012, 0, z), (0.05, 0.03, 0.008)); ends[f'lv{k}'] = (x - 0.026, 0, z)
        # Others' cables: on an arm of their own, its end marked red; one a thin steel wire with
        # its cable lashed under it (the page draws both). Its joint, in a black sleeve, 1.2 m along.
        y = -thick(6.7) - 0.035; box('Galvanised', (-0.13, y, 6.70), (0.86, 0.055, 0.055)); box('Red lens', (-0.53, y, 6.70), (0.07, 0.057, 0.057)); strap(6.68)
        for key, x in (('phone', -0.46), ('phone low', -0.27)): box('Galvanised', (x, y, 6.655), (0.03, 0.05, 0.05)); ends[key] = (x, y, 6.63)
        turned('Cable', (-0.46, y + 1.2, 6.52), [(0.012, 0), (0.055, 0.05), (0.060, 0.12), (0.060, 0.42), (0.055, 0.49), (0.012, 0.54)], 'y'); rod('Cable', (-0.46, y + 1.22, 6.52), (-0.46, y + 1.22, 6.61), 0.006, 6); rod('Cable', (-0.46, y + 1.70, 6.52), (-0.46, y + 1.70, 6.60), 0.006, 6)
        # Steps for the linesman, from above a child's reach.
        for k in range(18):
            z = 1.95 + k * 0.45; s = 1 if k % 2 else -1
            if 6.4 < z < 8.1 and s < 0 or z > 10.2: continue
            rod('Galvanised', (s * thick(z) * 0.9, 0.0, z), (s * (thick(z) + 0.15), 0.0, z), 0.0085, 8); rod('Galvanised', (s * (thick(z) + 0.15), 0.0, z), (s * (thick(z) + 0.162), 0.0, z), 0.017, 8)
        # The earth's pipe down its side.
        for z in (0, 1, 2): rod('Bin grey', (thick(z) * 0.93, 0.09, z), (thick(z + 1) * 0.93, 0.09, z + 1), 0.020, 8)
        if not feeds: return {k: world(v) for k, v in ends.items()}
        # Two cutouts under a second arm, tapped off the first and third wires; from them to the transformer.
        y = arm(9.75, 1.5); tank = (0.60, -0.02, 8.05)
        for k, (x, wire, bush) in enumerate(((0.22, 1, -0.10), (0.56, 2, 0.10))):
            rod('Galvanised', (x, y, 9.71), (x, y, 9.63), 0.012, 8)
            turned('Porcelain', (x, y - 0.02, 9.25), [(0.045, 0), (0.062, 0.02), (0.062, 0.07), (0.052, 0.08), (0.052, 0.24), (0.070, 0.25), (0.070, 0.29), (0.050, 0.30), (0.050, 0.36), (0.030, 0.38)]); turned('Porcelain red', (x, y - 0.02, 9.25), [(0.0535, 0.13), (0.0535, 0.155)]); rod('Cable', (x, y - 0.02, 9.19), (x, y - 0.02, 9.25), 0.022, 10)
            hx, hy, hz = ends[f'hv{wire}']; cable([(hx, hy, hz), (hx + 0.05, hy - 0.10, hz - 0.12), (hx * 0.6 + x * 0.4, y - 0.16, 10.1), (x + 0.01, y - 0.10, 9.75), (x, y - 0.03, 9.62)], 0.008)
            cable([(x, y - 0.02, 9.20), (x + 0.02, y - 0.05, 9.06), (tank[0] + bush, tank[1] - 0.10, 9.20), (tank[0] + bush, tank[1], 9.13)], 0.009)
            turned('Porcelain', (tank[0] + bush, tank[1], 8.91), [(0.034, 0), (0.046, 0.02), (0.030, 0.035), (0.042, 0.055), (0.028, 0.07), (0.038, 0.09), (0.024, 0.105), (0.024, 0.16), (0.012, 0.20)], sides=14)
        # The transformer: a finned grey tank on two channels strapped to the pole, its size on it in green.
        turned('Tank grey', tank, [(0.255, 0), (0.270, 0.02), (0.270, 0.80), (0.286, 0.805), (0.286, 0.83), (0.24, 0.862), (0.05, 0.880)], sides=48)
        for k in range(40):
            a = k / 40 * math.tau
            if math.sin(a) < -0.84: continue
            c, s = math.cos(a), math.sin(a); u = (-s * 0.005, c * 0.005)
            corners = [(tank[0] + c * r + e * u[0], tank[1] + s * r + e * u[1], tank[2] + z) for z in (0.07, 0.70) for r in (0.268, 0.322) for e in (-1, 1)]
            add('Tank grey', corners, [(0, 2, 6, 4), (1, 5, 7, 3), (2, 3, 7, 6), (4, 6, 7, 5), (0, 1, 3, 2)])
        for z in (8.15, 8.67):
            strap(z)
            for s in (-1, 1): box('Galvanised old', (0.24, s * 0.115, z + 0.015), (0.52, 0.012, 0.075))
        text = bpy.data.curves.new('kVA', 'FONT'); text.body = '30'; text.size = 0.21; text.align_x = 'CENTER'; o = bpy.data.objects.new('kVA', text); scene.collection.objects.link(o); bpy.context.view_layer.update()
        shape = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); add('Number green', [(tank[0] + 0.05 + v.co.x, tank[1] - 0.274 + 0.6 * v.co.x ** 2 * 3, tank[2] + 0.44 + v.co.y) for v in shape.vertices], [tuple(p.vertices) for p in shape.polygons])
        for k, z in enumerate(LV):      # its low side, round to the three wires
            b_ = (tank[0] - 0.17 + k * 0.045, tank[1] - 0.262, 8.73); turned('Porcelain', (b_[0], b_[1] - 0.05, b_[2]), [(0.018, 0), (0.026, 0.02), (0.018, 0.05)], 'y', 10)
            ex, ey, ez = ends[f'lv{k}']; cable([(b_[0], b_[1] - 0.05, b_[2]), (b_[0] - 0.02, b_[1] - 0.14, 8.52 - k * 0.03), (0.16 - k * 0.03, -0.24, 8.12), (-0.06 - k * 0.02, -0.25 - 0.012 * k, 7.96 - k * 0.12), (ex + 0.02, -0.12, ez - 0.05), (ex, ey, ez)], 0.012)
        return {k: world(v) for k, v in ends.items()}

    lines = [pole('pole', *ROAD_POLE)] + [pole(f'back pole {k}', *p, feeds=k == 1) for k, p in enumerate(BACK_POLES)]
    at, turn = ROAD_POLE; on('nothing', at, turn); ahead = Matrix.Translation(Vector((math.sin(math.radians(turn)), -math.cos(math.radians(turn)), 0)) * 46)
    over = {k: tuple(ahead @ Vector(v)) for k, v in lines[0].items()}; beyond = {k: (v[0] - 45, v[1] + 11, v[2]) for k, v in lines[-1].items()}
    SAG = {'earth': 0.5, 'hv0': 0.75, 'hv1': 0.72, 'hv2': 0.78, 'lv0': 0.95, 'lv1': 0.98, 'lv2': 1.0, 'phone': 1.15, 'phone low': 1.22}; R = {'earth': 0.005, 'hv': 0.009, 'lv': 0.008, 'phone': 0.009, 'phone low': 0.007}
    for one, two in zip([over] + lines, lines + [beyond]):
        far = (Vector(one['earth']) - Vector(two['earth'])).length / 45
        for k, sag in SAG.items(): wires.append(dict(ends=[one[k], two[k]], sag=round(sag * far * far, 3), r=R.get(k) or R[k[:2]], **(dict(lashed=True) if k == 'phone' else {})))

    # What only the road's pole has: adverts strapped to both sides, its number, the black and yellow
    # sheet at bumper height, a light for the pavement.
    on('pole', at, turn); face = -turn + 12     # toward us
    wrapped('band', thick, 0.72, 1.62, face - 180, face, u0=0, u1=1); wrapped('band', thick, 0.72, 1.62, face, face + 180, u0=0, u1=1)
    for z in (0.78, 1.17, 1.54): turned('Galvanised', (0, 0, z), [(thick(z) + 0.005, 0), (thick(z) + 0.0075, 0.002), (thick(z) + 0.0075, 0.015), (thick(z) + 0.005, 0.017)], sides=32)
    wrapped('eatery', thick, 1.92, 3.42, face - 98, face - 12, 0.012); wrapped('inn', thick, 1.92, 3.42, face + 12, face + 98, 0.012); wrapped('plate', thick, 3.62, 3.98, face - 26, face + 26, 0.006)
    for z in (1.98, 2.66, 3.34): turned('Galvanised', (0, 0, z), [(thick(z) + 0.012, 0), (thick(z) + 0.0145, 0.002), (thick(z) + 0.0145, 0.014), (thick(z) + 0.012, 0.016)], sides=32)
    turned('Galvanised', (0, 0, 4.92), [(thick(5) + 0.001, 0), (thick(5) + 0.006, 0.002), (thick(5) + 0.006, 0.04), (thick(5) + 0.001, 0.042)], sides=32)
    rod('Galvanised', (0, -0.12, 4.94), (-0.10, -0.60, 5.12), 0.019, 10); box('Bin grey', (-0.14, -0.78, 5.14), (0.17, 0.42, 0.055)); box('Lamp face', (-0.14, -0.80, 5.109), (0.12, 0.32, 0.006)); cable([(0.02, -0.14, 7.3), (0.03, -0.15, 6.0), (0, -0.16, 5.0), (-0.08, -0.52, 5.11)], 0.007)
    WINDOWS['pole-foot'] = (0.15, 4.42); WINDOWS['pole-head'] = (4.42, 12.1)
    # The shop's own supply comes in at a little mast on its roof, down a pipe to the meter.
    on('mast', (-9.36, -4.72, 0)); rod('Galvanised', (0, 0, 4.3), (0, 0, 5.28), 0.024, 10); bent('Galvanised', [(0, 0, 5.28), (0.03, -0.02, 5.34), (0.08, -0.05, 5.32)], 0.024, 10); turned('Porcelain', (-0.05, -0.03, 5.08), [(0.022, 0), (0.034, 0.01), (0.022, 0.03), (0.034, 0.05), (0.022, 0.06)]); cable([(-0.05, -0.03, 5.1), (0.02, -0.12, 5.0), (0.08, -0.08, 5.18), (0.08, -0.05, 5.31)], 0.010)
    for z in (4.36, 4.66): box('Galvanised', (0, 0.03, z), (0.10, 0.04, 0.03))
    start = lines[0]['lv1']; wires.append(dict(ends=[start, (-9.41, -4.75, 5.1)], sag=0.28, r=0.012)); wires.append(dict(ends=[lines[0]['lv2'], (-9.41, -4.75, 5.08)], sag=0.33, r=0.009))
    json.dump(wires, open(f"{kit['OUT']}/wires.json", 'w'))

    # --- The road's edge is level, and drawn into the ground itself (draw-road-edge.py): only what grows there.
    high = 0.15                 # the pavement behind the kerb, which all of these stand on
    on('weeds')
    def tuft(at, size):
        """One plant of a scan's several, stood where it's wanted."""
        n_ = len(kit['placed']); prop('weed_plant_02', (0, 0, 0), dice(0, 360), size); made = kit['placed'][n_:]
        if not made: return
        kept = random.choice(made)
        for each in made:
            if each is not kept: kit['placed'].remove(each); bpy.data.objects.remove(each[1])
        o = kept[1]; p = np.array([(o.matrix_world @ v.co)[:] for v in o.data.vertices]); o.matrix_world = Matrix.Translation(Vector(at) - Vector(((p[:, 0].min() + p[:, 0].max()) / 2, (p[:, 1].min() + p[:, 1].max()) / 2, p[:, 2].min() + 0.01))) @ o.matrix_world
    for x, y, size in ((-9.14, -23.24, 1.5), (-9.55, -23.26, 1.3), (-9.40, -23.33, 1.0), (-9.05, -23.02, 1.4), (-10.9, -23.25, 0.8), (-7.82, -23.24, 0.8), (-21.05, -22.98, 0.9)): tuft((x, y, high), size)

    # --- Pipe guards either side of the pole, as in the photograph; the notice on its frame.
    def guard(x, y, w=0.95, h=0.80, r=0.14):
        curve = lambda cx, a0: [(cx + math.cos(math.radians(a0 + g * 11.25)) * r, y, high + h - r + math.sin(math.radians(a0 + g * 11.25)) * r) for g in range(9)]
        bent('Guard yellow', [(x + w / 2, y, high - 0.02)] + curve(x + w / 2 - r, 0) + curve(x - w / 2 + r, 90) + [(x - w / 2, y, high - 0.02)], 0.038, 16)
        for s in (-1, 1): turned('Pole concrete', (x + s * w / 2, y, high), [(0.085, -0.01), (0.075, 0.010), (0.045, 0.018)], sides=18)
    on('guards'); guard(-10.42, -23.2); guard(-8.28, -23.2)
    on('notice', (-7.15, -23.35, high), -6)
    for s in (-1, 1): rod('Galvanised old', (s * 0.285, -0.05, 0), (s * 0.285, 0.13, 1.30), 0.015, 8); rod('Galvanised old', (s * 0.285, 0.46, 0), (s * 0.285, 0.13, 1.30), 0.013, 8)
    for z, y in ((1.29, 0.125), (0.24, -0.02)): rod('Galvanised old', (-0.285, y, z), (0.285, y, z), 0.013, 8)
    panel('notice', 0, -0.035, 0.77, 0.54, 1.0, lean=0.14); add('Film', [(-0.30, -0.052, 0.22), (0.30, -0.052, 0.22), (0.30, 0.095, 1.31), (-0.30, 0.095, 1.31)], [(0, 1, 2, 3)])
    for x, y, a in ((-0.16, 0.10, 0.2), (0.17, 0.16, -0.3), (0.02, 0.02, 0.05)):       # sandbags on its feet
        c, s_ = math.cos(a), math.sin(a); points = []
        for j in range(9):
            for k in range(12): v, u = -math.pi / 2 + j / 8 * math.pi, k / 12 * math.tau; q = (math.cos(v) * math.cos(u) * 0.23, math.cos(v) * math.sin(u) * 0.13, 0.075 + math.sin(v) * 0.075 * (1 + 0.2 * math.sin(3 * u))); points.append((x + q[0] * c - q[1] * s_, y + q[0] * s_ + q[1] * c, max(0, q[2])))
        add('Sack', points, [(j * 12 + k, j * 12 + (k + 1) % 12, (j + 1) * 12 + (k + 1) % 12, (j + 1) * 12 + k) for j in range(8) for k in range(12)])

    # --- At the entrance: no parking across it.
    on('no parking', (-12.5, -23.0, high)); rod('Post white', (0, 0, -0.02), (0, 0, 2.86), 0.0303, 18); turned('Post white', (0, 0, 2.86), [(0.034, 0), (0.034, 0.02), (0.01, 0.035)])
    disc('nopark', 0, -0.050, 2.50, 0.30, v0=0.5); disc(None, 0, -0.046, 2.50, 0.304, 'Galvanised'); panel('nopark', 0, -0.050, 2.07, 0.42, 0.14, thick=0.003, u0=0.01, u1=0.99, v0=0.315, v1=0.48)
    for z in (2.62, 2.38, 2.07): box('Galvanised', (0, -0.030, z), (0.11, 0.035, 0.035))

    # --- The kerb: precast blocks 60 cm long, 17 wide, 18 high, their road side bevelled; laid by hand and
    # driven into since, so no two quite in line. Down to nothing where cars go in and out.
    from mathutils import noise
    n = Net('Kerb concrete'); split = n.new('ShaderNodeSeparateXYZ'); n.join(n.at, split.inputs[0])
    # Cast smooth and of a colour: the scans barely show but close to. A little darker where water splashes, low
    # down, and along the odd run from its top.
    out = n.mix(0.42, (*linear('a3a39e'), 1), n.even('concrete_wall_008', 1.9, 1.0, 0.25), 'MULTIPLY'); out = n.mix(0.30, out, n.even('brushed_concrete', 0.45, 1.0), 'MULTIPLY')
    soak = n.ramp(n.maths('MULTIPLY_ADD', n.grey(n.even('concrete_layers', 1.4, 1.0)), -0.030, split.outputs[2]), -0.030, 0.040, 1.0, 0.0)
    out = n.mix(n.maths('MULTIPLY', soak, 0.55), out, n.mix(1.0, out, (0.36, 0.37, 0.33, 1), 'MULTIPLY')); out = n.mix(n.maths('MULTIPLY', n.share('concrete_layers', 1.1, 0.14, 0.9, 7.0), 0.22), out, n.mix(1.0, out, (0.45, 0.44, 0.42, 1), 'MULTIPLY'))
    n.join(out, n.b.inputs['Base Color']); n.join(n.maths('SUBTRACT', 0.86, n.maths('MULTIPLY', soak, 0.35)), n.b.inputs['Roughness'])
    relief = n.new('ShaderNodeBump'); relief.inputs['Distance'].default_value = 0.0022; n.join(n.scan('brushed_concrete', 'disp', 0.45).outputs[0], relief.inputs['Height']); n.join(relief.outputs[0], n.b.inputs['Normal']); materials['Kerb concrete'] = n.m
    skin('Mortar', '6f6d67', 'concrete_layers', 0.3, 0.95, punch=1.1, much=0.4, dirt=0.3, runs=0)
    LOW, HIGH = 0.03, 0.18; KERB = -23.62; DIPS = ((-17.9, -13.1), (-6.05, 3.55))          # the ways in: for the lorry, and to the shop
    def kerb_top(x):
        for a, b_ in DIPS:
            if a - 1.21 < x < b_ + 1.21: return LOW + (HIGH - LOW) * max(0, min(1, max(a - x, x - b_) / 1.21))
        return HIGH
    PROFILE = ((0.000, 0.0), (0.002, 0.02), (0.005, 0.06), (0.008, 0.10), (0.012, 0.135), (0.018, 0.155), (0.030, 0.170), (0.045, 0.178), (0.065, 0.180), (0.100, 0.180), (0.140, 0.180), (0.158, 0.177), (0.167, 0.166), (0.170, 0.148), (0.171, 0.09), (0.172, 0.0))
    def block(x0, x1):
        long, slices = x1 - x0, 12; off, up, yaw = dice(-0.0015, 0.0015), dice(-0.0010, 0.0010), dice(-0.0015, 0.0015); own = dice(0, 90); rows = len(PROFILE); at = []
        for i in range(slices + 1):
            t = i / slices; x = x0 + long * t; end = min(t, 1 - t) * long; k = kerb_top(x) / HIGH
            for y, z in PROFILE:
                q = Vector((x * 9 + own, y * 30, z * 30)); rough = noise.noise(q) * 0.0004
                gone = max(0.0, noise.noise(Vector((x * 5.5 + own * 3, 7.0, 1.0))) - 0.52) * 0.030 * (1 if 0.12 < z and y < 0.05 else 0.0)       # knocks along its edge
                gone += max(0.0, 0.006 - end) * 0.7          # and its corners
                push = Vector((0, 0.085 - y, 0.07 - z)).normalized() * gone if z > 0 else Vector()
                at.append((x + (0.004 if i == 0 else -0.004 if i == slices else 0), KERB + y + off + yaw * (t - 0.5) * long + push.y - rough * (1 if y < 0.08 else -1), (z + rough + push.z) * (k if z > 0 else 1) + (up if z > 0.05 else 0)))
        faces = [(i * rows + j, (i + 1) * rows + j, (i + 1) * rows + j + 1, i * rows + j + 1) for i in range(slices) for j in range(rows - 1)]; faces += [tuple(range(rows)), tuple(slices * rows + j for j in range(rows))[::-1]]
        add('Kerb concrete', at, faces)
    for part, (left, right) in enumerate(((-29.0, -13.1), (-13.1, -0.5), (-0.5, 14.5))):
        on(f'kerb {part}'); x = left
        while x < right - 0.25:
            block(x, min(x + 0.5985, right)); k = kerb_top(x + 0.6); box('Mortar', (x + 0.6000, KERB + 0.090, k * 0.485), (0.006, 0.160, k * 0.96)); x += 0.6015
        for k in range(int((right - left) / 3.6)):      # reflectors, let into its top
            rx = left + 1.5 + k * 3.6 + dice(-0.1, 0.1)
            if kerb_top(rx) > 0.17: box('Galvanised old', (rx, KERB + 0.075, 0.190), (0.11, 0.085, 0.022)); box('Amber', (rx, KERB + 0.030, 0.191), (0.085, 0.006, 0.015))
        for k in range(int((right - left) * 0.25)):      # what's taken root behind it and in its joints
            rx = dice(left, right)
            if kerb_top(rx) > 0.1: prop('weed_plant_02', (rx, KERB + 0.20, high - 0.01), dice(0, 360), dice(0.14, 0.26))

    # --- The pavement it holds up: concrete flags, half a metre by a third, laid level to the kerb's top and
    # sinking with it to the ways in; a yellow line of raised studs to follow by foot or stick, as every one here
    # has; and an edging along its back, a step down to the car park.
    skin('Flags', '8f8d86', 'concrete_pavement', 1.6, 0.88, punch=1.15, much=0.65, deep=0.004, dirt=0.25, runs=0.0, keep=0.25); skin('Flags dark', '7d7b75', 'concrete_pavement', 1.6, 0.88, punch=1.15, much=0.65, deep=0.004, dirt=0.25, runs=0.0, keep=0.25)
    skin('Studs', 'c99a1c', 'brushed_concrete', 0.6, 0.75, punch=1.3, much=0.6, deep=0.002, dirt=0.35, runs=0.0); skin('Bedding', '3b3833', 'concrete_layers', 0.5, 1.0, punch=1.3, dirt=0.5, runs=0)
    FRONT, BACK, GUIDE = KERB + 0.175, -21.05, -22.93
    def flag(name, x0, x1, y0, y1, gap=0.004):
        lift = lambda x: kerb_top(x) - 0.028 + (0 if name == 'Studs' else dice(-0.0012, 0.0012)); a, b_ = x0 + gap, x1 - gap; c, d = y0 + gap, y1 - gap; za, zb = lift(a), lift(b_); e = 0.004
        add(name, [(a, c, za - e), (b_, c, zb - e), (b_, d, zb - e), (a, d, za - e), (a + e, c + e, za), (b_ - e, c + e, zb), (b_ - e, d - e, zb), (a + e, d - e, za), (a, c, za - 0.03), (b_, c, zb - 0.03)], [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (8, 9, 1, 0)])
        return za, zb
    for part, (left, right) in enumerate(((-29.0, -17.9), (-13.1, -6.05), (3.55, 14.5))):
        on(f'walk {part}'); rows_ = [FRONT + (GUIDE - 0.15 - FRONT) * k for k in (0, 1)]; y = GUIDE + 0.15
        while y < BACK - 0.20: rows_.append(y); y += 0.30
        bands = [(FRONT, GUIDE - 0.15)] + [(q, q + 0.30) for q in rows_[2:]]
        n_x = int((right - left) / 0.30)
        for r_, (y0, y1) in enumerate(bands):
            x = left - (0.30 if r_ % 2 else 0)
            while x < right:
                a, b_ = max(left, x), min(right, x + 0.60)
                if b_ - a > 0.05: flag('Flags dark' if random.random() < 0.22 else 'Flags', a, b_, y0, y1)
                x += 0.60
        for k in range(n_x):            # thirty by thirty, four bars to each
            x = left + k * 0.30; za, zb = flag('Studs', x, x + 0.30, GUIDE - 0.15, GUIDE + 0.15, 0.003)
            for q in range(4): yy = GUIDE - 0.105 + q * 0.070; add('Studs', [(x + 0.015, yy - 0.014, za), (x + 0.285, yy - 0.014, zb), (x + 0.285, yy + 0.014, zb), (x + 0.015, yy + 0.014, za), (x + 0.020, yy - 0.008, za + 0.005), (x + 0.280, yy - 0.008, zb + 0.005), (x + 0.280, yy + 0.008, zb + 0.005), (x + 0.020, yy + 0.008, za + 0.005)], [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
        for k in range(int((right - left) / 0.6)):      # the back edging, and what they all lie on
            x = left + k * 0.6; a, b_ = kerb_top(x + 0.003), kerb_top(x + 0.597)
            add('Kerb concrete', [(x + 0.003, BACK, 0), (x + 0.597, BACK, 0), (x + 0.597, BACK + 0.10, 0), (x + 0.003, BACK + 0.10, 0), (x + 0.003, BACK, a - 0.02), (x + 0.597, BACK, b_ - 0.02), (x + 0.597, BACK + 0.10, b_ - 0.02), (x + 0.003, BACK + 0.10, a - 0.02)], [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
            add('Bedding', [(x, FRONT - 0.01, a - 0.036), (x + 0.6, FRONT - 0.01, b_ - 0.036), (x + 0.6, BACK + 0.01, b_ - 0.036), (x, BACK + 0.01, a - 0.036)], [(0, 1, 2, 3)])

    # --- A guard rail, as along any road here: three pipes on posts, white, rust coming through.
    skin('Rail white', 'dedcd3', 'green_metal_rust', 0.42, 0.45, punch=1.5, much=0.85, deep=0.003, chips=0.85, dirt=0.55, runs=0.65)
    def railing(x0, x1, y=KERB + 0.42):
        count = max(1, round((x1 - x0) / 1.5)); posts = [x0 + (x1 - x0) * k / count for k in range(count + 1)]
        for px in posts:
            tip = dice(-0.008, 0.008); rod('Rail white', (px, y, -0.02), (px + tip, y, 0.82), 0.0572, 20); turned('Rail white', (px + tip, y, 0.82), [(0.0585, 0), (0.054, 0.012), (0.030, 0.024), (0.0, 0.028)], sides=20); turned('Pole concrete', (px, y, 0), [(0.13, -0.01), (0.12, 0.012), (0.06, 0.020)], sides=20)
            for z in (0.30, 0.52, 0.74): box('Galvanised old', (px, y - 0.062, z), (0.07, 0.02, 0.075)); rod('Galvanised old', (px, y - 0.115, z), (px, y - 0.120, z), 0.012, 6)
        for z in (0.30, 0.52, 0.74):
            bent('Rail white', [(x0 - 0.22 + (x1 - x0 + 0.44) * k / 24, y - 0.088 + noise.noise(Vector((k * 0.6 + x0, z * 9, 0))) * 0.012, z + noise.noise(Vector((k * 0.5, z * 9, x0))) * 0.006) for k in range(25)], 0.0243, 14)
            for px in (x0 - 0.22, x1 + 0.22): turned('Rail white', (px, y - 0.088, z), [(0.0, -0.012), (0.018, -0.008), (0.0255, 0), (0.0255, 0.01)] if px < x0 else [(0.0255, -0.01), (0.0255, 0), (0.018, 0.008), (0.0, 0.012)], 'x', 14)
    on('rail left', (0, 0, high)); railing(-20.75, -19.35); on('rail right', (0, 0, high)); railing(5.0, 13.4)

    # --- Low hedges behind it: a scanned shrub set close, and clipped, everything past the shears' line gone.
    def hedges():
        on('hedges'); first = len(kit['placed']); prop('shrub_04', (0, 0, -50)); shrubs = [o for _, o in kit['placed'][first:]]
        plain('Hedge heart', '0b1008', 1.0)
        skin('Earth bed', '3a3128', 'concrete_layers', 0.5, 1.0, punch=1.8, much=0.9, deep=0.03, dirt=0.6, runs=0)
        shapes = []
        for o in shrubs:
            me = o.data; me.calc_loop_triangles(); v = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3); f = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', f); l = np.empty_like(f); me.loop_triangles.foreach_get('loops', l)
            uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv); home = o.matrix_world.to_3x3().to_4x4(); w = v @ np.array(home.to_3x3()).T
            shapes.append((v, f.reshape(-1, 3), uv.reshape(-1, 2)[l].reshape(-1, 3, 2), home, -(home.inverted() @ Vector((*w[:, :2].mean(0), w[:, 2].min())))))
        def hedge(name, x0, x1, y, deep_, tall, times=1):
            on(name); whole = x1; x1 = x0 + (x1 - x0) / times; mid, half = Vector(((x0 + x1) / 2, y, tall / 2 + 0.02)), Vector(((x1 - x0) / 2, deep_ / 2, tall / 2)); r = 0.11
            corners, faces, flat, first_ = [], [], [], 0; low_, high_ = np.array(mid - half) - 0.03, np.array(mid + half) + 0.03
            for k in range(int((x1 - x0) * deep_ * 105)):
                v, f, uv, home, foot = random.choice(shapes); put = Matrix.Translation((dice(x0, x1), y + dice(-0.5, 0.5) * deep_, dice(-0.05, 0.92) * tall - 0.12)) @ Matrix.Rotation(dice(0, math.tau), 4, 'Z') @ Matrix.Rotation(dice(-0.6, 0.6), 4, 'X') @ Matrix.Scale(dice(0.8, 1.15), 4) @ home @ Matrix.Translation(foot); m = np.array(put)
                at = v @ m[:3, :3].T + m[:3, 3]; c = at[f].mean(1); away = np.abs(c - np.array(mid)) - np.array(half) + r; past = np.hypot.reduce(np.maximum(away, 0), axis=1) + np.minimum(away.max(1), 0) - r
                near = np.flatnonzero((past > -0.17) & (past < 0.045)); kept = [j for j in near if past[j] + 0.022 * noise.noise(Vector(c[j] * 5.0)) + 0.012 * noise.noise(Vector(c[j] * 17.0)) < 0.004 + 0.02 * random.random() ** 6]
                corners.append(at[f[kept]].reshape(-1, 3)); flat.append(uv[kept].reshape(-1, 2)); first_ += len(kept)
            me = bpy.data.meshes.new(name); at = np.concatenate(corners); me.from_pydata(at.tolist(), [], np.arange(len(at)).reshape(-1, 3).tolist()); me.uv_layers.new().data.foreach_set('uv', np.concatenate(flat).astype(np.float32).ravel()); me.materials.append(shrubs[0].data.materials[0]); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); kit['placed'].append((kit['layer'], o))
            for k in range(1, times):        # the same length again, turned about
                c = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(c); kit['placed'].append((kit['layer'], c)); centre = mid + Vector(((x1 - x0) * k, 0, 0)); c.matrix_world = Matrix.Translation(centre) @ Matrix.Rotation(math.pi * (k % 2), 4, 'Z') @ Matrix.Translation(-mid)
            print('HEDGE', name, len(me.polygons), flush=True); hulls[name] = hull(name, x0, whole, y, deep_, tall, r)
            centre = (x0 + whole) / 2; box('Hedge heart', (centre, y, tall * 0.45), (whole - x0 - 0.30, deep_ - 0.30, tall * 0.62)); box('Earth bed', (centre, y, 0.012), (whole - x0 + 0.06, deep_ + 0.06, 0.03))
        hedge('hedge left', -20.6, -18.75, -22.72, 0.62, 0.66); hedge('hedge sign', -12.15, -11.15, -22.70, 0.50, 0.50); hedge('hedge right', 5.4, 13.2, -22.62, 0.66, 0.58, 4)
        for o in shrubs: kit['placed'][:] = [q for q in kit['placed'] if q[1] is not o]; bpy.data.objects.remove(o)
    if not only or 'shade' in only or any('hedge' in name for name in only): hedges()         # slow: only when they're wanted

    # --- A bin by the bus stop.
    on('stop bin'); prop('metal_trash_can', (-20.0, -22.25, high), 8, 0.92)

    # --- Where one waits for the bus to the lake, across from the mountain: after the shelters by country roads.
    on('bus stop', (-23.25, -22.0, high), 3)
    def bill(x, y, z, w, h, u0, v0, u1, v1): add('Bus sign', [(x - w / 2, y, z - h / 2), (x + w / 2, y, z - h / 2), (x + w / 2, y, z + h / 2), (x - w / 2, y, z + h / 2)], [(0, 1, 2, 3)], [(a / 1024, 1 - b / 1024) for a, b in ((u0, v1), (u1, v1), (u1, v0), (u0, v0))])
    wide, deep_, tall = 2.5, 1.25, 2.22
    box('Kerbstone', (0, 0, 0.03), (wide + 0.3, deep_ + 0.3, 0.06))
    for sx in (-1, 1):
        for y, h in ((-deep_ / 2, tall + 0.10), (deep_ / 2, tall - 0.06)): box('Shelter green', (sx * wide / 2, y, h / 2), (0.07, 0.07, h))
        for z in (0.32, 1.15, 1.98): box('Shelter green', (sx * wide / 2, 0, z), (0.04, deep_, 0.04))
        box('Shelter pane', (sx * wide / 2, 0, 1.15), (0.008, deep_ - 0.06, 1.62))
    for z in (0.32, 1.15, 1.98): box('Shelter green', (0, deep_ / 2, z), (wide, 0.04, 0.04))
    for x in (-wide / 6, wide / 6): box('Shelter green', (x, deep_ / 2, 1.12), (0.04, 0.04, 2.1))
    box('Shelter pane', (0, deep_ / 2, 1.15), (wide - 0.06, 0.008, 1.62))
    # The roof, falling a little to the back, on its two rails; the name along its front.
    lift = lambda y: tall + 0.10 - (y + 0.8) * 0.10; ribs = 40
    for k in range(ribs):
        a, b_ = (-1.42 + 2.84 * q / ribs for q in (k, k + 1)); e, f = (0.018 if q % 2 else 0.0 for q in (k, k + 1))
        add('Shelter roof', [(a, -0.86, lift(-0.86) + e), (b_, -0.86, lift(-0.86) + f), (b_, 0.78, lift(0.78) + f), (a, 0.78, lift(0.78) + e)], [(0, 1, 2, 3)])
    for y in (-0.62, 0.62): box('Shelter green', (0, y, lift(y) - 0.05), (2.7, 0.05, 0.08))
    box('Shelter green', (0, -0.84, tall + 0.10), (2.84, 0.035, 0.36)); bill(0, -0.862, tall + 0.10, 2.78, 0.31, 0, 0, 1024, 140)
    box('Lamp face', (0, -0.15, lift(-0.15) - 0.06), (0.9, 0.05, 0.03)); box('Post white', (0, -0.15, lift(-0.15) - 0.03), (1.0, 0.10, 0.04))
    # A bench of three planks and a back; what's pinned up over it.
    for y, off, warp in ((0.15, 0.012, 0.004), (0.30, -0.018, -0.003), (0.45, 0.006, 0.006)): box('Bench wood', (-0.12 + off, y, 0.45 + warp), (1.9, 0.128, 0.035), warp * 1.6)
    for z, off in ((0.65, -0.010), (0.80, 0.014)): box('Bench wood', (-0.12 + off, 0.53, z), (1.9, 0.03, 0.115))
    for x in (-0.90, -0.12, 0.66):
        for y in (0.15, 0.30, 0.45): rod('Galvanised old', (x, y, 0.465), (x, y, 0.476), 0.012, 8)
        for z in (0.65, 0.80): rod('Galvanised old', (x, 0.51, z), (x, 0.518, z), 0.012, 8)
    for x in (-0.90, -0.12, 0.66): box('Shelter green', (x, 0.30, 0.22), (0.05, 0.40, 0.44))
    bill(-0.62, deep_ / 2 - 0.03, 1.46, 0.42, 0.60, 760, 160, 1024, 540); bill(0.10, deep_ / 2 - 0.03, 1.44, 0.34, 0.61, 440, 160, 740, 700)
    # Its post: the round head, its timetable, a foot of concrete.
    px, py = 1.78, -0.42
    turned('Kerbstone', (px, py, 0), [(0.24, 0), (0.24, 0.05), (0.13, 0.24), (0.05, 0.27)]); rod('Post white', (px, py, 0.2), (px, py, 2.30), 0.026, 14)
    head = [(math.cos(k / 40 * math.tau), math.sin(k / 40 * math.tau)) for k in range(40)]
    add('Bus sign', [(px + c * 0.25, py - 0.045, 2.24 + s * 0.25) for c, s in head], [tuple(range(40))], [((210 + c * 187) / 1024, 1 - (370 - s * 187) / 1024) for c, s in head]); turned('Galvanised', (px, py - 0.04, 2.24), [(0.253, 0), (0.253, 0.02), (0.0, 0.02)], 'y', 40)
    box('Post white', (px, py - 0.035, 1.42), (0.40, 0.02, 0.66)); bill(px, py - 0.048, 1.42, 0.36, 0.62, 440, 160, 740, 700)

    # --- Cars.
    def shell(m, color, wear, metal=0.2):
        """Car paint: clear over colour, dulled in patches, dusty up from the sills."""
        t = m.node_tree; b = t.nodes['Principled BSDF']; n = Net.__new__(Net); n.m, n.t, n.b = m, t, b; n.at = n.new('ShaderNodeNewGeometry').outputs['Position']
        socket = b.inputs['Base Color']; base = color and (*linear(color), 1) or (socket.links[0].from_socket if socket.links else tuple(socket.default_value))
        split = n.new('ShaderNodeSeparateXYZ'); n.join(n.at, split.inputs[0]); patchy = n.grey(n.even('brushed_concrete', 1.7, 1.6))
        low = n.maths('MULTIPLY_ADD', patchy, -0.45, split.outputs[2]); dust = n.ramp(low, -0.35, 0.75, wear, wear * 0.13)
        n.join(weather(n, n.mix(dust, base, (0.095, 0.080, 0.064, 1)), 0.5, 0), socket)
        if color: b.inputs['Metallic'].default_value = metal; b.inputs['Coat Weight'].default_value = 0.8; b.inputs['Coat Roughness'].default_value = 0.05
        if color or not b.inputs['Roughness'].links: n.join(n.ramp(n.maths('ADD', n.scan('green_metal_rust', 'rough', 1.1).outputs[0], dust), 0.2, 1.6, 0.18, 0.75), b.inputs['Roughness'])
    def glass(m):
        b = m.node_tree.nodes['Principled BSDF']
        for k, v in (('Base Color', (0.006, 0.008, 0.009, 1)), ('Alpha', 0.76), ('Metallic', 0.0), ('Roughness', 0.03)):
            for l in list(b.inputs[k].links): m.node_tree.links.remove(l)
            b.inputs[k].default_value = v
    def lit(m):
        """A scan, its colours already in it."""
        t = m.node_tree; image = next(n for n in t.nodes if n.type == 'TEX_IMAGE').image; t.nodes.clear(); i = t.nodes.new('ShaderNodeTexImage'); i.image = image; b = t.nodes.new('ShaderNodeBsdfPrincipled'); b.name = 'Principled BSDF'
        t.links.new(b.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs[0]); t.links.new(i.outputs[0], b.inputs['Base Color'])
        tone = t.nodes.new('ShaderNodeRGBToBW'); t.links.new(i.outputs[0], tone.inputs[0]); dark = t.nodes.new('ShaderNodeMapRange'); dark.inputs[1].default_value = 0.02; dark.inputs[2].default_value = 0.12; dark.inputs[3].default_value = 0.12; dark.inputs[4].default_value = 0.5; t.links.new(tone.outputs[0], dark.inputs[0]); t.links.new(dark.outputs[0], b.inputs['Roughness'])
        relief = t.nodes.new('ShaderNodeBump'); relief.inputs['Distance'].default_value = 0.004; t.links.new(tone.outputs[0], relief.inputs['Height']); t.links.new(relief.outputs[0], b.inputs['Normal'])
    def car(file, name, at, face, length, front, dress, plate=None, plate_at=0.44, measure=None, drop=None, cut=0.0):
        """`front`: the way the file has it facing, in degrees from -y, as `face` is (0: to the road)."""
        if only and name not in only and 'shade' not in only: return
        before = set(bpy.data.objects); known = set(bpy.data.materials)
        bpy.ops.import_scene.gltf(filepath=f'{cars}/{file}.glb'); bpy.context.view_layer.update(); made = []
        for o in set(bpy.data.objects) - before:
            if o.type == 'MESH' and not (drop and drop(o)): data = o.data.copy(); data.transform(o.matrix_world); made.append((o.name, data))
        for o in set(bpy.data.objects) - before: bpy.data.objects.remove(o)
        spin = Matrix.Rotation(math.radians(-front), 4, 'Z')
        for _, data in made: data.transform(spin)
        def bounds(which): p = np.concatenate([np.array([v.co[:] for v in d.vertices]) for q, d in made if which is None or which in d.materials[0].name]); return p.min(0), p.max(0)
        if cut:         # the ground it was scanned on
            import bmesh
            low, high_ = bounds(None)
            for _, data in made: bm = bmesh.new(); bm.from_mesh(data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < low[2] + cut * (high_[2] - low[2])], context='VERTS'); bm.to_mesh(data); bm.free()
        low, high_ = bounds(measure); foot = bounds(None)[0][2]; s = length / (high_[1] - low[1])
        put = Matrix.Translation(at) @ Matrix.Rotation(math.radians(face), 4, 'Z') @ Matrix.Scale(s, 4) @ Matrix.Translation((-(low[0] + high_[0]) / 2, -(low[1] + high_[1]) / 2, -foot))
        for m in set(bpy.data.materials) - known: dress(m)
        for q, data in made:
            new = dress(q)
            if new: data.materials.clear(); data.materials.append(materials[new])
            data.transform(put); o = bpy.data.objects.new(f'{name} {file}', data); scene.collection.objects.link(o); kit['placed'].append((name, o))
        if plate is not None:
            on(name, at, face); y = -length / 2 - 0.012; v = 0.75 - 0.25 * plate; box('Trim', (0, y + 0.012, plate_at), (0.58 if file == 'fit' else 0.36, 0.016, 0.19)); panel('plates', 0, y, plate_at, 0.33, 0.165, v0=v, v1=v + 0.25)
    def carry(m):
        if isinstance(m, str): return None
        if m.name.startswith('S_Boya'): shell(m, 'dfe0dc', 0.55, 0.0)
        elif 'Material_326' in m.name: glass(m)
        elif 'Principled BSDF' in m.node_tree.nodes: shell(m, None, 0.5)
    def swift(m):
        if isinstance(m, str): return None
        if 'Pearl' in m.name: shell(m, '9ba1a6', 0.35, 0.6)
        elif 'PARTS_GLASS' in m.name: glass(m)
        elif 'WHEEL_BLACK_MAT' in m.name: m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.05, 0.05, 0.055, 1)
        elif 'CHROME' in m.name: q = m.node_tree.nodes['Principled BSDF']; q.inputs['Base Color'].default_value = (0.42, 0.43, 0.44, 1); q.inputs['Metallic'].default_value = 1.0; q.inputs['Roughness'].default_value = 0.22
        elif 'BLACKPLASTIC' in m.name: shell(m, None, 0.4)
    def fit(m):
        if isinstance(m, str): return None
        t = m.node_tree; b = t.nodes['Principled BSDF']; source = b.inputs['Base Color'].links[0].from_socket; hue = t.nodes.new('ShaderNodeSeparateColor'); hue.mode = 'HSV'; t.links.new(source, hue.inputs[0])
        n = Net.__new__(Net); n.m, n.t, n.b = m, t, b; blue = n.maths('MULTIPLY', n.ramp(hue.outputs[1], 0.45, 0.75), n.maths('COMPARE', hue.outputs[0], 0.645, 0.06)); t.links.new(n.mix(blue, source, (*linear('1b2836'), 1)), b.inputs['Base Color']); shell(m, None, 0.4)
        for l in list(b.inputs['Specular Tint'].links): t.links.remove(l)      # its shine was blue as well
        b.inputs['Specular Tint'].default_value = (1, 1, 1, 1); b.inputs['IOR'].default_value = 1.45; b.inputs['Specular IOR Level'].default_value = 0.5; b.inputs['Metallic'].default_value = 0.0; b.inputs['Coat Weight'].default_value = 0.8; b.inputs['Coat Roughness'].default_value = 0.06
    paint = bpy.data.materials.new('Cab paint'); paint.use_nodes = True; shell(paint, 'e2e2dd', 0.22, 0.0); materials['Cab paint'] = paint
    CANTER = {2: 'Trim', 3: 'Wheel white', 4: 'Post white', 5: 'Rubber', 6: 'Trim', 7: 'Chassis', 8: 'Cab paint', 9: 'Amber', 10: 'Wheel white', 11: 'Cab lining', 12: 'Cab lining', 13: 'Cab lining', 14: 'Aluminium'}
    def canter(m): return CANTER.get(int(m.split('_')[1].split('.')[0])) if isinstance(m, str) else None
    def jimny(m):
        if not isinstance(m, str): lit(m)
    car('carry', 'van', (-14.72, -11.2, 0), 2.5, 3.195, -45.5, carry, 0, 0.50, measure='S_Boya', drop=lambda o: o.data.materials[0].name.startswith(('Zemin', 'Signal')))
    car('fit', 'hatch', (-7.42, -11.5, 0), -2.0, 3.9, 180, fit, 1, 0.42)
    car('swift', 'swift', (3.58, -11.45, 0), 2.0, 3.855, 0, swift, 2, 0.42)
    car('jimny', 'jimny', (-30.2, -3.0, 0), -3.0, 3.295, -90, jimny, cut=0.055)
    lorry, faced = (-22.3, -4.7, 0), -85.0
    car('canter', 'lorry', lorry, faced, 7.42, 90, canter)
    # Its windows and lamps, which the model leaves open or plain, and the haulier's name: in the lorry's own measure, x to its front.
    kit['layer'] = 'lorry'; kit['turned'] = Matrix.Translation(lorry) @ Matrix.Rotation(math.radians(faced - 90), 4, 'Z') @ Matrix.Translation((-0.01, 1.195, 0.03))
    pane = ((1.96, 1.57), (2.72, 1.57), (2.92, 1.37), (3.15, 1.37), (3.15, 1.68), (2.83, 2.18), (1.96, 2.19))
    for s in (-1, 1): add('Window', [(x, -1.15 + s * (0.985 - 0.2 * (z - 1.5)), z) for x, z in pane], [tuple(range(7))])
    add('Window', [(3.31, -2.06, 1.57), (3.31, -0.24, 1.57), (2.89, -0.33, 2.26), (2.89, -1.96, 2.26)], [(0, 1, 2, 3)])
    for y in (-2.02, -1.86, -0.44, -0.28): rod('Lens', (3.42, y, 0.80), (3.475, y, 0.80), 0.068, 18)
    for s in (0, 1):
        y, e = (-2.335, -1) if not s else (0.035, 1); a, b_ = (-3.1, 0.9) if not s else (0.9, -3.1); add('Haulier', [(a, y, 1.15), (b_, y, 1.15), (b_, y, 2.75), (a, y, 2.75)], [(0, 1, 2, 3)], CORNERS)
    # --- What it's brought: on a trolley between it and the shop.
    on('delivery'); prop('hand_truck', (-17.55, -4.75, 0), 200, 1.0)
    for x, y, kinds in ((-18.05, -5.0, ('plastic_crate_01', 'plastic_crate_02', 'plastic_crate_01', 'plastic_crate_03')), (-17.4, -5.2, ('plastic_crate_02', 'plastic_crate_02'))):
        for k, kind in enumerate(kinds): prop(kind, (x, y, 0.02 + k * 0.29), dice(-6, 6), 1.1)

    # --- By the drinks machines: bins for the empties, the post box, bicycles in a row.
    on('bins')
    for x, color in ((-13.02, 'Bin blue'), (-13.52, 'Bin grey')):
        box(color, (x, -4.35, 0.47), (0.46, 0.44, 0.90)); box('Trim', (x, -4.35, 0.93), (0.48, 0.46, 0.03)); box('Trim', (x, -4.35, 0.02), (0.42, 0.40, 0.04)); panel('bins', x, -4.573, 0.48, 0.44, 0.86)
    on('post box', (-15.75, -5.4, 0), 5)
    box('Post box red', (0, 0, 1.00), (0.50, 0.40, 0.88)); box('Post box red', (0, -0.01, 1.455), (0.54, 0.46, 0.05)); box('Post box red', (0, 0, 0.30), (0.17, 0.15, 0.56)); box('Kerbstone', (0, 0, 0.02), (0.44, 0.40, 0.05)); panel('post', 0, -0.202, 1.00, 0.485, 0.86)
    def bicycle(x, y, face, color, lean):
        keep = kit['turned']; kit['turned'] = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.radians(face), 4, 'Z') @ Matrix.Rotation(math.radians(lean), 4, 'X')
        r = 0.325; hub = r + 0.012
        for wx in (-0.55, 0.55):
            ring = [(wx + math.cos(k / 28 * math.tau) * r, 0, hub + math.sin(k / 28 * math.tau) * r) for k in range(29)]
            bent('Rubber', ring, 0.019, 7); bent('Bike silver', [Vector((wx, 0, hub)).lerp(Vector(p), 0.93) for p in ring], 0.009, 5); turned('Bike silver', (wx, -0.05, hub), [(0.012, 0), (0.024, 0.01), (0.024, 0.09), (0.012, 0.10)], 'y', 10)
            for k in range(28): rod('Bike silver', (wx, 0.02 * (-1) ** k, hub), ring[k], 0.0016, 3)
            for g in range(13): a, b_ = (math.radians(12 + (g + h) * 12) for h in (0, 1)); add('Bike silver', [(wx + math.cos(q) * 0.365, e, hub + math.sin(q) * 0.365) for q in (a, b_) for e in (-0.024, 0.024)], [(0, 1, 3, 2)])
        seat, crank, head = (-0.24, 0, 0.74), (-0.08, 0, 0.29), (0.37, 0, 0.86)
        for a, b_, w in ((seat, crank, 0.016), ((0.40, 0, 0.60), (0.16, 0, 0.36), 0.021), ((0.16, 0, 0.36), crank, 0.021), ((-0.55, 0, hub), crank, 0.011), ((-0.55, 0, hub), (-0.21, 0, 0.66), 0.010), ((0.55, 0, hub), (0.43, 0, 0.62), 0.013), ((0.43, 0, 0.62), head, 0.018)): rod(color, a, b_, w, 8)
        rod('Bike silver', head, (0.33, 0, 1.0), 0.012, 8); cable([(0.06, -0.26, 1.0), (0.22, -0.25, 1.03), (0.32, -0.10, 1.01), (0.33, 0, 1.0), (0.32, 0.10, 1.01), (0.22, 0.25, 1.03), (0.06, 0.26, 1.0)], 0.011, 'Bike silver', 5)
        for s in (-1, 1): rod('Rubber', (0.06, s * 0.26, 1.0), (0.17, s * 0.255, 1.02), 0.016, 8)
        turned('Rubber', (-0.42, 0, 0.86), [(0.02, 0), (0.095, 0.05), (0.088, 0.13), (0.04, 0.24), (0.02, 0.27)], 'x', 12); rod('Bike silver', seat, (-0.27, 0, 0.84), 0.012, 8); turned('Bike silver', (-0.08, -0.035, 0.29), [(0.092, 0), (0.092, 0.004)], 'y', 24)
        add(color, [(-0.55, -0.05, hub - 0.04), (-0.05, -0.05, 0.24), (0.02, -0.05, 0.30), (-0.05, -0.05, 0.36), (-0.55, -0.05, hub + 0.04)], [(0, 1, 2, 3, 4)])       # chain case
        for s, p in ((-1, -0.17), (1, 0.17)): rod('Bike silver', (-0.08, 0, 0.29), (-0.08 + p * 0.5, s * 0.07, 0.29 - p * 0.9), 0.009, 6); box('Rubber', (-0.08 + p * 0.5, s * 0.11, 0.29 - p * 0.9), (0.09, 0.07, 0.02))
        for a in (-0.055, 0.055): rod('Bike silver', (-0.78, a, 0.735), (-0.30, a, 0.735), 0.006, 5)
        for q in range(5): rod('Bike silver', (-0.76 + q * 0.11, -0.055, 0.735), (-0.76 + q * 0.11, 0.055, 0.735), 0.004, 4)
        box('Red lens', (-0.90, 0, 0.55), (0.02, 0.05, 0.04)); turned('Bike silver', (0.52, 0.03, 0.74), [(0.02, 0), (0.035, 0.05), (0.035, 0.07)], 'x', 12)
        for k in range(7):          # the basket
            z = 0.80 + k * 0.040; g = 0.13 + k * 0.006; x0, x1 = 0.44, 0.74 + k * 0.006
            bent('Bike silver', [(x0, -g, z), (x1, -g, z), (x1, g, z), (x0, g, z), (x0, -g, z)], 0.003 if k < 6 else 0.006, 4)
        for q in range(9):
            for s in (-1, 1): rod('Bike silver', (0.44 + q * 0.0375, s * 0.13, 0.80), (0.44 + q * 0.0375, s * 0.166, 1.04), 0.0025, 3)
            rod('Bike silver', (0.74, -0.13 + q * 0.0325, 0.80), (0.776, -0.166 + q * 0.0415, 1.04), 0.0025, 3)
        for s in (-1, 1): rod('Bike silver', (-0.55, s * 0.06, hub), (-0.72, s * 0.13, 0.02), 0.008, 6)
        rod('Bike silver', (-0.72, -0.13, 0.02), (-0.72, 0.13, 0.02), 0.008, 6); kit['turned'] = keep
    on('bicycles')
    for x, y, face, color, lean in ((-14.85, -5.6, 68, 'Bike green', 3), (-14.35, -5.7, 66, 'Bike silver', 4), (-13.9, -5.5, 71, 'Bike red', 7)): bicycle(x, y, face, color, lean)

    # --- Cones with a bar between: one bay kept for deliveries, one month's bay not yet taken.
    def traffic_cone(x, y):
        turned('Rubber', (x, y, 0), [(0.20, 0), (0.20, 0.025), (0.16, 0.035)], sides=8); turned('Rubber', (x, y, 0.03), [(0.17, 0), (0.18, 0.02), (0.17, 0.05), (0.13, 0.055)], sides=20)
        turned('Cone red', (x, y, 0.03), [(0.135, 0), (0.104, 0.18)], sides=28); turned('Cone white', (x, y, 0.21), [(0.105, 0), (0.081, 0.13)], sides=28); turned('Cone red', (x, y, 0.34), [(0.0805, 0), (0.063, 0.10)], sides=28); turned('Cone white', (x, y, 0.44), [(0.0635, 0), (0.048, 0.085)], sides=28); turned('Cone red', (x, y, 0.525), [(0.0475, 0), (0.026, 0.16), (0.018, 0.175)], sides=28)
    def barrier(x0, x1, y):
        traffic_cone(x0, y); traffic_cone(x1, y); n_ = 10
        for k in range(n_): a, b_ = (x0 + (x1 - x0) * (k + e) / n_ for e in (0, 1)); rod('Trim' if k % 2 else 'Guard yellow', (a, y, 0.66), (b_, y, 0.66), 0.017, 10)
        for x in (x0, x1): turned('Guard yellow', (x, y, 0.645), [(0.030, 0), (0.048, 0), (0.048, 0.03), (0.030, 0.03)], sides=16)
    on('cone bay'); barrier(-13.0, -11.25, -13.6)
    on('parking', (-33.1, 0.6, 0), 6)
    for s in (-1, 1): rod('Post white', (s * 0.5, 0, 0), (s * 0.5, 0, 2.7), 0.03, 14)
    box('Post white', (0, 0.0, 1.78), (1.22, 0.03, 1.84)); panel('parking', 0, -0.02, 1.78, 1.18, 1.80)
    on('stops')
    for x in (-30.95, -29.45, -28.35, -26.85): box('Kerbstone', (x, -0.75, 0.055), (0.60, 0.15, 0.11))
    on('front stops')
    for middle in (-14.72, -12.1, -7.42, -4.8, 3.58, 6.15):
        for s in (-1, 1): box('Kerbstone', (middle + s * 0.62 + dice(-.03, .03), -9.35 + dice(-.03, .03), 0.055), (0.60, 0.15, 0.11), dice(-.03, .03))

    kit['turned'] = Matrix(); objects.update(kit['assemble']()); objects.pop('nothing', None)
    for name in ('wall', 'lot'): others[name] = objects.pop(name)
    for each in objects.values():
        for o in each:
            if o.data.materials and o.data.materials[0].name in materials: o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(36))

    # --- The shop, for its light, its reflection and its shadow; and the man.
    before = set(bpy.data.objects); known = set(bpy.data.materials)
    bpy.ops.import_scene.gltf(filepath=f'{bake}/store-dusk.glb'); others['store'] = [o for o in set(bpy.data.objects) - before if o.type == 'MESH']
    for o in list(others['store']):
        if o.data.materials[0].name.startswith(('Pole ', 'Wire')): others['store'].remove(o); bpy.data.objects.remove(o)      # the old poles
    for o in others['store']:           # its old wheel stops, since moved
        if not o.data.materials[0].name.startswith('Kerb'): continue
        import bmesh
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if -9.8 < (o.matrix_world @ v.co).y < -9.0 and (o.matrix_world @ v.co).z < 0.3], context='VERTS'); bm.to_mesh(o.data); bm.free()
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{os.path.dirname(bake)}/rider.glb'); others['rider'] = [o for o in set(bpy.data.objects) - before if o.type == 'MESH']
    unit = 0.98618 / (9.49000072479248 + 9.573999404907227) * 13; size = 1.18 / unit
    for o in others['rider']: o.data.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix.Translation((-3.55, -19.0, 0.4893 * size)) @ Matrix.Rotation(math.radians(-70.125 - 1.146), 4, 'Z') @ Matrix.Scale(size, 4)
    fresh = set(bpy.data.materials) - known; much = 2.9       # pack-lawson-dusk.mjs's LAMPS over its SKY, near enough
    for start, color, strength in (('Fluorescent diffusers', (1.0, 0.93, 0.83), 7.0), ('Lightbox opal white', (0.93, 0.97, 1.0), 2.2), ('LAWSON cyan', (0.02, 0.32, 0.85), 1.1), ('LAWSON reference', (0.9, 0.96, 1.0), 1.6), ('Machine light', (0.85, 0.93, 1.0), 5.0)):
        for m in fresh:
            if not m.name.startswith(start): continue
            b = m.node_tree.nodes['Principled BSDF']
            for l in list(b.inputs['Emission Color'].links): m.node_tree.links.remove(l)
            b.inputs['Emission Color'].default_value = (*color, 1); b.inputs['Emission Strength'].default_value = strength * much
    for m in fresh:
        tone = 0.86 if m.name.startswith('Blue tinted') else 0.45 if m.name.startswith('Frosted') else None
        if tone is None: continue
        t = m.node_tree; t.nodes.clear(); clear = t.nodes.new('ShaderNodeBsdfTransparent'); clear.inputs[0].default_value = (tone,) * 3 + (1,)
        t.links.new(clear.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    for x in (-6, -2, 2, 6):
        for y in (-3, 0.2, 3):
            light = bpy.data.lights.new('Ceiling', 'AREA'); light.shape = 'RECTANGLE'; light.size = 3.2; light.size_y = 0.5; light.energy = 62 * much; light.color = (1.0, 0.92, 0.81)
            o = bpy.data.objects.new('Ceiling', light); o.location = (x, y, 3.3); scene.collection.objects.link(o)


def shoot(kit, only):
    scene, EYE, OUT, density = bpy.context.scene, kit['EYE'], kit['OUT'], kit['WIDTH']
    sky = kit['nt'].nodes['Background'].inputs['Strength']; lamps = [o for o in bpy.data.objects if o.type == 'LIGHT']
    ground = kit['plane'](700, kit['linear']('3a3a3d')); ground.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.35
    glow = bpy.data.lights.new('Low sun', 'SUN'); glow.energy = 0.85; glow.angle = math.radians(5); glow.color = (1.0, 0.60, 0.42)
    sun = bpy.data.objects.new('Low sun', glow); sun.rotation_euler = Vector(SUN).to_track_quat('Z', 'Y').to_euler(); scene.collection.objects.link(sun)
    sky.default_value = 0.70; scene.render.use_persistent_data = True
    everything = [o for group in (objects, others) for each in group.values() for o in each]
    for o in everything: o.visible_camera = False
    bpy.context.view_layer.update()
    cards = [c for name in objects for c in ([k for k, v in SHARED.items() if v == name] or [name])]
    for card in cards:
        if only and card not in only: continue
        shown = objects[SHARED.get(card, card)]; corners = []
        for o in shown: co = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', co); corners.append(np.c_[co.reshape(-1, 3), np.ones(len(co) // 3)] @ np.array(o.matrix_world).T)
        corners = np.concatenate(corners)[:, :3]
        low, high = WINDOWS.get(card, (-1, 99)); front = float(corners[:, 1].min()) - 0.02; off = corners[:, 1] - EYE.y; reach = front - EYE.y
        u = (corners[:, 0] - EYE.x) / off; v = (corners[:, 2] - EYE.z) / off; pad = 3 / density
        x0, x1 = u.min() - pad, u.max() + pad; y0 = max(v.min() - pad, -EYE.z / reach); y1 = v.max() + pad
        if card in WINDOWS: y0 = max(y0, (low - EYE.z) / reach); y1 = min(y1, (high - EYE.z) / reach)
        sharp = density * {'pole-head': 0.75}.get(card, 0.85 if reach < 32 else 1.0)
        width = max(8, round((x1 - x0) * sharp / 4) * 4); x1 = x0 + width / sharp; height = max(8, round((y1 - y0) * sharp / 4) * 4); y1 = y0 + height * (x1 - x0) / width
        for o in shown: o.visible_camera = True
        kit['camera'].location = EYE; kit['look'](x0, x1, y0, y1)
        kit['draw'](f'card {card}', width, height, y=front, window=[x0, x1, y0, y1])
        for o in shown: o.visible_camera = False
    if only and 'shade' not in only: return
    # What they keep off the ground: it, white, from straight above.
    ground.hide_render = True
    white = bpy.data.materials.new('White'); white.use_nodes = True; b = white.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (0.5, 0.5, 0.5, 1); b.inputs['Specular IOR Level'].default_value = 0
    bpy.ops.mesh.primitive_plane_add(size=1, location=(GROUND[0] + GROUND[2] / 2, GROUND[1] + GROUND[3] / 2, 0.001)); patch = bpy.context.object; patch.scale = (GROUND[2] + 20, GROUND[3] + 20, 1); patch.data.materials.append(white)
    camera, lens = kit['camera'], kit['lens']; lens.type = 'ORTHO'; lens.shift_x = lens.shift_y = 0; camera.rotation_euler = (0, 0, 0)
    glowing = [(s, s.default_value) for m in bpy.data.materials if m.use_nodes and 'Principled BSDF' in m.node_tree.nodes for s in [m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']]]
    ours = [o for each in objects.values() for o in each] + others['wall'] + others['lot']
    def light(name):
        sky.default_value = 1.0 if name == 'sky' else 0.0; sun.hide_render = name != 'sun'
        for lamp in lamps: lamp.hide_render = name != 'lamps'
        for s, v in glowing: s.default_value = v if name == 'lamps' else 0
    def above(name, area, w):
        lens.ortho_scale = area[2]; camera.location = (area[0] + area[2] / 2, area[1] + area[3] / 2, 60); h = round(w * area[3] / area[2] / 4) * 4
        # KEEP=1 goes on from where a run was stopped.
        if not (os.environ.get('KEEP') and os.path.exists(f'{OUT}/shade {name}.npy')): kit['draw'](f'shade {name}', w, h)
        return np.load(f'{OUT}/shade {name}.npy').astype(np.float32)[:, :, :3]
    def show(things, there):
        for o in things: o.hide_render = not there
    building = [o for o in others['store'] if not o.data.materials[0].name.startswith(('Machine', 'Kerb', 'Can '))]
    light('sun'); show(building, False); cast = above('sun', GROUND, 2048).mean(2); show(building, True); np.save(f'{OUT}/shade-sun.npy', np.clip(cast / np.percentile(cast, 90), 0, 1))
    light('sky'); full = above('sky with', GROUND, 2048); np.save(f'{OUT}/shade-open.npy', np.clip(full.mean(2) / np.percentile(full.mean(2), 97), 0, 1)); show(ours, False); bare = above('sky without', GROUND, 2048); show(ours, True)
    ratio = np.clip((full + 0.002) / (bare + 0.002), 0, 1.15); h, w = ratio.shape[:2]
    ys = ((GROUND[1] + GROUND[3] - (LOT[1] + LOT[3]) + (np.arange(608) + 0.5) / 608 * LOT[3]) / GROUND[3] * h).astype(int); xs = ((LOT[0] - GROUND[0] + (np.arange(1024) + 0.5) / 1024 * LOT[2]) / GROUND[2] * w).astype(int)
    np.save(f'{OUT}/shade-sky.npy', ratio[ys][:, xs].astype(np.float32))
    light('lamps'); there = above('lamps with', LOT, 1024); show(ours, False); bare = above('lamps without', LOT, 1024)
    np.save(f'{OUT}/shade-lamps.npy', np.clip((there + 0.002) / (bare + 0.002), 0, 1.15).astype(np.float32)); print('SHADE', flush=True)


# --- As real shapes. What has depth and stands near can't be a picture: as the view sways, its near side
# must slide against its far one, and the shine move over it. So: its form, as much of it as the view can
# ever show; at each corner the colour of its surface there, dirt and all, and the soft light falling on
# it. The page adds what depends on where it's seen from (solidThings.js).
TRIANGLES = 45000           # a thing, at most; paint is spared, being smooth and wide
SWAY = 1.2                  # metres the view moves to either side


def kind_of(m):
    """How a surface shines: glass, chrome, paint (clear over colour), or not at all."""
    word = m.name.lower(); b = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
    if m.name == 'Signs': return 'plate'
    if not b: return 'matte'
    v = lambda name: b.inputs[name].default_value
    if v('Alpha') < 0.95 and not b.inputs['Alpha'].links or 'glass' in word and 'read' not in word: return 'glass'
    if v('Metallic') > 0.9 and not b.inputs['Metallic'].links and v('Roughness') < 0.3: return 'chrome'
    if v('Coat Weight') > 0.5: return 'paint'
    return 'matte'


def part_seen(kit, each, printed=True):
    """Splits a thing's meshes into what the view can show, from anywhere it sways to or in a puddle, faced
    to the view; and the rest, left to cast its shadow."""
    import bmesh
    from mathutils.bvhtree import BVHTree
    eye = kit['EYE']; views = [Vector((eye.x + x, eye.y, z)) for x in (0, -SWAY, SWAY) for z in (eye.z, -eye.z)]
    # Scanned things share a mesh and stand where their own frame says: each its own, where it stands.
    bpy.context.view_layer.update()
    for o in each: o.data = o.data.copy(); o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4)
    corners, faces = [], []
    for o in each:
        if kind_of(o.data.materials[0]) == 'glass': continue         # seen through
        first = len(corners); corners.extend(v.co[:] for v in o.data.vertices); faces.extend([first + k for k in p.vertices] for p in o.data.polygons)
    solid = BVHTree.FromPolygons(corners, faces); shown = []
    def open_to(at):
        for view in views:
            way = view - at; far = way.length; way /= far
            if solid.ray_cast(at + way * 0.002, way, far)[0] is None: return True
        return False
    for o in each:
        me = o.data; bm = bmesh.new(); bm.from_mesh(me)
        if printed and o.data.materials[0].name == 'Signs': bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=44, use_grid_fill=True)       # its print is kept in its corners' colours
        bm.faces.ensure_lookup_table(); seen = set()
        for f in bm.faces:
            c = f.calc_center_median()
            if open_to(c) or any(open_to(c.lerp(v.co, 0.8)) for v in f.verts[:3]): seen.add(f)
        if not seen: bm.free(); continue
        for f in list(seen): seen.update(g for v in f.verts for g in v.link_faces)      # and a face more all round
        for f in seen:
            if f.normal.dot(views[0] - f.calc_center_median()) < 0: f.normal_flip()
        rest = bm.copy(); rest.faces.ensure_lookup_table(); index = {f.index for f in seen}
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in seen], context='FACES'); bmesh.ops.delete(rest, geom=[f for f in rest.faces if f.index in index], context='FACES')
        data = me.copy(); bm.to_mesh(data); rest.to_mesh(me); bm.free(); rest.free()
        n = bpy.data.objects.new(o.name, data); bpy.context.scene.collection.objects.link(n); shown.append(n)
    return shown


def model(kit, names):
    import bmesh
    scene, OUT = bpy.context.scene, kit['OUT']
    kit['nt'].nodes['Background'].inputs['Strength'].default_value = 0.70
    kit['plane'](700, kit['linear']('3a3a3d'))
    glow = bpy.data.lights.new('Low sun', 'SUN'); glow.energy = 0.85; glow.angle = math.radians(5); glow.color = (1.0, 0.60, 0.42)
    sun = bpy.data.objects.new('Low sun', glow); sun.rotation_euler = Vector(SUN).to_track_quat('Z', 'Y').to_euler(); scene.collection.objects.link(sun)
    scene.cycles.use_denoising = False; scene.render.bake.use_pass_direct = scene.render.bake.use_pass_indirect = True; scene.render.bake.use_pass_color = False
    count = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
    def only(which):
        bpy.ops.object.select_all(action='DESELECT')
        for o in which: o.select_set(True)
        bpy.context.view_layer.objects.active = which[0]
    # One mesh to each kind of surface in each thing, before baking: it readies the whole scene for every mesh.
    done = []
    for name in names:
        parts = {}
        for o in part_seen(kit, objects[name]): parts.setdefault(kind_of(o.data.materials[0]), []).append(o)
        spared = sum(count(o) for kind in ('paint', 'plate') for o in parts.get(kind, ())); share = max(0.1, (TRIANGLES - spared) / max(1, sum(count(o) for kind, q in parts.items() if kind not in ('paint', 'plate') for o in q)))
        for kind, part in sorted(parts.items()):
            only(part)
            if len(part) > 1: bpy.ops.object.join()
            o = part[0]; o.name = o.data.name = f'{name} {kind}'; o['kind'] = kind; full = count(o)
            if 'custom_normal' in o.data.attributes: o.data.attributes.remove(o.data.attributes['custom_normal'])
            if kind != 'plate':
                bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0006); bm.to_mesh(o.data); bm.free()
                if share < 1 and kind != 'paint': thin = o.modifiers.new('Thin', 'DECIMATE'); thin.ratio = share; bpy.ops.object.modifier_apply(modifier='Thin')
            o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(38)); done.append(o); print('PART', o.name, full, 'to', count(o), flush=True)
    def bake(attribute, how, samples):
        for o in done: a = o.data.color_attributes.new(attribute, 'FLOAT_COLOR', 'POINT'); o.data.color_attributes.active_color = a
        only(done); scene.cycles.samples = samples; bpy.ops.object.bake(type=how, target='VERTEX_COLORS')
        values = np.concatenate([np.array([q.color[:3] for q in o.data.color_attributes[attribute].data]) for o in done]); print('BAKED', attribute, np.percentile(values, (10, 50, 90, 99)).round(3), flush=True)
    # The surface's own colour: made to shine with it.
    for m in {m for o in done for m in o.data.materials}:
        b = m.node_tree.nodes.get('Principled BSDF')
        if not b: continue
        color, shine = b.inputs['Base Color'], b.inputs['Emission Color']
        if color.links: m.node_tree.links.new(color.links[0].from_socket, shine)
        else: shine.default_value = color.default_value
        b.inputs['Emission Strength'].default_value = 1
    bake('_OWN', 'EMIT', 8)
    # The light, on plain grey: metal takes none of it otherwise.
    for o in done:
        plain = bpy.data.materials.new(o['kind']); plain.use_nodes = True; b = plain.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (0.4, 0.4, 0.4, 1); b.inputs['Roughness'].default_value = 1; b.inputs['Specular IOR Level'].default_value = 0
        o.data.materials.clear(); o.data.materials.append(plain); o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons))
    bake('_LIT', 'DIFFUSE', kit['SAMPLES'])
    # A corner's light is a few hundred rays' luck: evened out with its neighbours that face as it does.
    for o in done:
        me = o.data; n = len(me.vertices); light = np.empty(n * 4, np.float32); held = me.color_attributes['_LIT'].data; held.foreach_get('color', light); light = light.reshape(-1, 4)
        ends = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ends); a, b = ends.reshape(-1, 2).T; faced = np.empty(n * 3, np.float32); me.vertices.foreach_get('normal', faced); faced = faced.reshape(-1, 3)
        alike = np.clip((faced[a] * faced[b]).sum(1) * 2 - 1, 0, 1) ** 2
        for _ in range(8):
            total, weight = light * 1.0, np.ones((n, 1), np.float32)
            for p, q in ((a, b), (b, a)): np.add.at(total, p, light[q] * alike[:, None]); np.add.at(weight, p, alike[:, None])
            light = total / weight
        held.foreach_set('color', light.ravel())
    only(done)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/solid.glb', use_selection=True, export_attributes=True, export_vertex_color='NONE', export_materials='EXPORT', export_texcoords=False)
    print('SOLID', os.path.getsize(f'{OUT}/solid.glb'), flush=True)


# --- As real shapes with their surfaces kept: for all that's more than plain paint. Each thing's own mesh, as
# much of it as the view can ever show, unwrapped; its colour, scans, print and dirt, and the light on it,
# baked into a picture that's laid over it.
def modelled(kit, names):
    scene, OUT, EYE = bpy.context.scene, kit['OUT'], kit['EYE']
    kit['nt'].nodes['Background'].inputs['Strength'].default_value = 0.70
    kit['plane'](700, kit['linear']('3a3a3d'))
    glow = bpy.data.lights.new('Low sun', 'SUN'); glow.energy = 0.85; glow.angle = math.radians(5); glow.color = (1.0, 0.60, 0.42)
    sun = bpy.data.objects.new('Low sun', glow); sun.rotation_euler = Vector(SUN).to_track_quat('Z', 'Y').to_euler(); scene.collection.objects.link(sun)
    scene.cycles.use_denoising = False; b = scene.render.bake; b.use_pass_direct = b.use_pass_indirect = b.use_pass_color = True; b.margin = 8; scene.render.use_persistent_data = True
    def only(which):
        bpy.ops.object.select_all(action='DESELECT')
        for o in which: o.hide_set(False); o.select_set(True)
        bpy.context.view_layer.objects.active = which[0]
    def group(m):
        """What it needs on the page: glass and paint are worked out there; what's seen through needs saying where."""
        kind = kind_of(m); q = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
        if kind in ('glass', 'paint'): return kind
        return 'sheer' if q and (q.inputs['Alpha'].links or q.inputs['Alpha'].default_value < 0.95) else 'plain'
    # Metal gives no light of its own, only what it mirrors: here it's to look as it would under this sky, so dull.
    for m in bpy.data.materials:
        q = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
        if q and kind_of(m) != 'glass':
            for l in list(q.inputs['Metallic'].links): m.node_tree.links.remove(l)
            q.inputs['Metallic'].default_value = 0
    for name in names:
        out, parts = [], {}
        for o in [hulls[name]] if name in hulls else part_seen(kit, objects[name], False):
            if o.data.uv_layers: o.data.uv_layers.active.name = 'UVMap'
            else: o.data.uv_layers.new(name='UVMap')
            parts.setdefault(group(o.data.materials[0]), []).append(o)
        for kind, part in sorted(parts.items()):
            only(part)
            if len(part) > 1: bpy.ops.object.join()
            o = part[0]; o.name = o.data.name = f'{name}|{kind}'; full = sum(len(q.vertices) - 2 for q in o.data.polygons)
            most = {'pole': 16000, 'bicycles': 22000, 'hatch': 48000, 'van': 13000, 'lorry': 13000}.get(name, 9000 if name not in hulls else 10 ** 9)
            if full > most: thin = o.modifiers.new('Thin', 'DECIMATE'); thin.ratio = most / full; bpy.ops.object.modifier_apply(modifier='Thin')
            o.data.uv_layers['UVMap'].active_render = True; o.data.uv_layers.new(name='Baked'); o.data.uv_layers.active = o.data.uv_layers['Baked']
            bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66)); bpy.ops.uv.pack_islands(margin=0.004); bpy.ops.object.mode_set(mode='OBJECT')
            sheet = o.data.uv_layers['Baked']; area = sum(q.area for q in o.data.polygons); uv = np.empty(len(o.data.loops) * 2, np.float32); sheet.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); near = min(v.co.y for v in o.data.vertices) - EYE.y
            o.data.calc_loop_triangles(); d = uv[np.array([q.loops[:] for q in o.data.loop_triangles])]; share = max(0.05, float(np.abs((d[:, 1, 0] - d[:, 0, 0]) * (d[:, 2, 1] - d[:, 0, 1]) - (d[:, 1, 1] - d[:, 0, 1]) * (d[:, 2, 0] - d[:, 0, 0])).sum() / 2))
            size = int(min(2048, max(64, math.ceil(math.sqrt(area / share) * 1750 / near * 1.9 / 64) * 64)))      # as fine as it's ever seen, and a little more
            # Room between its pieces for each to bleed into, or their edges show as dark lines.
            size = max(size, 512 if len(o.data.polygons) > 400 else 128); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin_method='FRACTION', margin=3.0 / size); bpy.ops.object.mode_set(mode='OBJECT')
            def bake(how, what, samples):
                image = bpy.data.images.new(f'{o.name} {what}', size, size, float_buffer=True); image.colorspace_settings.name = 'Non-Color'
                for m in o.data.materials: n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = image; m.node_tree.nodes.active = n
                scene.cycles.samples = samples; leaves = [q for q in objects[name] if 'Earth' not in q.name] if name in hulls else []; only([o] + leaves)
                bpy.ops.object.bake(type=how, target='IMAGE_TEXTURES', uv_layer='Baked', use_selected_to_active=bool(leaves), cage_extrusion=0.09 if leaves else 0, max_ray_distance=0.30 if leaves else 0); held = np.array(image.pixels[:], np.float32).reshape(size, size, 4)[::-1].copy(); bpy.data.images.remove(image); return held
            if kind != 'glass':
                # Its colour, exact; and the light on it apart, whose grain can be smoothed without touching the scans.
                b.use_pass_direct = b.use_pass_indirect = False; b.use_pass_color = True; own = bake('DIFFUSE', 'colour', 4)
                b.use_pass_direct = b.use_pass_indirect = True; b.use_pass_color = False; lit = bake('DIFFUSE', 'light', kit['SAMPLES'])[..., :3]
                there = (own[..., :3].max(2) > 0) | (lit.max(2) > 0); lit = np.minimum(lit, np.percentile(lit[there], 99.7) * 1.5 if there.any() else 1)
                def round_(held, dirs):
                    total, weight = np.zeros_like(held), np.zeros(held.shape[:2], np.float32)
                    for d in dirs: near_ = np.roll(there, d, (0, 1)); total += np.roll(held, d, (0, 1)) * near_[..., None]; weight += near_
                    return total / np.maximum(weight, 1)[..., None], weight
                for _ in range(3): lit = np.where(there[..., None], round_(lit, [(a, c) for a in (-1, 0, 1) for c in (-1, 0, 1)])[0], 0)
                held = np.dstack([own[..., :3] * lit, np.ones(lit.shape[:2], np.float32)])
                # And what lies between its pieces filled in from them, all of it, or it'd show at their edges when small.
                for _ in range(size):
                    if there.all(): break
                    mean, weight = round_(held[..., :3], [(1, 0), (-1, 0), (0, 1), (0, -1)]); new = ~there & (weight > 0); held[new, :3] = mean[new]; there = there | new
                if kind == 'sheer':         # how much of it there is, from point to point: made to shine with that
                    for m in o.data.materials:
                        q = m.node_tree.nodes['Principled BSDF']; a = q.inputs['Alpha']; ink = m.node_tree.nodes.new('ShaderNodeEmission'); end = next(n for n in m.node_tree.nodes if n.type == 'OUTPUT_MATERIAL')
                        if a.links: m.node_tree.links.new(a.links[0].from_socket, ink.inputs['Color'])
                        else: ink.inputs['Color'].default_value = (a.default_value,) * 3 + (1,)
                        m.node_tree.links.new(ink.outputs[0], end.inputs['Surface'])
                    held[..., 3] = bake('EMIT', 'there', 4)[..., 0]
                np.save(f'{OUT}/model {name} {kind}.npy', held.astype(np.float16))
            print('MODEL', o.name, full, size, round(share, 2), flush=True); out.append((o, kind))
        for o, kind in out:
            o.data.materials.clear(); o.data.materials.append(bpy.data.materials.new(kind)); o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons)); o.data.uv_layers.remove(o.data.uv_layers['UVMap'])
        only([o for o, _ in out]); bpy.ops.export_scene.gltf(filepath=f'{OUT}/model {name}.glb', use_selection=True, export_materials='EXPORT', export_vertex_color='NONE'); print('MODELLED', name, flush=True)
        for o, _ in out: bpy.data.objects.remove(o)
