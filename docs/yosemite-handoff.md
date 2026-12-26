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
- **Cliff he sits on:** like Taft Point or the edge of El Capitan: a slab jutting over the drop, on a sheer jointed wall. Held to a
  higher standard than the background.
- **Sky:** light blue, with real high cirrus and some of the sunset's fire on it, all but still; before it a few very thin low clouds,
  simulated live. (Earlier skies were turned down: deep blue, too orange, heavy cloud.)
- **Light:** low and raking from the right, so every ridge is lit and throws a long shadow leftward. A lower sun, that left only Half Dome
  lit, was turned down for losing that. Lit rock runs from gold to orange; shaded rock is plum or rosy, never grey.
- **One sun, one sky.** Mountains, ledge, sky and clouds all take their light from behind the viewer, to the right. The live clouds light
  only themselves: the mountains' light is baked, so nothing live is cast on it.
- **Photographs never light the rock, but keep its real stains.** Shape comes from the lidar, light from our one sun. A dark place is the
  rock's own if photographs in every light show it: Half Dome's black stain is. Scrubbing it out was turned down.
- Before each fix, question the whole pipeline from first principles, not only the flaw at hand.
- **Full render resolution** (pixel ratio up to 2) for now. Speed gets one thorough pass once the features are done.
- **Scroll:** one homogenised camera move that shows the scale: backwards and round, one way only, Half Dome going off to the left.
- **Viewpoint:** Yosemite Point was their choice; they have been there and like its ledge.
- **Home page:** keeps Fuji and the Lawson store.
- No pull request unless asked. The repo is public, so keep personal details out of it.

## Where it stands

| Part | State |
| --- | --- |
| Composition, scroll, home ↔ quests crossfade | Built. Composition approved at the blockout |
| Ledge: whole scanned rocks set together like Taft Point, path-traced light baked on (`build-ledge.py`) | In the page |
| Dry grass blowing in the wind (`yosemiteGrass.js`); the tails' glow on the rock (`yosemiteLedge.js`) | In the page |
| High sky: ambientCG's `DaySkyHDRI015B` (CC0), turned so its sun is the mountains' (`sky` stage) | Baked: `sky.webp` |
| Low clouds: one layer of live volume (`yosemiteClouds.js`), lit through `sky/cloudLight.js` | In the page |
| Air: Rayleigh haze | Baked into `terrain.webp` |
| Valley mist | In the page |
| Scroll: the camera's flight (`yosemiteFlight.js`), wide screens only | In the page |
| Figure: traced shade, rim light; anti-aliasing for him, tails and ledge | On the branch, seen in the page at 1280×720 |
| Mountains: Half Dome's face from a photo, scanned rock elsewhere, real trees | In the page |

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
cd website && git submodule update --init && npm install
```

(Without the submodule, every page fails with a 500 for `Self.jsx`.)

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
~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work photos
```

```bash
node scripts/assets/plain-kitsune.mjs ~/yosemite-render/work/plain.glb
```

**2. Bake.** Put `python3 scripts/assets/gently.py` in front of anything heavy: it keeps the laptop usable, on the slow
cores, pausing often and stopping while memory is short (`--duty`, `--spare`). Bake the ledge before `figure`.

The ledge has a script of its own. `fetch` gets its two scans (340 MB), `still` renders it as the page's camera sees it (get the
owner's OK on one before a full bake), and `bake` makes everything the page needs (2048 for a draft, 3 minutes; 4096 for the page):

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-ledge.py ~/yosemite-render/work fetch
```

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-ledge.py ~/yosemite-render/work still /tmp/ledge.png 1 0.5
```

```bash
python3 scripts/assets/gently.py ~/yosemite-render/venv/bin/python scripts/assets/build-ledge.py ~/yosemite-render/work bake 4096
```

Then his own shade, which needs the ledge:

```bash
~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work figure ~/yosemite-render/work/plain.glb
```

The mountains: `layout` works out the ground, trees and rock shapes (about 2 minutes; rerun it after changing any of those,
but not for materials or light), `test` renders a crop (left, right, bottom, top as fractions; scale; samples) and `terrain`
the whole thing, in 8 strips. Stopped, `terrain` carries on from the last finished strip that's newer than `layout.npz`; delete
the strips after changing materials or light. **Get the owner's OK on a test still before the whole render.**

```bash
python3 scripts/assets/gently.py ~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work layout
```

```bash
python3 scripts/assets/gently.py ~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work test 0.2,0.86,0.3,0.97 0.4 20
```

```bash
node scripts/dev/sky-snap.mjs /tmp/snap.png 700 0.2,0.86,0.3,0.97 ~/yosemite-render/work/test-cut.png
```

