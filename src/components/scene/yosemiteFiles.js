// The files of the view from Yosemite Point (yosemiteBackdrop.js) and the shelf he sits on
// (kitsuneLoad.js). Apart from them, so the page can start the downloads without loading three.js.
const BASE = '/models/yosemite/';
export const YOSEMITE_SHELF_URL = `${BASE}shelf.glb`;
export const YOSEMITE_SHELF_LIGHT_URL = `${BASE}shelf.webp`;
export const yosemiteUrls = (mobile) => ({
  terrain: `${BASE}terrain.glb`,
  light: `${BASE}terrain${mobile ? '-mobile' : ''}.webp`,
  clouds: `${BASE}clouds.webp`,
});
