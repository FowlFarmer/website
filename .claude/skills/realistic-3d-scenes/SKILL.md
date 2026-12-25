---
name: realistic-3d-scenes
description: Build realistic 3D scenes, films, product shots and real-time worlds with code, using Blender (headless Python), Three.js or Unreal. Covers the full workflow of references, blockout, motion, real scans, materials, lighting, physics, cheap check renders, critique rounds, lens finish, cloud rendering and sound. Use this whenever the user wants a 3D scene, render, environment, animation or cinematic, mentions Blender, bpy, Cycles, Three.js or Unreal visuals, or says a 3D result looks fake, plastic, flat, too clean or like a video game, even if they never say "realistic". Also use it to write or improve a prompt for a 3D job.
---

# Realistic 3D scenes

Realism comes from two things: real-world input (photos, scans, motion data, real sizes) and many rounds of looking at your own renders and fixing the worst flaw. The order below matters because it puts cheap decisions before expensive ones.

## Pick the target first

| The user wants | Use | Read |
|---|---|---|
| Film, still, product shot, "take as long as you need" | Blender + Cycles, offline | `references/blender.md` |
| Something that runs in a web page | Three.js, often with assets baked in Blender | `references/realtime.md` |
| A game or drivable/walkable world | Unreal Engine | `references/realtime.md` |
| People, body motion or sound | any of the above | `references/people-motion-sound.md` |
| A prompt, or a vague brief to sharpen | | `references/prompting.md` |

Offline and real-time lead to very different builds. If the request leaves it open and context does not settle it, ask; it is the one question worth asking up front.

Check what is installed (`blender --version`; on macOS `/Applications/Blender.app/Contents/MacOS/Blender`), the version, and the GPU. Write API calls for that version. Ask before large downloads or anything that costs money.

## The workflow

### 1. References before geometry
Collect or ask for pictures of how the scene should look. Then, for **every important object**, look at photos of a real one before modelling it. "A window" from memory gives a generic window; a photo gives frame depth, putty lines, uneven paint and dirt in the corners.

Get at least one hero reference for the subject, plus ones for light, materials and scale. Use measured dimensions where they exist.

Write a short look brief from them: time of day, the one main light source, lens, palette, real dimensions in metres, and 3-5 specific imperfections. Take light, material and wear from references, not someone else's composition.

### 2. Ugly blockout
Boxes only. Settle camera, framing, scale and timing. It should look bad: at this stage any change takes minutes. No materials, no detailed models. Show it to the user as a contact sheet or short clip and get agreement on camera and motion, since everything later depends on them.

Check silhouette, sight lines and scale, then **lock the camera** before adding detail. Layer the shot: foreground, midground, background.

Block to real dimensions. Wrong scale quietly breaks depth of field, fog, light falloff and cloth.

### 3. Motion and camera
Use motion capture or a motion model for people; keyframes alone look robotic. Give a hand-held camera a small, smooth shake. If something is meant to be frightening or impressive, show less of it.

### 4. Real assets
Swap boxes for scans and scanned PBR textures, starting with whatever is closest to the camera. Hand-model only what has no scan. Build detail in three levels, largest first: main forms; secondary forms (props, trim, hardware); then wear, chips, seams, screws and stitching. Record source, author and licence for each asset as you add it.

### 5. Physics
Cloth, curtains and clothing must fold, sag and collide. Check contact closely: limbs through blankets are the classic failure. Bake before any check that skips frames.

### 6. Light and air
Start from **one motivated source**: a window, a lamp, the sun. Add a second only when you can say what it is in the world. Match the reference for direction, softness, colour temperature and shadow length. Let parts of the frame go dark. Add thin haze for depth. Bright, even, clean light is what gives 3D away fastest.

### 7. Cheap checks (the gate before a full render)
0. **Lint**: finds floating objects, wrongly tagged maps, uniform roughness and unapplied scale in seconds. Fix every FAIL; look at every CHECK.
1. **Clay pass**: every frame, flat grey, evenly lit. No colour or dark corners to hide behind, so motion errors, foot sliding and clipping show.
2. **Sparse pass**: full materials and light, one frame per second. Judges light, fog, texture and time of day at a tiny fraction of the cost.
3. Fix, and repeat both until a whole pass is clean.

```bash
blender -b scene.blend --python-exit-code 1 -P <skill>/scripts/scene_lint.py
blender -b scene.blend --python-exit-code 1 -P <skill>/scripts/render_pass.py -- clay --out out/clay
blender -b scene.blend --python-exit-code 1 -P <skill>/scripts/render_pass.py -- sparse --out out/sparse
python3 <skill>/scripts/post.py sheet out/sparse out/sheet
```

