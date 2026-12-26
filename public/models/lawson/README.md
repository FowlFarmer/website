# The Lawson under Mount Fuji: website assets

The home scene (`src/components/CherryBlossomScene.jsx`) is drawn in three.js by one camera: the sky
and mountain, then the store's street, then the falling petals.

| Files | What | Made by | Drawn by (`src/components/scene/`) |
|---|---|---|---|
| `../fuji/terrain.bin`, `relief*.webp` | Mount Fuji from real elevation data, with its low sun, shadows, open sky, and its snow and rock from a satellite | `scripts/assets/fetch-fuji-snow.py`, `bake-fuji-terrain.py` | `fujiTerrain.js` |
| `../fuji/sky*.webp`, `dusk-environment.hdr` | A real evening's clouds, photographed and graded, which drift; and that sky, small, for light and reflections | `scripts/assets/bake-dusk-sky.mjs` | `duskSky.js`, `duskPhoto.js` |
| `lawson-dusk.glb`, `rider-light.bin` | The store and its street, and the light on them and the rider | `scripts/blender/bake_lawson_dusk.py`, `scripts/assets/pack-lawson-dusk.mjs` | `lawsonStreet.js`, `bakedLight.js` |
| `town*.webp` | The houses and trees behind and the inside of the shop, path-traced once from where the camera stands and stood up at their real distances | `scripts/blender/render_town.py`, `render_shop.py`, `scripts/assets/pack-lawson-town.mjs` | `lawsonTown.js` |
| the same files | The cars, bicycles, poles, guards and notices on the tarmac, done the same way, and their shadows on it (in `lot.webp`) | `scripts/blender/render_forecourt.py`, `scripts/assets/draw-street-signs.py` | `lawsonTown.js` |
| `solid.glb`, `things.glb` | What stands on the street, as models: only what the view can ever show of each. The Swift's colour and light are in its corners; the rest wear pictures of theirs | `scripts/blender/render_forecourt.py` (`solid:`, `model:`), `scripts/assets/pack-solid.mjs`, `pack-models.mjs` | `solidThings.js` |
| in `lawsonTown.json` | The washing on the houses, as cloth, and where their stoves smoke | `scripts/blender/house_clutter.py`, `scripts/assets/pack-lawson-town.mjs` | `lawsonTown.js`, `wind.js` |
| `edge.webp` | The road's edge, level as the real one's is: slotted drain, footway, old blocks, gratings, worn line; drawn into the ground | `scripts/assets/draw-road-edge.py` | `lotSurface.js` |
| `lot.webp`, `shade.webp`, `asphalt-*.webp` | The car park's light and paint, the shadows everything casts on it, and its surface | the same two | `lotSurface.js` |

## The sky

The clouds are a real evening's: a photographed panorama, graded to the scene's violet and peach
(`bake-dusk-sky.mjs`), laid on a sheet a few kilometres up and slid along it by the wind (`duskPhoto.js`).
Slid far it would stretch, so every minute and a half it fades into itself further back. The cloud about
Fuji, from 1,700 to 2,500 m, is worked out in three dimensions, since the mountain stands up through it
(`lowCloud.js`): marched into a panorama, a few rows a frame (`skyPanorama.js`). The haze between the viewer
and the mountain is the sky's own (`airLeft` and `airGlow` in `duskSky.js`), so its foot fades toward
what's behind it.

## The light

There are no three.js lights on the street. Blender's Cycles works out the light from the ceiling
lamps, the signs and the dusk sky, bounces and soft shadows included, and it ships as a colour a
vertex (and a picture for the ground). So moving the store, rider or props means baking again. The sky
and the lamps bake apart, and `pack-lawson-dusk.mjs` balances them (`SKY`, `LAMPS`), so the mood
changes without a new bake.

The damp asphalt mirrors the street through a second, half-size drawing of it. The bloom round the
lamps is three soft quads. Glass is alpha-blended: transmission re-renders the whole store every
frame. Meshes are quantized over their own bounds, a third of a millimetre across the shop, which
keeps the sign's thin layers from z-fighting.

## Regenerating

