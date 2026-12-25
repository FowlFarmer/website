# Yosemite Point scene: handoff

For a Claude Code session on the laptop, carrying on from a cloud session. Read this first, then
[yosemite-point-plan.md](yosemite-point-plan.md) for the original plan (its scoring, references and self-prompt).
Written 25 December 2026. Branch: `claude/clever-turing-gh7oua` (off `devel`; no pull request).

## What the owner wants

The quests page (`/quests`) shows a seated figure in a KERIA jacket with six holographic tails, beside a quest card. The
old ground and Fuji photo behind him are being replaced by the view from **Yosemite Point at sunset, with Half Dome**.

- **Quality bar, in their words:** "as realistic as possible, as if it was real life"; "2026 level graphics. Think forza
  level or black myth wukong"; "blazing fast on a web". An earlier, procedurally made version was rejected as "lightweight
  3d js scene or early 2000s game". Asked for by name: proper normal mapping, materials, colour grading, better lighting.
- **Stays:** the figure, the tails, the quest card.
- **Foreground:** very clean. No trees, props or random things clipping in. They dislike oddly placed trees.
- **Ledge:** must keep shrinking away on scroll, as it does now.
- **Viewpoint:** Yosemite Point was their choice; they have been there and like its ledge.
- **Home page:** keeps Fuji and the Lawson store.
- No pull request unless asked. The repo is public, so keep personal details out of it.

## Where it stands

| Part | State |
| --- | --- |
| Composition, scroll, home ↔ quests crossfade | Built. Composition approved at the blockout |
| Ledge: scanned rock, colour + light + normal maps, live sun and sky | On the branch, seen in the page at 1280×720 |
| Sky: a real evening photo, graded | On the branch, seen in the page at 1280×720 |
| Figure: traced shade, rim light; anti-aliasing for him, tails and ledge | On the branch, seen in the page at 1280×720 |
| **Mountains with scanned rock, trees and boulders** | **Script on the branch; full render not in the page yet** |

**The page still shows the previous mountains** (procedural rock and cone-shaped trees): `terrain.glb`, `terrain.webp` and
`terrain-mobile.webp`. Don't judge the scene until they're replaced. A 968-pixel test crop of the new ones looked close to
a photograph.

The cloud session was still rendering the new mountains when this was written. Look at `git log` first: if a commit after this
file's says it adds them, skip step 2 below.

## Set up on the laptop

**Disk space first.** The Mac had about 2.3 GB free when last checked. The scans need 1.7 GB, and a clone with
`node_modules` about 800 MB, so free up 5 GB or so before starting.

Already on the Mac from the cloud session:

- `~/yosemite-render/venv`: Python 3.13 with Blender's package (`bpy` 5.3.1), rasterio, pyproj, scipy, pillow, OpenEXR.
- `~/yosemite-render/work`: the `WORK` folder, holding `elevation.npz` (the lidar, already fetched) and old test renders.
- `~/yosemite-render/build-yosemite.py`: an **old** copy. Use the one in the repo.
- `~/Downloads/yosemite-references/`: six photos of the real place at sunset to judge against. `near-north-dome.jpg` is
  closest to our angle.

```bash
git clone -b claude/clever-turing-gh7oua git@github.com:FowlFarmer/website.git
```

```bash
cd website && npm install
```

```bash
npx vite --port 5199
```

Then open <http://localhost:5199/quests>. The frame rate shows at the top left on the dev server.

## Next steps

Below, `PY` is `~/yosemite-render/venv/bin/python` and `WORK` is `~/yosemite-render/work`.

**1. Fetch the scans, and make the figure's plain copy** (once):

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work scans
```

```bash
node scripts/assets/plain-kitsune.mjs ~/yosemite-render/work/plain.glb
```

**2. Bake everything.** `optimize-yosemite.mjs` packs all the parts at once, so `WORK` needs every one of them. Order matters
twice: `sky` before `terrain` or `test` (previews are drawn against it), and `shelf` before `figure`.

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work sky
```

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work grain
```

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work shelf ~/yosemite-render/work/plain.glb 0.8
```

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work figure ~/yosemite-render/work/plain.glb
```

Try a crop of the mountains before the full thing (left, right, top, bottom as fractions; scale; samples):

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work test 0.35,0.78,0.38,0.92 0.4 12
```

