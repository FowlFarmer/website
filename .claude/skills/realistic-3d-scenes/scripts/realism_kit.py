"""Realism helpers for headless Blender. Import from a scene script:

    import sys; sys.path.insert(0, "<skill>/scripts")
    import realism_kit as rk

Sizes are metres, angles degrees. Tested on Blender 4.5.
"""
import math
import os
import random

import bpy
from mathutils import Vector, noise


# ---------- scene and render ----------

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def use_gpu():
    """Enable the best Cycles GPU backend. Returns its name, or 'CPU'."""
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == backend]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == backend
            bpy.context.scene.cycles.device = "GPU"
            return backend
    bpy.context.scene.cycles.device = "CPU"
    return "CPU"


def setup_cycles(width=1920, height=1080, fps=24, seconds=4, samples=256, exposure=0.0):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.render.resolution_x, s.render.resolution_y = width, height
    s.render.fps = fps
    s.frame_start, s.frame_end = 1, int(fps * seconds)
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.01
    s.cycles.use_denoising = True
    s.cycles.denoiser = "OPENIMAGEDENOISE"
    s.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"   # keeps texture detail
    s.render.dither_intensity = 1.0         # stops banding in dark gradients
    s.unit_settings.system, s.unit_settings.scale_length = "METRIC", 1.0
    s.render.use_motion_blur = True
    s.render.motion_blur_shutter = 0.5      # 180-degree shutter
    s.render.use_persistent_data = True     # big saving across animation frames
    s.view_settings.view_transform = "AgX"  # highlights roll off instead of clipping
    s.view_settings.exposure = exposure
    print("render device:", use_gpu())
    return s


def world(color=(0.01, 0.015, 0.03), strength=1.0, hdri=None):
    w = bpy.data.worlds.new("World")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (*color, 1)
    bg.inputs["Strength"].default_value = strength
    if hdri:
        env = w.node_tree.nodes.new("ShaderNodeTexEnvironment")
        env.image = bpy.data.images.load(os.path.abspath(hdri))
        w.node_tree.links.new(env.outputs["Color"], bg.inputs["Color"])
    return w


# ---------- materials ----------

def _new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    return m, nt, bsdf


def worn(name, color, roughness=0.55, variation=0.18, scale=4.0, bump=0.15, metallic=0.0):
    """Procedural surface with uneven colour, roughness and height.

    A fallback for surfaces with no scan. Prefer pbr_folder() near the camera.
    """
    m, nt, b = _new_mat(name)
    N, L = nt.nodes, nt.links
    co = N.new("ShaderNodeTexCoord")

    def tex(sc, detail):
        n = N.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = sc
        n.inputs["Detail"].default_value = detail
        L.new(co.outputs["Object"], n.inputs["Vector"])
        return n

    broad, fine = tex(scale, 8), tex(scale * 14, 10)

    ramp = N.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.3
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[0].color = (*[c * (1 - 2 * variation) for c in color], 1)
    ramp.color_ramp.elements[1].color = (*[min(1, c * (1 + variation)) for c in color], 1)
    L.new(broad.outputs["Fac"], ramp.inputs["Fac"])
    L.new(ramp.outputs["Color"], b.inputs["Base Color"])

    rng = N.new("ShaderNodeMapRange")
    rng.inputs["From Min"].default_value, rng.inputs["From Max"].default_value = 0.3, 0.7
    rng.inputs["To Min"].default_value = max(0.04, roughness - variation)
    rng.inputs["To Max"].default_value = min(1.0, roughness + variation)
    L.new(fine.outputs["Fac"], rng.inputs["Value"])
    L.new(rng.outputs["Result"], b.inputs["Roughness"])

    bp = N.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = bump
    bp.inputs["Distance"].default_value = 0.004
    L.new(fine.outputs["Fac"], bp.inputs["Height"])
    L.new(bp.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Metallic"].default_value = metallic
    return m


# Suffixes used by Poly Haven and most scan sites.
_MAPS = {
    "color": ("_diff", "_albedo", "_basecolor", "_col_", "_color"),
    "rough": ("_rough",),
    "normal": ("_nor_gl", "_normalgl", "_normal"),
    "metal": ("_metal",),
}


def pbr_folder(name, folder, metres=1.0):
    """Material from a folder of scanned maps. `metres` = real width of one tile."""
    m, nt, b = _new_mat(name)
    N, L = nt.nodes, nt.links
    files = [f for f in sorted(os.listdir(folder))
             if f.lower().endswith((".png", ".jpg", ".jpeg", ".exr", ".tif"))]
    co, mp = N.new("ShaderNodeTexCoord"), N.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / metres,) * 3
    L.new(co.outputs["Object"], mp.inputs["Vector"])
    found = {}
    for kind, keys in _MAPS.items():
        f = next((f for f in files if any(k in f.lower() for k in keys)), None)
        if not f:
            continue
        t = N.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.abspath(os.path.join(folder, f)))
        t.projection, t.projection_blend = "BOX", 0.25   # no UVs needed
        # Data maps must not be colour-managed: the usual cause of plastic-looking scans.
        t.image.colorspace_settings.name = "sRGB" if kind == "color" else "Non-Color"
        L.new(mp.outputs["Vector"], t.inputs["Vector"])
        found[kind] = t
    if "color" not in found:
        raise ValueError(f"no colour map recognised in {folder}: {files}")
    L.new(found["color"].outputs["Color"], b.inputs["Base Color"])
    if "rough" in found:
        L.new(found["rough"].outputs["Color"], b.inputs["Roughness"])
    if "metal" in found:
        L.new(found["metal"].outputs["Color"], b.inputs["Metallic"])
    if "normal" in found:
        nm = N.new("ShaderNodeNormalMap")
        L.new(found["normal"].outputs["Color"], nm.inputs["Color"])
        L.new(nm.outputs["Normal"], b.inputs["Normal"])
    print(name, "maps:", sorted(found))
    return m


