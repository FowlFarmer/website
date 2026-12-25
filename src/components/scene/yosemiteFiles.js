// The files of the view from Yosemite Point (yosemiteBackdrop.js) and the shelf he sits on
// (kitsuneLoad.js). Apart from them, so the page can start the downloads without loading three.js.
const BASE = '/models/yosemite/';
export const YOSEMITE_SHELF_URL = `${BASE}shelf.glb`;
// How much sun and sky reaches each point of him, sitting there.
export const YOSEMITE_FIGURE_LIGHT_URL = `${BASE}figure-light.bin`;
// The shelf's colour, the light on it, which way it faces, and its close-up grain.
export const yosemiteShelfUrls = (mobile) => [
  ...['color', 'light', 'normal'].map((map) => `${BASE}shelf-${map}${mobile ? '-mobile' : ''}.webp`),
  `${BASE}grain.webp`,
];
export const yosemiteUrls = (mobile) => ({
  terrain: `${BASE}terrain.glb`,
  light: `${BASE}terrain${mobile ? '-mobile' : ''}.webp`,
  sky: `${BASE}sky${mobile ? '-mobile' : ''}.webp`,
});
