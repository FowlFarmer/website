# Prompting for 3D work

Use this to write a prompt for someone, to sharpen a vague brief before building, or to plan a long unattended run. Origins are in `sources.md`.

## What makes the difference

1. **Ask for polish explicitly.** Opus 5.6 keeps visual work simple unless told otherwise. Anthropic found that even "Make visuals look better." improved most results, at roughly 15-40% more output tokens.
2. **Say offline or real-time.** "Runs at 60 fps on a laptop" and "take as long as you need per frame" produce different programs.
3. **Attach pictures.** A photo, sketch or screenshot beats a description. Say what to take from it (light, palette, wear) and what not to (subject, composition).
4. **Replace adjectives with things that can be checked.** Adjectives land on the default look; sizes, counts, colour temperature and lens do not.
5. **Set the goal and the test, not every step.** Say what good looks like and how it will be judged. Leave the method open.
6. **Name the defaults you do not want.** "Avoid the AI look" swaps one default for another. Ban specific things.
7. **Build in the review.** Require renders to be opened, the worst flaw fixed, and the result compared.
8. **Plan a detailed follow-up.** The first result is a draft. "Improve it" is weak; numbered, specific notes are strong.
9. **Split the job into passes**: blockout, geometry detail, materials and light, final. Ask for a plan first, and lock the camera before detail starts.
10. **Set the bar in words**: "a professional 3D artist should be impressed."
11. **Critique with reasons.** Say what works, what fails and why, so good parts survive the next round.
12. **Bound the run.** Give a number of rounds or a time budget, and ask what is still weak at the end.

## Adjective to instruction

| Instead of | Write |
|---|---|
| realistic | 28 mm lens at 1.4 m eye height, f/2.8, one window as the only light, scanned textures within 2 m of camera |
| moody | moonlight at 7500 K from the left, the right third of the frame nearly black, thin haze |
| cinematic | 40 mm, one slow push-in over 4 s, 180-degree shutter, 2.39:1 |
| old and worn | paint chipped at hand height, one board lifted 4 mm, dust on horizontal faces only |
| cosy | one 2700 K lamp, linen throw with real folds, a half-full mug, a book left open |
| filmed by hand | 0.5 degree sway, 6 mm drift, slight barrel distortion, visible grain |
| premium product | roughness 0.35-0.4, large softbox, edges bevelled 0.5 mm, one hero move |

## Brief template

Fill what the user gave you, choose sensible values for the rest, and show the assumptions in a line or two.

```text
GOAL        One sentence: what the viewer should feel or believe.
OUTPUT      Blender/Cycles offline | Three.js 60 fps on <device> | Unreal. Resolution, fps, seconds.
REFERENCES  Hero photo, plus light, material and scale photos. What to take from each.
PLACE       Real dimensions in metres. Time of day, weather.
LIGHT       The one main source: direction, colour temperature. What stays dark.
CAMERA      Lens, height, aperture, the single move, hand-held or locked.
HERO        The object nearest camera, its material and 3 specific imperfections.
ASSETS      Scans/textures allowed, licence limits. What to do if one is missing.
NOT THIS    Banned defaults (below).
CHECKS      Blockout -> clay -> one frame per second -> final. Where to stop for my OK.
DONE WHEN   Conditions that can be judged from a render. Round or time limit.
```

Common defaults to ban, as relevant: evenly lit rooms, bloom on everything, floating particles, glowing rings, navy or purple gradient backdrop, mirror-polished floor, perfectly aligned objects, a slowly spinning hero object, spotless surfaces.

## Prompts to copy

**Full scene, unattended**
```text
Build this scene in Blender with Python, headless: <brief>.
Look at photos of the real version of each main object before you model it.
Start with grey boxes to settle the camera, scale and movement. Then get a rough version working end to end.
Spend most of your time looking at your renders: zoom in, find whatever looks most computer-generated, fix that, and compare with the previous version from the same camera. Keep a change only if it is better.
Before the full render, check every frame in flat grey, then one frame per second with full quality.
When you think you're done, treat it as a first draft: have a fresh subagent critique the frames like a picky expert, then do another full pass.
At the end, tell me what is still weak and what you couldn't check.
```

**Full scene, detailed technical version** (when you want control over the method)
```text
Build <subject> in Blender <version> through its Python API, metric units, scale 1.0. Final: <resolution>, Cycles.
Attached: hero reference, plus lighting, material and scale references. Known dimensions: <list>.
Plan first, then take as long as you need. A professional 3D artist should be impressed.

PASS 1 Blockout: simple shapes at real size. Check scale, silhouette, framing. Match the reference's lens and angle, then lock the camera and show me.
PASS 2 Geometry: large forms, then props and trim, then wear, seams and screws. Bevel hard edges. No untouched primitives, flat walls or identical copies.
PASS 3 Materials and light: scanned PBR sets on hero surfaces, procedural only for masks and variation. Data maps Non-Color. Vary roughness. Match the reference's light direction, softness, colour and shadow length.
PASS 4 Final: AgX, adaptive sampling, denoise with albedo and normal. Lens effects only if the reference has them.

After every pass: lint the file, render a low-sample draft, zoom in, compare side by side with the references, fix the worst thing, look again.
When it looks done, treat it as a first draft: a fresh subagent critiques the renders like a picky art director, then you do another full pass.
Finish by telling me what still looks weak and what you couldn't verify.
```

**Make an existing scene more real**
```text
Render the current scene and list the five things that most give it away as 3D, worst first, naming the object and the cause. Fix them one at a time with a before/after for each. Do not change the camera, layout or timing.
```

**One change only**
```text
Only change <object>: <exact change>. Leave every other object, light and the camera as they are. Render the same frame before and after.
```

**Follow-up notes** (specific, numbered, with a closing check)
```text
Good base. Next round:
1. The forest reads as daytime. Make it night: moon only, trunks fading out by 15 m.
2. The hand turns the wrong way when it picks up the phone. Match how a real wrist rotates.
3. Lens distortion is too strong. Halve it.
Then go through the one-per-second frames in order and fix anything floating, clipping or cut off.
```

## Matching effort to the job

- A small tweak: one render, one look, done. Say so, because the model checks a lot by default.
- Something people will see: at least one full follow-up round.
- A showpiece: hours. Published examples ran 5-13 hours for scenes and about 32 hours with 40 feedback notes for one creature shot. Use checkpoints the user can look at in between.
- Community runs reportedly ranged from 30 minutes to 16 hours, with the best results from long review loops.
- One reported benchmark found Sonnet 5.6 cheaper and more reliable on simpler 3D builds. Consider it for blockouts and drafts, and Opus 5.6 for the realism passes.
- For long runs, start with medium effort and raise it if results fall short.