def add_skin_depth(mat, scale=0.005, weight=1.0):
    """Give a skin material light scattering under the surface (scale in metres)."""
    b = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Subsurface Weight"].default_value = weight
    b.inputs["Subsurface Radius"].default_value = (1.0, 0.35, 0.2)  # red travels furthest
    b.inputs["Subsurface Scale"].default_value = scale
    return mat


def glass(name="Glass", roughness=0.02):
    m, _, b = _new_mat(name)
    b.inputs["Transmission Weight"].default_value = 1
    b.inputs["Roughness"].default_value = roughness
    b.inputs["IOR"].default_value = 1.45
    return m


# ---------- geometry ----------

def box(name, size, loc, mat=None, bevel=0.004, rot=(0, 0, 0), jitter=0.0):
    """Box with softened edges. `jitter` = random yaw in degrees, so nothing is CAD-straight."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name, o.scale = name, size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    r = random.Random(name)
    o.rotation_euler = [math.radians(a) for a in (rot[0], rot[1], rot[2] + r.uniform(-jitter, jitter))]
    if mat:
        o.data.materials.append(mat)
    if bevel:
        soften(o, bevel)
    return o


def soften(obj, width=0.004, segments=3):
    """Bevel hard edges: real edges catch a thin highlight, razor edges never do."""
    m = obj.modifiers.new("Soft edges", "BEVEL")
    m.width, m.segments, m.limit_method = width, segments, "ANGLE"
    for p in obj.data.polygons:
        p.use_smooth = True
    m.harden_normals = True
    return m


def drape(name, size, loc, colliders, mat=None, cuts=70, mass=0.3, thickness=0.004, settle=60):
    """Cloth sheet that falls on `colliders`. Starts `settle` frames before frame 1.

    Call bake() after every simulation is set up.
    """
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=cuts, y_subdivisions=cuts, size=1, location=loc)
    o = bpy.context.object
    o.name, o.scale = name, (*size, 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    r = random.Random(name)
    for v in o.data.vertices:            # break symmetry or the folds come out mirrored
        v.co.z += r.uniform(-0.002, 0.002)
    for p in o.data.polygons:
        p.use_smooth = True
    c = o.modifiers.new("Cloth", "CLOTH")
    c.settings.quality, c.settings.mass = 7, mass
    c.settings.bending_stiffness = 0.5
    c.collision_settings.collision_quality = 3
    c.collision_settings.distance_min = 0.002   # larger margins leave the cloth hovering
    c.collision_settings.friction = 40
    c.collision_settings.use_self_collision = True
    # Wider than the vertex spacing means every vertex collides with its neighbours:
    # the bake crawls and the cloth jitters. Blender's 15 mm default does this.
    c.collision_settings.self_distance_min = min(0.005, 0.4 * min(size) / cuts)
    c.point_cache.frame_start = bpy.context.scene.frame_start - settle
    c.point_cache.frame_end = bpy.context.scene.frame_end
    t = o.modifiers.new("Thickness", "SOLIDIFY")
    t.thickness = thickness
    s = o.modifiers.new("Smooth", "SUBSURF")
    s.levels, s.render_levels = 0, 1
    if mat:
        o.data.materials.append(mat)
    for col in colliders:
        if not any(m.type == "COLLISION" for m in col.modifiers):
            col.modifiers.new("Collision", "COLLISION")
        col.collision.thickness_outer = 0.002
        col.collision.cloth_friction = 60   # default 5 lets cloth creep off a table
    return o


def bake():
    """Bake all physics so any frame can be rendered alone (needed for sparse and split renders)."""
    bpy.ops.ptcache.bake_all(bake=True)


# ---------- light, air, camera ----------

def area_light(name, loc, target, power, size=0.6, kelvin=4000):
    d = bpy.data.lights.new(name, "AREA")
    d.energy, d.size, d.color = power, size, kelvin_rgb(kelvin)
    o = bpy.data.objects.new(name, d)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o


def kelvin_rgb(k):
    """Linear RGB tint for a colour temperature (approximation, 1500-15000 K)."""
    t = k / 100
    r = 255 if t <= 66 else 329.7 * (t - 60) ** -0.1332
    g = 99.47 * math.log(t) - 161.1 if t <= 66 else 288.1 * (t - 60) ** -0.0755
    b = 255 if t >= 66 else (0 if t <= 19 else 138.5 * math.log(t - 10) - 305.0)
    return tuple((max(0, min(255, c)) / 255) ** 2.2 for c in (r, g, b))


def fog(size, loc, density=0.02, anisotropy=0.4):
    """Box of thin air. Interiors 0.01-0.05; outdoor mist 0.005-0.03. Keep the camera inside."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name, o.scale = "Fog", size
    m = bpy.data.materials.new("Fog")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    v = nt.nodes.new("ShaderNodeVolumePrincipled")
    v.inputs["Density"].default_value = density
    v.inputs["Anisotropy"].default_value = anisotropy
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(v.outputs["Volume"], out.inputs["Volume"])
    o.data.materials.append(m)
    o["clay_hide"] = True       # would be a solid box in the clay pass
    return o


