# Blender recipes

Contents: setup, materials, geometry, light, camera, physics, render, cloud, version notes.

Values marked * are starting points from general practice, not from the source video. Judge by the render.

## Setup

Run `scripts/example_scene.py` first; it exercises the kit, cloth baking and saving.

```bash
blender -b --factory-startup --python-exit-code 1 -P scripts/example_scene.py -- out/example.blend
```

Skeleton of a scene script:

```python
import sys; sys.path.insert(0, "<skill>/scripts")
import bpy, realism_kit as rk

rk.reset()
rk.setup_cycles(1920, 1080, fps=24, seconds=8, samples=256)
rk.world(strength=0.15)
# materials, geometry, light, camera, then:
rk.bake()
bpy.ops.wm.save_as_mainfile(filepath="/abs/path/scene.blend")
```

Build through `bpy` rather than sculpting in the viewport; one community test reports clearly better meshes that way, even with a reference photo.

A live Blender connector (MCP) is handy for poking at an open file. For repeatable builds and long renders, headless scripts are better: no window, reproducible, and easy to compare.

## Materials

Priority: scanned maps (Poly Haven, ambientCG) near the camera; procedural for distant surfaces, masks and variation.

- `rk.pbr_folder(name, folder, metres=1.5)` loads a Poly Haven style folder, box-projected so no UVs are needed. `metres` is the real width of one tile; wrong tile size is a common scale giveaway.
- `rk.worn(name, color, roughness, ...)` is the procedural fallback.

What makes a surface believable:
- **Roughness variation matters more than colour.** Fingerprints, wear and damp show in reflections.
- Base colour stays between about 30 and 240 in sRGB (0.013-0.87 linear, which is what `bpy` takes). Pure black and white do not occur in real surfaces.
- Full map set: base colour, roughness, normal, metallic where relevant, and height for displacement. Cycles computes its own occlusion, so use an AO map as a dirt mask, not multiplied into the colour.
- Keep texel density consistent: neighbouring objects should show similar texture sharpness.
- Glass: real thickness, IOR 1.45-1.52. Subsurface for skin, wax, food and leaves.
- Metallic is 0 or 1, with in-between only at rust or dirt edges.
- Dirt collects in corners and on top faces; wear appears on edges and where hands touch. Mask by ambient occlusion, geometry pointiness, or normal Z.
- Use displacement, not just bump, where the silhouette is visible: rubble, bark, brick edges.

Skin: `rk.add_skin_depth(mat, scale=0.005)` plus scanned colour, roughness and normal maps. More in `people-motion-sound.md`.

Wet glass: thin glass with real thickness, droplets as separate geometry or a normal map, and a few running trails. Droplets only read when a light sits behind them.

## Geometry

- Scale in metres. Apply scale before bevels, physics or modifiers.
- `rk.soften(obj, 0.002-0.006)` on anything man-made. The thin highlight on an edge does a lot of work.
- Nothing perfectly straight: `jitter` on `rk.box`, uneven board heights, slightly open drawers.
- Scatter with three or more different scans; vary rotation, scale by 20%, and tint.
- Small things that sell a close-up: hair curves, stitching, droplets, dust, screws.
- Organic hero assets (creatures, characters, foliage) are weak when written as code. Use scans, or a generator such as Hyper3D Rodin or Meshy, then retopologise; clean quads matter where the mesh bends. Generators are outside services with accounts, credits and their own licences, so ask before uploading references or spending.
- Scans are heavy. Decimate distant ones, and use linked duplicates (`obj.data` shared) for repeats.
- After importing a scan: check real size, origin, and that normal/roughness images are Non-Color.

Run the lint before every render round. It reports objects touching nothing, deep overlaps, unapplied scale, repeated copies, wrongly tagged maps and out-of-range colours:

```bash
blender -b scene.blend --python-exit-code 1 -P scripts/scene_lint.py -- --strict
```

It cannot tell when a whole touching group floats together, and it tests only the first frame. Mark objects that should hang in the air with `obj["lint_skip"] = True`.

## Light