```sh
WORK=/tmp/lawson && mkdir -p $WORK/bake
python3 scripts/assets/fetch-fuji-snow.py $WORK/snow.npy                      # needs rasterio, pyproj, scipy
python3 scripts/assets/bake-fuji-terrain.py <folder of terrarium tiles> $WORK/snow.npy   # and Pillow
python3 scripts/assets/draw-shop-art.py NotoSansJP.ttf $WORK
node scripts/assets/bake-dusk-sky.mjs belfast_sunset_puresky_8k.hdr
node scripts/assets/pack-lawson-dusk.mjs --unpack $WORK
blender -b --python-exit-code 1 -P scripts/blender/bake_lawson_dusk.py -- \
  $WORK/store.glb $WORK/rider.glb public/models/fuji/dusk-environment.hdr $WORK/bake 128
# The town: a few minutes. TREES holds Poly Haven's 1k .blend scans; TEXTURES its surfaces and props (Sources, below).
SKY=public/models/fuji/dusk-environment.hdr; TOWN="blender -b --python-exit-code 1 -P scripts/blender/render_town.py --"
$TOWN trees $SKY $WORK 32 $TREES/pine_tree_01.blend pine_tree_01_{a,b,c}_LOD0
$TOWN trees $SKY $WORK 32 $TREES/fir_tree_01.blend fir_tree_01_{a,b,c}_LOD0
$TOWN trees $SKY $WORK 32 $TREES/tree_small_02.blend tree_small_02_LOD0 tree_small_02_LOD0:bare
$TOWN houses $SKY $WORK 28 $TEXTURES 4096
$TOWN shop $SKY $WORK 24 $TEXTURES 2048 $WORK
# What's on the tarmac. CARS holds the models (Sources): canter, fit, swift, carry and jimny.glb.
# $WORK/rider.glb and $WORK/bake/store-dusk.glb are from above; TEXTURES needs each scan's _diffuse, _rough and _disp.
mkdir -p $WORK/forecourt && python3 scripts/assets/draw-street-signs.py NotoSansJP.ttf $WORK
python3 scripts/assets/draw-road-edge.py $TEXTURES NotoSansJP.ttf public/models/lawson/edge.webp      # needs numpy
$TOWN forecourt $SKY $WORK/forecourt 40 $TEXTURES 4200 $WORK $CARS $WORK/bake
mkdir -p $WORK/solid && $TOWN forecourt $SKY $WORK/solid 80 $TEXTURES 4200 $WORK $CARS $WORK/bake solid:swift
node scripts/assets/pack-solid.mjs $WORK/solid/solid.glb
# The rest as models, a few at a time (memory): $TOWN forecourt ... $WORK/models 48 ... "model:lorry" "model:kerb 0" ...
node scripts/assets/pack-models.mjs $WORK/models
node scripts/assets/pack-lawson-town.mjs $WORK $WORK $WORK/forecourt
node scripts/assets/pack-lawson-dusk.mjs $WORK/bake <asphalt folder> $WORK $WORK/forecourt
```

Then save new still backdrops from the dev server with `?sceneCapture` in the address, once at a
desktop size and once at a phone's.

## Sources

- **Elevation:** AWS Open Data "Terrain Tiles" (terrarium, z13, x 7250-7256, y 3230-3236), whose data
  for Japan comes from the Geospatial Information Authority of Japan.
- **Snow and rock:** contains modified Copernicus Sentinel data 2022 (Sentinel-2, 12 April), free to use
  with that credit; read from AWS Open Data.
- **Sky:** Poly Haven, "Belfast Sunset (Pure Sky)", CC0.
- **Asphalt:** Poly Haven, "asphalt_02", CC0.
- **Trees:** Poly Haven scans "pine_tree_01", "fir_tree_01" and "tree_small_02", CC0.
- **Houses and yards:** modelled in `render_town.py`, with Poly Haven's scans, all CC0. Surfaces (1k JPGs):
  "worn_mossy_plasterwall", "worn_plaster_wall", "weathered_planks", "wood_planks_grey",
  "worn_corrugated_iron", "corrugated_iron_02", "rusty_corrugated_iron", "rusty_painted_metal",
  "rusty_metal_02", "rusty_metal_shutter" and "roof_07". Things (1k glTF, in `props/<name>/`):
  "covered_car", "propane_tank", "plastic_crate_01" to "_03", "ladder_sectioned_01", "trashbag",
  "metal_trash_can", "utility_box_01", "power_box_01", "plastic_monobloc_chair_01", "barrel_03",
  "weed_plant_02", "nettle_plant", "cardboard_box_01", "old_tyre" and "planter_box_01".
- **Vehicles**, from Sketchfab by way of the Objaverse collection, and shipped only as pictures: "Mitsubishi Fuso
  Canter" (raedalmaharmah6), "Honda Fit" (topfrank2013), "Suzuki Swift" (CasacadeOperations), "Suzuki Carry
  Minivan" (ProPolyModels), and a scan of a real "SUZUKI Jimny JA11" (higan69). All CC BY 4.0.
- **The road's furniture:** modelled in `render_forecourt.py` after photographs of the real things (the power line
  after Wikimedia Commons' "Distribution transformer in Japan" and "Utility poles in Japan", its heights after Tokyo
  Electric's rules for sharing poles; the road's edge after its photographs of this very shop, "河口湖駅前店"), and surfaced with Poly
  Haven's scans, CC0: "brushed_concrete", "concrete_layers", "blue_metal_plate",
  "green_metal_rust", "rusty_metal_04", "rusty_metal_05", "weathered_pvc_tank" and "rubberized_track", each with its
  height map; and its "hand_truck". The signs are drawn by `draw-street-signs.py` (Noto Sans JP); names and numbers made up.
- **The shop's print:** banners, posters, packets and lettering are drawn by `draw-shop-art.py`, set in
  Noto Sans JP (SIL Open Font License). LAWSON is its owner's trade mark.
- **Store:** the photo-referenced Lawson in `assets/store/originals/lawson-mobile.glb`
  (`optimization-report.json` describes it). The street around it is modelled in the bake script.
