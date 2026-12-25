"""Check a .blend for common realism mistakes. Changes nothing.

    blender -b scene.blend --python-exit-code 1 -P scene_lint.py -- [--gap 1.0] [--sink 5.0] [--strict]

FAIL = almost always a bug. CHECK = look at it; it may be intended.
Set obj["lint_skip"] = True on objects that should float (birds, hanging lamps).
--strict exits 1 when there is any FAIL. Passing says nothing about how the image looks.
"""
import argparse
import sys
from collections import defaultdict

import bpy
from mathutils.bvhtree import BVHTree

p = argparse.ArgumentParser()
p.add_argument("--gap", type=float, default=1.0, help="mm of air before an object counts as floating")
p.add_argument("--sink", type=float, default=5.0, help="mm of overlap worth reporting")
p.add_argument("--strict", action="store_true")
a = p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])

s = bpy.context.scene
s.frame_set(s.frame_start)
deps = bpy.context.evaluated_depsgraph_get()
found = []


def fail(msg):
    found.append(("FAIL", msg))


def check(msg):
    found.append(("CHECK", msg))


# ---------- materials ----------

def upstream_images(socket, seen=None):
    seen = set() if seen is None else seen
    for link in socket.links:
        n = link.from_node
        if n in seen:
            continue
        seen.add(n)
        if n.type == "TEX_IMAGE" and n.image:
            yield n.image
        for i in n.inputs:
            yield from upstream_images(i, seen)


def to_srgb(c):
    return 255 * (12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055)


meshes = [o for o in s.objects if o.type == "MESH" and not o.hide_render
          and not o.get("clay_hide") and not o.get("lint_skip")]
mats = {sl.material for o in meshes for sl in o.material_slots if sl.material}
for m in sorted(mats, key=lambda m: m.name):
    if not m.node_tree:
        continue
    for n in m.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            rough, base = n.inputs["Roughness"], n.inputs["Base Color"]
            clear = n.inputs["Transmission Weight"].default_value > 0.5 if "Transmission Weight" in n.inputs else False
            if not rough.links and not clear:
                v = rough.default_value
                check(f"material '{m.name}': roughness is uniform ({v:.2f}{', the default' if abs(v - 0.5) < 1e-4 else ''})")
            if not base.links and not clear:
                rgb = [to_srgb(c) for c in base.default_value[:3]]
                if max(rgb) < 30 or min(rgb) > 240:
                    check(f"material '{m.name}': base colour sRGB {[round(c) for c in rgb]} is outside 30-240")
            data = [n.inputs[k] for k in ("Roughness", "Metallic", "Normal") if k in n.inputs]
        elif n.type == "OUTPUT_MATERIAL":
            data = [n.inputs["Displacement"]]
        else:
            continue
        for sock in data:
            for img in upstream_images(sock):
                if not img.colorspace_settings.is_data:
                    fail(f"material '{m.name}': '{img.name}' feeds {sock.name} but is "
                         f"{img.colorspace_settings.name}, should be Non-Color")
for o in meshes:
    if not any(sl.material for sl in o.material_slots):
        fail(f"object '{o.name}': no material")

# ---------- geometry ----------

if s.unit_settings.system != "METRIC" or abs(s.unit_settings.scale_length - 1) > 1e-6:
    check("scene units are not metric at scale 1.0")

trees, points, boxes, copies = {}, {}, {}, defaultdict(list)
for o in meshes:
    if any(abs(c - 1) > 1e-3 for c in o.scale) and any(m.type in {"BEVEL", "CLOTH", "SOLIDIFY"} for m in o.modifiers):
        fail(f"object '{o.name}': scale {tuple(round(c, 3) for c in o.scale)} not applied; its modifiers are distorted")
    if o.modifiers.get("Soft edges") is None and not any(m.type == "BEVEL" for m in o.modifiers) \
            and len(o.data.polygons) <= 12 and len(o.data.polygons) > 1:
        check(f"object '{o.name}': simple shape with razor-sharp edges, consider a bevel")
    copies[o.data.name].append(o)
    ev = o.evaluated_get(deps)
    me = ev.to_mesh()
    vs = [ev.matrix_world @ v.co for v in me.vertices]
    if vs and me.polygons:
        trees[o] = BVHTree.FromPolygons(vs, [tuple(f.vertices) for f in me.polygons])
        points[o] = vs[::max(1, len(vs) // 1500)]
        boxes[o] = [(min(v[i] for v in vs), max(v[i] for v in vs)) for i in range(3)]
    ev.to_mesh_clear()

for name, objs in copies.items():
    looks = {tuple(round(x, 3) for x in (*o.rotation_euler, *o.scale)) for o in objs}
    if len(objs) >= 4 and len(looks) == 1:
        check(f"{len(objs)} copies of mesh '{name}' share one rotation and scale")


def near(x, y, pad):
    return all(boxes[x][i][0] - pad <= boxes[y][i][1] and boxes[y][i][0] - pad <= boxes[x][i][1] for i in range(3))


gap, sink = a.gap / 1000, a.sink / 1000
touching = defaultdict(set)
closest = {o: (1e9, None) for o in trees}
for x in trees:
    for y in trees:
        if x is y or not near(x, y, 0.05):
            continue
        deep = 0
        for v in points[x]:
            _, normal, _, d = trees[y].find_nearest(v, 0.05)
            if d is None:
                continue
            if d < closest[x][0]:
                closest[x] = (d, y)
            if d < closest[y][0]:
                closest[y] = (d, x)
            if d > deep and all(boxes[y][i][0] < v[i] < boxes[y][i][1] for i in range(3)):
                hit, nrm, _, _ = trees[y].ray_cast(v, (0.0137, 0.0211, 1))   # inside if it exits a back face
                if hit and nrm.z > 0:
                    deep = d
        crosses = bool(trees[x].overlap(trees[y]))
        if crosses or closest[x][1] is y and closest[x][0] <= gap or closest[y][1] is x and closest[y][0] <= gap:
            touching[x].add(y)
            touching[y].add(x)
        if deep > sink:
            check(f"'{x.name}' goes {deep * 1000:.0f} mm into '{y.name}'")
for o in trees:
    if not touching[o] and len(trees) > 1:
        d, other = closest[o]
        where = f"nearest is '{other.name}', {d * 1000:.1f} mm away" if other else "nothing within 50 mm"
        fail(f"object '{o.name}' touches nothing ({where})")

# ---------- light, camera, output ----------

lights = [o for o in s.objects if o.type == "LIGHT" and not o.hide_render]
for o in lights:
    if o.data.type == "POINT" and abs(o.data.energy - 1000) < 1e-3:
        check(f"light '{o.name}' looks like Blender's default light")
    if o.data.type in {"POINT", "SPOT"} and o.data.shadow_soft_size < 0.005:
        check(f"light '{o.name}' has almost no size, so shadows will be razor sharp")
if not s.camera:
    fail("no active camera")
elif not s.camera.data.dof.use_dof:
    check("camera has no depth of field")
if s.view_settings.view_transform in {"Standard", "Raw"}:
    check(f"view transform is {s.view_settings.view_transform}; AgX handles highlights better")

for level, msg in sorted(found, key=lambda f: f[0] != "FAIL"):
    print(f"LINT {level:5} {msg}")
fails = sum(f[0] == "FAIL" for f in found)
print(f"LINT done: {fails} fail, {len(found) - fails} check, {len(trees)} meshes, {len(mats)} materials")
if a.strict and fails:
    sys.exit(1)