def camera(loc, target, lens=28, fstop=2.8, focus=None):
    """Camera aimed at `target`. 24-28 mm reads as a phone, 35-50 mm as cinema."""
    d = bpy.data.cameras.new("Camera")
    d.lens, d.clip_start = lens, 0.02
    d.dof.use_dof = True
    d.dof.aperture_fstop = fstop
    d.dof.focus_distance = (Vector(focus or target) - Vector(loc)).length
    o = bpy.data.objects.new("Camera", d)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = o
    return o


def handheld(cam, degrees=0.5, metres=0.006, speed=0.9, seed=7):
    """Bake smooth hand shake onto the camera's delta channels.

    It adds to existing camera animation. Tracking constraints override the
    rotation part, so aim with keyframes instead of a constraint.
    """
    s = bpy.context.scene
    fps = s.render.fps / s.render.fps_base

    def n(t, ch):                       # slow sway plus a smaller, faster tremor
        slow = noise.noise(Vector((t * speed, ch * 13.7, seed)))
        fast = noise.noise(Vector((t * speed * 5, ch * 13.7 + 50, seed)))
        return slow + 0.18 * fast

    for f in range(s.frame_start - 1, s.frame_end + 2):
        t = f / fps
        cam.delta_rotation_euler = [math.radians(degrees) * 2 * n(t, i) for i in range(3)]
        cam.delta_location = [metres * 2 * n(t, i + 3) for i in range(3)]
        cam.keyframe_insert("delta_rotation_euler", frame=f)
        cam.keyframe_insert("delta_location", frame=f)
