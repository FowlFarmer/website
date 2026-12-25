# Quests scene: Yosemite Point at sunset

> Where the work stands, and how to carry on with it: [yosemite-handoff.md](yosemite-handoff.md).

Replace the Fuji photo and the current rock ledge behind the seated figure with a real 3D view from
Yosemite Point: one clean granite shelf in front, Half Dome glowing behind, nothing else competing.

Look test: `downloads/yosemite-references/look-test.png` (offline Blender render, not yet the site).

## 1. What stays, what goes

| Stays | Goes |
|---|---|
| Seated figure, six tails, their physics, hover, chimes and glow | `cliff.glb`: rock, grass, petals baked into it |
| Quest card and all page UI | Blossom props scattered on the ledge |
| Figure's size and place on screen | Fuji photo, on the quests page only |

The home page keeps Fuji and the Lawson; that scene is a separate decision.
Falling petals: off on this page by default (sakura doesn't belong in Yosemite, and it keeps the frame clean).

## 2. The place

- Viewpoint 37.75623, -119.59290, ground 2,113 m in the lidar; the park lists Yosemite Point at 2,114 m.
- Half Dome: 5.4 km away, bearing 104°, fully clear of nearer ground.
- Terrain: USGS 3DEP 1 m lidar, 2019 (public domain); coarser elevation tiles beyond its edge.
- Allowed cheats: the shelf is designed, not surveyed. The background uses a tighter lens (22° against
  the figure's 30°), so Half Dome looks about 1.4× larger than from the same camera as the figure.

## 3. Composition rules

1. **Three planes only:** shelf, valley walls, Half Dome with sky. Each has its own value range.
2. **Half Dome sits right of centre**, clear of the quest card, rising above the figure's head.
3. **One continuous shelf** from the lower right, with a soft rounded lip. No loose rocks, grass, railing, trees or
   props. Detail comes from the surface: broad exfoliation steps, fine crystal speckle.
4. **Clean zone:** no real terrain within 400 m of the camera. That is what caused the stray slabs in the previews.
5. **No clipping at any allowed view:** every screen shape from phone to 21:9, at both ends of the mouse sway.
6. The area behind the quest card stays dark and low in contrast, so text reads.
7. Tails are the brightest, most saturated thing in frame; Half Dome comes second.

## 4. Light and colour

The view faces east, so the sun is behind the viewer. The sky opposite a sunset has its own order:

| Element | Colour | Role |
|---|---|---|
| Upper sky | `#6062BA` | cool frame for the tails |
| Mid sky | `#A87CCA` | |
| Pink band above the horizon | `#FAA0AC` | silhouettes Half Dome |
| Dusk layer at the horizon | `#9E80BA` | separates sky from land |
| Lit granite | `#F0A078` to `#FFC09A` | alpenglow |
| Shaded granite | `#6A5C92` | violet, never grey |
| Valley | `#2C2850` | rests the eye, backs the card |

- Sun low, behind and to the right, so Half Dome has a lit face and shaded folds rather than flat front light.
- The figure's key light moves to the same direction. At present it comes from ahead of him.
- The valley shadow line sits below Half Dome's base, so the light climbs the rock.

## 5. How it stays fast: bake the hard part

The camera barely moves, so expensive light is computed once in Blender and shipped as textures. The current
cliff already works this way.

| Layer | Runtime cost | Technique |
|---|---|---|
| Sky | 1 draw | Gradient plus two scrolling cloud textures; no per-pixel noise loops |
| Terrain | 1–2 draws | View-dependent polar-grid mesh, simplified with silhouette-weighted error; unlit baked textures |
| Haze | 0 extra draws | Height and distance fog in the terrain shader |
| Shelf | 1 draw | Sculpted mesh, baked light, tiling detail normal for close grain |
| Contact shadow | 0 extra draws | Baked under the figure |
| Tails and bloom | unchanged | Existing code |

**Two baked light textures** (sun only, sky only) instead of one. The shader adds them with separate colours, so
the light can shift from gold to alpenglow to blue dusk without a rebake, although shadows stay put.

**Vertical faces:** airborne lidar can't see cliff walls, so they come out as smeared streaks. Fix in Blender: smooth those
areas, then add sculpted cracks, water streaks and exfoliation from photo-scanned granite before baking.

### Budgets (targets, to be measured)

| | Desktop | Phone |
|---|---|---|
| New downloads | ≤ 2.5 MB | ≤ 1.2 MB |
| Terrain + shelf triangles | ≤ 120k | ≤ 50k |
| Added draw calls | ≤ 6 | ≤ 5 |
| Background GPU time | ≤ 2 ms | ≤ 5 ms |
| Frame rate | 60 | 60, existing fallback to 30 |

For scale, the files being replaced on this page are 1.26 MB (cliff), 0.53 MB (blossoms) and 0.28 MB (photo).

## 6. Motion and interaction

- Mouse: the shelf moves with the figure's camera; the terrain turns far less, so depth reads immediately.
- Clouds drift slowly; faint haze moves in the valley.
- Alpenglow deepens over the first few seconds on the page, then holds.
- Tail hover casts a soft tint of that tail's colour on the shelf.
- Reduced motion: everything still, final light.

## 7. Self-prompt for the build

> Build a cinematic, physically motivated golden-hour vista from Yosemite Point as a **baked-lighting, layered WebGL
> scene**. Author in linear, scene-referred colour and finish with one filmic transform and a restrained grade.
>
> **Terrain:** reproject 1 m lidar onto a camera-centred polar grid with screen-space-uniform vertex density; apply Earth
> curvature and refraction; decimate by quadric error with silhouette preservation. Treat sub-vertical faces as missing data: relax
> the heightfield, retopologise the walls, and add displaced granite with exfoliation sheets, dihedrals, and desert-varnish
> and lichen streaks aligned to gravity.
>
> **Materials:** energy-conserving granite, albedo 0.35–0.55, roughness 0.7–0.85, macro/meso/micro breakup at three
> non-harmonic frequencies, triplanar projection, no visible tiling. Conifer cover driven by slope, curvature and altitude,
> with thinning on domes.
>
> **Lighting:** path-trace in Cycles with a 1–2° sun at grazing elevation, sky irradiance, multi-bounce diffuse interreflection and
> ambient occlusion. Bake sun and sky irradiance as separate light bases. Give shadows violet skylight fill. Preserve a readable
> terminator on Half Dome.
>
> **Atmosphere:** analytic height fog with wavelength-dependent extinction and inscattering, antitwilight arch (Belt of Venus above Earth's
> shadow), aerial perspective that lowers contrast and saturation with distance.
>
> **Foreground:** a single hero shelf with bevelled, weathered edges, clean topology, high texel density near the figure, detail normals,
> contact shadow and matched key direction. Zero clutter, zero interpenetration, zero near-plane clipping.
>
> **Runtime:** unlit baked shaders, frustum- and view-envelope-culled geometry, meshopt compression, mipmapped anisotropic textures, no
> real-time shadow maps, no screen-space passes beyond the existing bloom, dithered gradients to prevent banding, all shaders compiled and textures
> uploaded before first reveal.
>
> **Reject the frame if:** anything crosses the near plane, a silhouette is stair-stepped, rock looks like clay or fur, the sky bands, the figure
> looks pasted on, or the eye lands anywhere before the tails and Half Dome.

## 8. Build order, with a look check at each gate

1. **Blockout in the site:** low-detail terrain, shelf and sky with the live tails and card. Gate: composition on desktop, ultrawide and phone. *(Done.)*
2. **Hero art in Blender:** cliff walls, granite, trees, final light. Gate: one still you'd be happy to frame. *(Built, with step 3; awaiting the look check.)*
3. **Bake and optimise:** textures, simplified mesh, view-envelope crop. Gate: baked version against the still, side by side.
4. **Integrate:** crossfade with the home scene, matched figure light, loading order, motion.
5. **Stills and fallbacks:** recapture the "3D off" quests images, since the tails' transparency is baked over the Fuji photo.
6. **Measure:** existing `perf:*` scripts, then a real phone.

### Files affected

- New: `scripts/assets/build-yosemite.py`, `src/components/scene/yosemiteBackdrop.js`, `public/models/yosemite/`.
- Changed: `CherryBlossomScene.jsx` (backdrop per page), `kitsuneRig.js` (shelf, light, blossoms), `kitsuneFiles.js` and `sceneFiles.js`
  (downloads), `StaticKitsune.jsx`, `kitsuneStills.js`, `bakeKitsuneStills.js`, `experience.css`.

## 9. Risks

- **Bloom:** its threshold assumes the photo's brightness; bright granite could glow. Keep the rock below it.
- **Mouse sway:** the figure's camera turns up to 17.5° one way. The shelf must extend past that; the background must not follow it fully.
- **Clear tails over pale rock:** white and black tails may get lost against Half Dome. Check at the blockout, before any art is made.
- **References:** the photos in `downloads/yosemite-references/REFERENCES.md` haven't been viewed; colour and rock detail need checking
  against them, or against the owner's own photos from Yosemite Point.