(The last puts the test under the page's own sky; it needs the dev server.)

```bash
python3 scripts/assets/gently.py ~/yosemite-render/venv/bin/python scripts/assets/build-yosemite.py ~/yosemite-render/work terrain
```

The whole `terrain` render took 20 minutes on the Mac, limited by `gently.py`.

**3. Pack it for the page:**

```bash
node scripts/assets/optimize-yosemite.mjs ~/yosemite-render/work
```

To pack only some parts and leave the rest as they are, name them: `... ~/yosemite-render/work 64000 terrain` (any of
`terrain,shelf,figure`).

Then copy the new file sizes into `EXPECTED_BYTES` in `src/components/sceneFiles.js`; the loading bar counts with them.

**4. Look, and tune.** Compare with the reference photos. Most tuning needs no new render:

- `build-yosemite.py WORK grade` redoes exposure, contrast, colour and **haze** from the last render, in about a minute.
  Knobs: `EXPOSURE`, `AIR`, `develop()`.
- High sky: `SUNSET` in `build-yosemite.py`, then its `sky` stage (about 40 s) and `optimize-yosemite.mjs WORK 71000 sky`. Its turn follows `SUN`:
  don't pick a prettier side of the capture, or its light stops agreeing with the rock.
- Low clouds, live in `yosemiteClouds.js`: `SUN` and `LIT`, `WIND`, `START` (the moment it opens on), `LENS`,
  `KINDS` (count, shape, density: the owner's own, set with the `clouds` sliders that the page shows anywhere but the live site), `weather()` for where the banks are, `banks()` for their shape. Judge several moments, not one: `sky-snap.mjs OUT.png SECONDS`.
- Mist: `mist` in `yosemiteBackdrop.js`.
- The ledge: `ROCKS` in `build-ledge.py`: which scans, where, how turned and sized, in metres about his seat; `SUN` for its light.
- The tails' glow on the rock: `TAIL_GLOW` in `kitsuneRig.js`. The wind in the grass: `gust()` in `yosemiteGrass.js`.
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
SITE=http://localhost:5199 node scripts/perf/frame-rate.mjs --path /quests --mode uncapped
```

**7. "3D off" stills.** With 3D off, the quests page still shows the old Fuji pictures. They need recapturing (plan, step 5).
The owner hasn't yet said to start this, so ask.

## How it works

- **Mountains:** real USGS 1 m lidar, resampled around the viewpoint so detail lands where the screen needs it. Light is
  path-traced once from the viewpoint and projected back onto the mesh, so the page draws it unlit, which is cheap. It only
  has to survive a small mouse sway.
- **Render, then grade:** `terrain` saves linear light plus distance to `terrain.exr`. Haze and colour go in afterwards.
- **Ledge:** two Poly Haven scans kept whole (a boulder three times over, a cliff twice), with rubble and grass where they'd gather.
  `bake` drops what the page's camera never sees (`STOPS`, which must match `yosemiteFlight.js`), thins the rest to about 65,000
  triangles, and bakes the finished light onto it from the full scans. So the page only looks it up, and adds the tails' glow.
- **Grass:** only where the owner chose, spot by spot (`kept()` in `build-ledge.py`); anywhere else, above all on a slope, was "growing hairs". One blade, drawn once for each line of `grass.bin`; gusts roll across it in the vertex shader.
- **Air:** `grade` works out, step by step, which air the evening sun reaches past the cliffs to the west (`sunlit_air()`): blue where
  it's in shade, gold where it's not.
- **Figure:** `figure-light.bin` holds two bytes for each of his points: how much sun and how much sky reach it.
- **Half Dome:** two real photographs laid onto the lidar through their own solved cameras (`walls` stage): its face from near North Dome
  (`FACE`), the layered dome behind from by Glacier Point (`DOME`, solved from the skyline to 3 pixels). Thin dark lines are cut in as cracks
  (`relief_of_photo()`). The face stays flat; only the pillars at its left stand out.
- **Bare rock no photograph shows** wears a piece of the dome's own (`bare.png`, cut in `walls()`), at two sizes, colour and depth: `open` in
  `picture_of()` says where. A plain fill, or a photograph seen edge on, reads as smooth paint, and the owner spots it at once. To find such
  places, colour the view by where its rock comes from, and mark where the finished picture has little contrast at 1 to 7 pixels.
- **Light on the mountains:** `SUN`, `SUNLIGHT`, and `skylight()`: a rosier evening than the sky shown, for plum shadows. The page finishes
  the colours as it draws (`yosemiteBackdrop.js`), so those can be changed without rendering. The blue of distance is `AIR`, in `grade`
  (2 minutes); its strength was settled with the owner.
- **Every other cliff and far ridge:** scanned cliffs, whose heights shape the ground as well as colour it (`CLIFFS`, `relief_of()`).
- **Sky:** the clouds are real volumes: at each step along a ray, the light left after the cloud between there and the sun is read from a shared
  block (`cloudLight.js`), and coloured as the high sky's own clouds are. They're drawn a few rows a frame into a panorama.
- **One camera:** the pointer turns the ledge's camera (`turnCamera()` in `kitsuneRig.js`, 3.8 degrees each way) and the mountains
  turn with it, scaled for the two lenses, so they slide behind him as far as they really would. `SHELF_SWING` and `SHELF_EASE`
  tune the feel. `shoot-quests.mjs` holds the sway still, so check it in the page.
- **Sources:** scans are from Poly Haven (CC0). Half Dome's face is "Half Dome from near North Dome September 27 2025" by
  Rinaldo21, and the dome is "Half Dome late October 2024", both Wikimedia Commons (CC0). The lidar and the aerial photograph (NAIP) are USGS, public domain.

| File | What it does |
| --- | --- |
| `scripts/assets/build-yosemite.py` | Every bake. Stages: `fetch scans photos relief layout test terrain grade figure` |
| `scripts/assets/build-ledge.py` | The ledge: `fetch still bake` |
| `scripts/assets/gently.py` | Runs a heavy command without hogging the computer |
| `scripts/assets/optimize-yosemite.mjs` | Packs the results into `public/models/yosemite` |
| `scripts/assets/plain-kitsune.mjs` | A copy of the figure that Blender can read |
| `scripts/dev/shoot-quests.mjs` | Screenshots of the loaded scene |
| `src/components/scene/yosemiteBackdrop.js` | Draws the mountains and sky; sway, haze, vignette |
| `src/components/scene/yosemiteClouds.js` | The sky and its moving clouds |
| `src/components/scene/yosemiteFlight.js` | The camera's move as the page scrolls |
| `scripts/dev/shoot-flight.mjs` | Stills along that move, at the screen's full resolution |
| `scripts/dev/sky-snap.mjs` | A still of the sky, alone or behind a test render |
| `src/components/scene/yosemiteLedge.js`, `yosemiteGrass.js` | The ledge's material; its grass |
| `src/components/scene/yosemiteFiles.js`, `sceneFiles.js` | What's downloaded, and its size |
| `src/components/scene/kitsuneLoad.js` | Loads the figure, ledge and shade |
| `src/components/experience/kitsuneRig.js` | Figure, tails, lights, and the ledge's scroll |
| `src/components/CherryBlossomScene.jsx` | Puts it together; crossfades from home |

## Learned the hard way

- Procedural rock and trees read as an old game however well they're lit. Scans and photos are what changed that.
- Lidar can't see sheer walls: they came out furry until relaxed and re-carved (`carve()`).
- Half Dome from the photos: a flat, sheer face; a black streak from the brow about a third of the way across; fine vertical
  streaks; fresh, pale gold rock to the right of it; greyer low down. Dusk haze is blue-lavender, and the sky muted.
- Light rays and a glow behind the dome looked corny: one low sun behind the viewer is the look. Not purple, not too orange.
- Crack patterns made with Voronoi noise look like dried mud. Avoid.
- The ledge is capped at 0.86 brightness so the tails' bloom doesn't catch it. Keep it under the bloom threshold (0.9).
- On a phone, the ledge is narrowed about him (`PHONE_SHELF_WIDTH`), or its cut-off left end shows.
- Poly Haven's tree files also hold loose twigs. `scanned()` picks objects by name to skip them.
- Black trees against pale rock looked like cut-outs. Ground cover, scrub and lifted shadows fixed it.
- The site turns 3D off if loading takes over 10 seconds; the screenshot script switches that limit off.

- Rock sculpted from maths looks like clay, even wearing scanned photos. So do pieces of a scan wrapped on blocks. Whole scans, untouched,
  are what passed for real.
- Baking from many objects tries every pixel against each: join the small ones first.
- Clouds with crisp edges and strong colour look painted, however good their light. Real ones are thin vapour: soft at every edge, see-through,
  with air before them. Compare fine contrast at each size with a photograph's (difference of blurs, 1 to 32 pixels): it caught this at once.
- A plain gradient behind real clouds was spotted at once.

## Not verified

- Speed, properly. Rough readings on the Mac, with Blender open: about 17 frames a second at full Retina, 30 at normal resolution. The
  figure and tails were the heaviest part when last taken apart. The page drops itself to 30 if it can't hold 60.
- A real phone.

A frame at 2880x1800 took about 15 ms of the graphics chip, nearly all of it whole-screen passes round the tails' glow, not the tails. Now
`createGlowLayer` works only on the part of the screen he's in, makes the glow at a quarter of the pixels, and lays it all on in one pass:
about 8 ms, and 38 fps became 58 on the owner's Retina screen. Uncapped frame rates mislead: time several frames, then read a pixel back.

Downloads for this scene: about 4.7 MB on desktop, 2.0 MB on a phone (the plan's budget: 2.5 and 1.2), without the figure and tails.
The ledge is 2.9 MB of it.

Known and unfixed: on phones the quest card covers most of Half Dome.

## Phones

The same camera as desktop's (`yosemiteFlight.js`), with stops of its own while the phone is upright (`UPRIGHT`): how high it
stands is worked out from the screen's shape, so the view stays level and never looks under the mountains' picture. On its
side a phone takes desktop's. The ledge's bake keeps only what those cameras see, so a new stop goes in `STOPS` or `UPRIGHT`
in `build-ledge.py` too, and then it's baked again. With 3D off, phones still show the old stills.
