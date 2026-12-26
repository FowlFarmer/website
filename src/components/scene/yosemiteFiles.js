// The files of the view from Yosemite Point (yosemiteBackdrop.js) and the shelf he sits on
// (kitsuneLoad.js). Apart from them, so the page can start the downloads without loading three.js.
const BASE = '/models/yosemite/';
export const YOSEMITE_SHELF_URL = `${BASE}shelf.glb`;
// The blades of grass in its cracks (yosemiteGrass.js).
export const YOSEMITE_GRASS_URL = `${BASE}grass.bin`;
// How much sun and sky reaches each point of him, sitting there.
export const YOSEMITE_FIGURE_LIGHT_URL = `${BASE}figure-light.bin`;
// The ledge in its baked evening light, and which way it faces.
export const yosemiteShelfUrls = (mobile) => [
  ...['lit', 'facing'].map((map) => `${BASE}shelf-${map}${mobile ? '-mobile' : ''}.webp`),
];
export const yosemiteUrls = (mobile) => ({
  terrain: `${BASE}terrain.glb`,
  light: `${BASE}terrain${mobile ? '-mobile' : ''}.webp`,
  sunset: `${BASE}sky${mobile ? '-mobile' : ''}.webp`,
});
