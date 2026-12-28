// The quests page's pictures with 3D off (StaticKitsune.jsx), taken from the live scene by
// scripts/dev/shoot-stills.mjs, and fetched ahead so that page never waits on them: behind the loading screen
// when 3D is off from the start, at once when a first load settles for 3D off, after the 3D files otherwise
// (SceneBackground.jsx). They're kept here, decoded, so the browser has them in memory when the page asks.
const BASE = '/kitsune-stills';
export const TAILS = 6;
// Upright screens have their own, as they do for the home page's (SceneBackground.jsx).
export const UPRIGHT_QUERY = '(max-aspect-ratio: 1/1)';
export const stillUrl = (kind, name) => `${BASE}/${kind}-${name}.webp`;
export const mapUrl = (kind, name) => `${BASE}/${kind}-${name}-map.png`;
const kept = [];
let layout = null;
const stills = {};

const image = (url) => {
  const element = new Image();
  element.src = url;
  kept.push(element);
  return element.decode().catch(() => {});
};

// Each kind's shape, and where in it the lit tails' pictures lie (shares of it), fetched once for everyone.
export const kitsuneStillsLayout = () => {
  layout ??= fetch(`${BASE}/layout.json`).then((response) => response.json());
  return layout;
};

// Resolves once they're all in (failures included: the page copes as before).
export function preloadKitsuneStills() {
  const kind = window.matchMedia(UPRIGHT_QUERY).matches ? 'phone' : 'wide';
  stills[kind] ??= Promise.all([
    kitsuneStillsLayout().catch(() => {}),
    ...['near', 'far'].flatMap((name) => [image(stillUrl(kind, name)), image(mapUrl(kind, name))]),
    ...Array.from({ length: TAILS }, (_, tail) => image(stillUrl(kind, `near-tail-${tail}`))),
  ]);
  return stills[kind];
}