The sparse pass prints the average time per frame. Its settings are reduced, so time two or three frames at final settings (`final --every 200 --out out/timing`) and tell the user the projected total before committing.

### 8. Lens finish
A real lens bends the picture slightly and a real sensor is noisy; a perfect image reads as a game. Add mild barrel distortion and grain, then compare before and after. The first attempt is usually too strong, so try half. Bloom, vignette and colour fringing are optional and should be hard to notice; add one only when the reference shows it.

### 9. Final render, then sound
Render resumable frames, never straight to video. Split across machines if the estimate is too long. Place sounds from the scene's own event times. See `references/blender.md` and `references/people-motion-sound.md`.

## The critique loop

This is where most of the quality comes from, so give it most of the time. Get a rough version working end to end, then repeat:

1. **Render** at a size where flaws are visible.
2. **Look** at the image side by side with the reference, at matching exposure. See the whole frame, then zoom into crops: hands, contacts, edges, the darkest and brightest areas, frame borders. Actually open the image. A script that ran without errors says nothing about how it looks.
3. **Name the single worst thing** that looks computer-generated, by object: "mug has no contact shadow", not "lighting could improve".
4. **Fix only that**, at its cause.
5. **Compare** old and new from the same camera and frame. Keep the change only if it is better.

When you think it is finished, treat it as the first draft. If the user permits subagents, give a fresh one only the renders and the brief, and ask it to list what looks fake, like a picky expert. Otherwise do that review yourself from the images alone. Then do another full pass.

Agree a stopping point: two rounds for something simple, more for a showpiece. End by telling the user what is still weak and what you could not check. You cannot watch video; judge motion from strips of consecutive frames, looking for flicker, frozen frames, brightness pops and clipping, and say that a person should watch playback.

## Why it looks fake

| Symptom | Likely cause | Fix |
|---|---|---|
| Plastic | Uniform roughness; data maps loaded as sRGB | Roughness variation; set rough/normal/metal maps to Non-Color |
| Plastic skin | No light under the surface, no fine detail | Subsurface, scanned pores, veins, nails, fine hair |
| Looks like a game | Perfect straight lines, no noise, deep focus | Lens distortion, grain, depth of field |
| Flat | Even light from everywhere | One motivated source, darker world, haze |
| CAD-like | Razor edges, exact alignment | Bevel edges 1-5 mm, small random rotations and offsets |
| Floating objects | No contact shadow, or a gap | Run `scene_lint.py`; let physics settle them |
| Smeared or stretched texture | Bad UVs, unapplied scale | Box projection or new UVs; apply scale |
| Visible tiling | One small texture repeated | Larger scan, blend two, break up with a mask |
| Banding in dark gradients | 8-bit output, no dither | Dither and grain |
| Toy-sized | Wrong scale, blur too strong, texture too large | Real metres, higher f-stop, real tile size |
| Night looks like day | World or fill too bright, exposure compensating | Lower world light first, then exposure |
| Obvious copies | Same instance repeated | Vary rotation, scale, tint; mix several scans |
| Burnt highlights | Wrong view transform | AgX, lower light power |
| Cloth jitters or bakes forever | Self-collision distance wider than vertex spacing | Keep it under half the spacing |
| Cloth slowly slides off things | Default friction too low, uneven overhang | Collider friction 40+, balance the overhang; compare first and last clay frames |
| Motion strobes | No motion blur | 180-degree shutter |

## Working habits

- **The script is the source.** Build the scene from a rerunnable script that starts empty, with fixed random seeds, so a fix never depends on hidden state and versions are comparable.
- **Name every object.** Critique and edits need something to point at.
- **Change one thing at a time.** For a tweak, leave everything else exactly as it was.
- **Make failures loud.** Always pass `--python-exit-code 1`, before `-P`; otherwise Blender exits 0 after a Python error.
- **Verify numerically what eyes miss** with `scene_lint.py`. It judges mistakes, not beauty; a clean lint is where looking starts.
- **Do not fake a missing asset** the user expects to be real (a logo, a product). Ask.

## Bundled files

- `scripts/realism_kit.py`: Blender helpers for materials, soft edges, cloth, light, fog, camera shake.
- `scripts/render_pass.py`: clay, sparse and final passes; resumable and splittable.
- `scripts/scene_lint.py`: checks a .blend for common realism mistakes.
- `scripts/post.py`: contact sheets, lens and grain finish, before/after images.
- `scripts/example_scene.py`: small complete scene. Run it to check an install or copy its structure.
- `assets/lensGrainPass.js`: the lens finish for Three.js.
- `references/sources.md`: where each piece of advice comes from and how far to trust it.