1. Set the world almost black for night interiors (`strength` 0.05-0.2*), or use an HDRI for daylight.
2. Add the one motivated source. Size controls shadow softness: a small or distant source is hard, a large near one is soft.
3. Colour temperature*: candle 1900, tungsten 2700, sun at noon 5500, overcast 6500, moonlight look 7500+.
4. Add haze with `rk.fog`. The box must contain the camera and the lit volume. Double density before adding another light.
5. Only then set exposure.

**Key, fill and rim?** Use the three-light setup for products and portraits, where the subject must separate from the background, usually over an HDRI. For places meant to feel real, stay with one motivated source plus natural bounce; a rim light with no visible cause looks staged. The reference decides.

Light through a window needs a real opening and a light outside it; the frame shadow is what sells it. If the image is too dark, raise the source, not a fill.

Outdoors: a Sky Texture or HDRI plus haze. Golden hour means a low sun, long shadows and warm light against cool shade.

## Camera

- Lens: 24-28 mm reads as a phone, 35-50 mm as cinema, 85 mm+ as portrait or product.
- Aperture*: f/2-2.8 for close interiors, f/5.6+ for wide shots. Focus on the subject, not its centre depth.
- `rk.handheld(cam)` bakes sway plus a small tremor. Defaults suit a careful operator; raise `degrees` to 1-2 for running. It adds to existing animation, but a tracking constraint overrides the rotation.
- Put the camera at a height a person would hold it.
- When matching a reference, set the real focal length and sensor width (`cam.data.sensor_width`; 36 mm is full frame), then height and angle.
- Distant background can be flat cards at different depths; they give parallax cheaply.
- Lens distortion and grain are applied by `post.py` after rendering, so strength can be tuned without re-rendering. It crops slightly, so keep important things off the extreme edges.

## Physics

`rk.drape(name, size, loc, colliders, mat)` drops a sheet on objects, starting before frame 1 so it is already settled when the shot begins. Then call `rk.bake()` once.

- Keep self-collision distance under half the vertex spacing. Blender's 15 mm default on a fine mesh makes a bake crawl and the cloth jitter; `drape` sets this for you.
- Limbs passing through cloth: use a simple, slightly inflated proxy mesh as the collider, raise collision quality, and slow the fastest frames.
- Someone grabbing cloth: pin a vertex group and drive it with a hook that follows the hand.
- Unbaked physics gives wrong results when frames are skipped. `render_pass.py` refuses to run until it is baked.

## Render

```bash
blender -b scene.blend --python-exit-code 1 -P scripts/render_pass.py -- final --out out/final
python3 scripts/post.py ab out/sparse/00025.png out/ab.png --lens 0.04 --grain 5
python3 scripts/post.py finish out/final film.mp4 --fps 24 --lens 0.04 --grain 5 --audio mix.wav
```

- Rerunning `final` skips finished frames. After changing the scene, use a new output folder or you will mix versions.
- `setup_cycles` already sets adaptive sampling, OpenImageDenoise with albedo and normal, AgX and dither.
- Draft at low samples while iterating; save high samples for the end.
- In dark scenes the denoiser smears texture. Raise samples until detail survives, and add grain afterwards.
- Flicker between frames usually means too few samples under denoising.
- Mark helper objects that should vanish in clay with `obj["clay_hide"] = True` (glass, fog).

## Cloud rendering

For reference, the source video rendered about 2,000 frames at 2K on 10 rented GPUs in a little over an hour for $5.72, against an estimated 14 hours on one RTX 5070.

1. Time 2-3 frames at final settings. Work out hours x machines x price and **get the user's approval of the cost and provider**.
2. Pack textures (`bpy.ops.file.pack_all()`) and bake physics into the .blend. Use the same Blender version everywhere.
3. Render one test frame remotely and compare it with the local one.
4. Machine i of n runs `final --shard i/n`. Frames interleave, so slow sections are shared out evenly.
5. Copy frames back; `post.py finish` refuses if any are missing.
6. **Shut the machines down and confirm with the provider that they are gone.** Forgotten machines cost more than the render.

## Version notes

Tested on Blender 4.5. The kit avoids the parts that changed most in 5.x (compositor node tree, action F-curves), but it has not been run there. Principled BSDF inputs were renamed in 4.0 ("Subsurface Weight", "Transmission Weight"), and older examples online use the old names. Check `bpy.app.version` rather than guessing.
