"""Render one pass of a .blend: clay, sparse or final.

    blender -b scene.blend -P render_pass.py -- clay   --out out/clay
    blender -b scene.blend -P render_pass.py -- sparse --out out/sparse
    blender -b scene.blend -P render_pass.py -- final  --out out/final --shard 0/10

clay    every frame, flat grey, no scene lights: shows motion and contact errors
sparse  full materials and light, one frame per second: shows look errors
final   every frame, full quality; existing frames are skipped, so rerun to resume
The .blend is never saved.
"""
import argparse
import os
import sys
import time

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import realism_kit as rk

p = argparse.ArgumentParser()
p.add_argument("mode", choices=["clay", "sparse", "final"])
p.add_argument("--out", required=True)
p.add_argument("--scale", type=int, help="resolution percent (clay 50, sparse 50, final 100)")
p.add_argument("--samples", type=int, help="override Cycles samples")
p.add_argument("--every", type=int, help="render every Nth frame")
p.add_argument("--start", type=int)
p.add_argument("--end", type=int)
p.add_argument("--shard", default="0/1", help="i/n: machine i of n, counting from 0")
p.add_argument("--allow-unbaked", action="store_true")
a = p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])

s = bpy.context.scene
r = s.render
start, end = a.start or s.frame_start, a.end or s.frame_end
fps = round(r.fps / r.fps_base)
every = a.every or (fps if a.mode == "sparse" else 1)
shard, shards = map(int, a.shard.split("/"))
if not 0 <= shard < shards:
    sys.exit("--shard must be i/n with 0 <= i < n")
frames = list(range(start, end + 1, every))[shard::shards]

# Skipping frames with a live simulation gives wrong cloth, silently.
unbaked = [f"{o.name}/{m.name}" for o in s.objects for m in o.modifiers
           if getattr(m, "point_cache", None) and not m.point_cache.is_baked]
if unbaked and not a.allow_unbaked:
    print("ERROR: physics is not baked:", ", ".join(unbaked))
    print("Call realism_kit.bake() before saving, or pass --allow-unbaked.")
    sys.exit(2)

r.image_settings.file_format = "PNG"
r.resolution_percentage = a.scale or (100 if a.mode == "final" else 50)

if a.mode == "clay":
    r.engine = "BLENDER_WORKBENCH"
    sh = s.display.shading
    sh.light, sh.color_type = "STUDIO", "SINGLE"
    sh.single_color = (0.6, 0.6, 0.6)
    sh.show_cavity = True
    s.view_settings.view_transform = "Standard"
    s.view_settings.exposure = 0
    r.use_motion_blur = False
    for o in s.objects:
        if o.get("clay_hide"):
            o.hide_render = True
elif r.engine == "CYCLES":
    print("render device:", rk.use_gpu())
    if a.samples or a.mode == "sparse":
        s.cycles.samples = a.samples or min(s.cycles.samples, 96)

if a.mode != "final":            # burn in the frame number so notes can name a frame
    for k in ("date", "time", "render_time", "camera", "scene", "filename", "memory",
              "hostname", "lens", "marker", "sequencer_strip", "frame_range"):
        if hasattr(r, "use_stamp_" + k):
            setattr(r, "use_stamp_" + k, False)
    r.use_stamp = r.use_stamp_frame = True
    r.stamp_font_size = 24

os.makedirs(a.out, exist_ok=True)
times = []
for f in frames:
    path = os.path.abspath(os.path.join(a.out, f"{f:05d}.png"))
    if a.mode == "final" and os.path.exists(path) and os.path.getsize(path):
        continue
    t = time.time()
    s.frame_set(f)
    tmp = path[:-4] + ".part.png"      # an interrupted frame never looks finished
    r.filepath = tmp
    bpy.ops.render.render(write_still=True)
    os.replace(tmp, path)
    times.append(time.time() - t)

if times:
    avg = sum(times) / len(times)
    total = s.frame_end - s.frame_start + 1
    print(f"PASS {a.mode}: {len(times)} frames, {avg:.1f}s each. "
          f"At these settings all {total} frames = {avg * total / 3600:.2f} h on this machine.")
else:
    print(f"PASS {a.mode}: nothing to do")