It writes `WORK/test.png`. When that looks right:

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work terrain
```

The script uses the Mac's graphics chip by itself. An older, simpler version's test crops took 7 to 20 seconds there, after a
one-time two minutes of preparing Blender. **The scanned version has never run on the Mac**: its memory use and full-render
time there are unknown. On the cloud machine's 4 processor cores a full render is a matter of half an hour or more.

**3. Pack it for the page:**

```bash
node scripts/assets/optimize-yosemite.mjs ~/yosemite-render/work
```

Then copy the new file sizes into `EXPECTED_BYTES` in `src/components/sceneFiles.js`; the loading bar counts with them.

**4. Look, and tune.** Compare with the reference photos. Most tuning needs no new render:

- `build-yosemite.py WORK grade` redoes exposure, contrast, colour and **haze** from the last render, in about a minute.
  Knobs: `EXPOSURE`, `AIR`, `develop()`.
- Sky: `SKY_EXPOSURE`, `SKY_SHIFT` (turns it), and `sky()`, then rerun `sky`.
- Ledge: `sunColor`, `skyColor`, `horizonColor` and the granite tint in `yosemiteGranite.js`, live in the page.
- Figure: `wearShade()` and the `shelf` lights in `kitsuneRig.js`, live in the page.

**5. Check** on desktop, ultrawide, a phone shape, both ends of the mouse sway, scrolled down, and home → quests → home. With
the dev server running:

```bash
node scripts/dev/shoot-quests.mjs /tmp desk 1600 900 rest,left,right,scroll700
```

```bash
node scripts/dev/shoot-quests.mjs /tmp wide 1720 720 rest
```

```bash
node scripts/dev/shoot-quests.mjs /tmp phone 390 844 rest
```

**6. Measure speed.** This has never been done on real hardware, and it's half the brief. `scripts/perf/README.md` explains
the tools. The likeliest costs are the 4× anti-aliasing in `createGlowLayer` (`kitsuneHologram.js`), then the ledge's shader.

```bash
node scripts/perf/frame-rate.mjs --path /quests --mode uncapped
```

**7. "3D off" stills.** With 3D off, the quests page still shows the old Fuji pictures. They need recapturing (plan, step 5).
The owner hasn't yet said to start this, so ask.

## How it works

- **Mountains:** real USGS 1 m lidar, resampled around the viewpoint so detail lands where the screen needs it. Light is
  path-traced once from the viewpoint and projected back onto the mesh, so the page draws it unlit, which is cheap. It only
  has to survive a small mouse sway.
- **Render, then grade:** `terrain` saves linear light plus distance to `terrain.exr`. Haze and colour go in afterwards.
- **Ledge:** millions of points displaced with scanned rock, baked to three maps on a 40,000-triangle mesh. The page adds a
  tiled fine grain and works out sun, sky and mica glints live.
- **Figure:** `figure-light.bin` holds two bytes for each of his points: how much sun and how much sky reach it.
- **Sun and sky agree:** one sky photo lights the bake and is what the page shows. It's turned so its sun matches ours, then
  the visible part is shifted (`SKY_SHIFT`) for better clouds.
- **Sources:** scans and sky are from Poly Haven (CC0); lidar is public domain.

| File | What it does |
| --- | --- |
| `scripts/assets/build-yosemite.py` | Every bake. Stages: `fetch scans sky grain shelf figure test terrain grade` |
| `scripts/assets/optimize-yosemite.mjs` | Packs the results into `public/models/yosemite` |
| `scripts/assets/plain-kitsune.mjs` | A copy of the figure that Blender can read |
| `scripts/dev/shoot-quests.mjs` | Screenshots of the loaded scene |
| `src/components/scene/yosemiteBackdrop.js` | Draws the mountains and sky; sway, haze, vignette |
| `src/components/scene/yosemiteGranite.js` | The ledge's material |
| `src/components/scene/yosemiteFiles.js`, `sceneFiles.js` | What's downloaded, and its size |
| `src/components/scene/kitsuneLoad.js` | Loads the figure, ledge and shade |
| `src/components/experience/kitsuneRig.js` | Figure, tails, lights, and the ledge's scroll |
| `src/components/CherryBlossomScene.jsx` | Puts it together; crossfades from home |

## Learned the hard way

- Procedural rock and trees read as an old game however well they're lit. Scans and photos are what changed that.
- Lidar can't see sheer walls: they came out furry until relaxed and re-carved (`carve()`).
- Half Dome from the photos: a flat, sheer face; a black streak from the brow about a third of the way across; fine vertical
  streaks; fresh, pale gold rock to the right of it; greyer low down. Dusk haze is blue-lavender, and the sky muted.
- Crack patterns made with Voronoi noise look like dried mud. Avoid.
- The ledge is capped at 0.86 brightness so the tails' bloom doesn't catch it. Keep it under the bloom threshold (0.9).
- On a phone, the ledge is narrowed about him (`PHONE_SHELF_WIDTH`), or its cut-off left end shows.
- Poly Haven's tree files also hold loose twigs. `scanned()` picks objects by name to skip them.
- Black trees against pale rock looked like cut-outs. Ground cover, scrub and lifted shadows fixed it.
- The site turns 3D off if loading takes over 10 seconds; the screenshot script switches that limit off.

## Not verified

- Frame rate on any real graphics chip or phone.
- The new sky, ledge and figure light on ultrawide, phone, mouse sway, scroll, or the crossfade. The earlier version passed all
  of these.
- The new mountains at full size, or in the page at all.
- Download size against the plan's budget (2.5 MB desktop, 1.2 MB phone) once the new mountains are in.

Known and unfixed: on phones the quest card covers most of Half Dome.
