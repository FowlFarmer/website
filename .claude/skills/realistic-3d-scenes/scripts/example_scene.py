"""Small night interior built with realism_kit. Doubles as the install check.

    blender -b --factory-startup -P example_scene.py -- out/example.blend
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import realism_kit as rk

out = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
os.makedirs(os.path.dirname(out), exist_ok=True)

rk.reset()
rk.setup_cycles(1280, 720, fps=24, seconds=2, samples=128, exposure=0.6)
rk.world(strength=0.15)

plaster = rk.worn("Plaster", (0.36, 0.33, 0.28), 0.85, 0.14, scale=1.6, bump=0.35)
boards = rk.worn("Boards", (0.13, 0.07, 0.04), 0.45, 0.22, scale=3)
wood = rk.worn("Table wood", (0.20, 0.10, 0.05), 0.42, 0.2, scale=6)
linen = rk.worn("Linen", (0.42, 0.38, 0.32), 0.9, 0.08, scale=9, bump=0.3)
clay = rk.worn("Stoneware", (0.10, 0.14, 0.16), 0.3, 0.12, scale=12)
paper = rk.worn("Book cloth", (0.22, 0.03, 0.03), 0.7, 0.12, scale=15)

rk.box("Subfloor", (4.2, 5, 0.04), (0, 0, -0.049), wood, 0.002)
for i in range(22):                       # separate boards: gaps and tiny height changes
    rk.box(f"Board {i}", (0.178, 5, 0.03), (-2 + i * 0.18, 0, -0.015 - (i * 7 % 5) * 0.0006), boards, 0.003)
rk.box("Back wall", (4.2, 0.1, 2.8), (0, 2, 1.4), plaster, 0)
rk.box("Skirting", (4.2, 0.02, 0.12), (0, 1.94, 0.06), wood)

# Left wall with a real window opening, so the light has a source and a shape.
rk.box("Wall below", (0.1, 5, 0.9), (-1.9, 0, 0.45), plaster, 0)
rk.box("Wall above", (0.1, 5, 0.6), (-1.9, 0, 2.5), plaster, 0)
rk.box("Wall near", (0.1, 2.6, 1.3), (-1.9, -1.2, 1.55), plaster, 0)
rk.box("Wall far", (0.1, 0.8, 1.3), (-1.9, 1.6, 1.55), plaster, 0)
rk.box("Mullion", (0.05, 0.04, 1.3), (-1.9, 0.65, 1.55), wood)
rk.box("Transom", (0.05, 1.1, 0.04), (-1.9, 0.65, 1.6), wood)

top = rk.box("Table top", (1.1, 0.65, 0.035), (0, 0.9, 0.74), wood, 0.006)
for x in (-0.48, 0.48):
    for y in (0.64, 1.16):
        rk.box(f"Leg {x} {y}", (0.05, 0.05, 0.727), (x, y, 0.3605), wood)

book = rk.box("Book", (0.16, 0.23, 0.035), (-0.36, 0.86, 0.775), paper, 0.003, rot=(0, 0, 14))
bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=0.042, depth=0.095, location=(-0.10, 0.76, 0.805))
mug = bpy.context.object
mug.name = "Mug"
bm = bmesh.new()                          # open the top, then give the wall thickness
bm.from_mesh(mug.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z > 0.9], context="FACES_ONLY")
bm.to_mesh(mug.data)
bm.free()
wall = mug.modifiers.new("Wall", "SOLIDIFY")
wall.thickness = 0.005
mug.data.materials.append(clay)
rk.soften(mug, 0.0015)

cloth = rk.drape("Cloth", (0.42, 0.95), (0.27, 0.84, 0.80), [top], linen, cuts=60)

rk.area_light("Moon", (-3.2, 0.4, 2.4), (0, 0.9, 0.7), power=130, size=0.35, kelvin=7500)
rk.fog((8, 7, 5), (-1, 0, 1.5), density=0.02)

cam = rk.camera((0.35, -0.75, 1.32), (0, 0.9, 0.78), lens=28, fstop=2.8)
rk.handheld(cam)
rk.bake()
bpy.ops.wm.save_as_mainfile(filepath=out)
print("saved", out)
