// Shared between the quests page and the Lawson scene, which draws the kitsune. `show`: which the
// scene should show, 'lawson' (the store and rider) or 'kitsune'; it fades one out, then the other
// in once it's loaded. `scale`: the kitsune's view drawn smaller, same camera and angle, pinned to
// the bottom-right. `hover`: whether hovering a tail picks it (the mouse wind blows either way).
// `supported`: whether the scene can show the kitsune at all (it's running).
// The scene reports when the kitsune starts fading in through `setKitsuneShown`, the tail under
// the pointer through `setHovered`, and a click on the kitsune through `openLore` (and moving off
// him through `closeLore`).
const listeners = new Set();

// Phones (and small touch tablets): the scene's phone layout, where the kitsune sits in a fixed
// band across the bottom PHONE_KITSUNE_SHARE of the screen and the quests page scrolls above it.
// experience.css repeats the query for the page's own layout.
export const MOBILE_SCENE_QUERY = '(max-width: 767px), (pointer: coarse) and (max-width: 1024px)';
export const PHONE_KITSUNE_SHARE = 0.5;
// ...drawn at this size, pinned to the bottom-right corner, with the page's cards above and beside.
export const PHONE_KITSUNE_SCALE = 0.65;
// ...and the tail his card is on glows this many times brighter there (kitsuneRig.js).
export const PHONE_HIGHLIGHT_BOOST = 1.5;
// A tap on him (Quests.jsx: the next role's card, or back up to it): anywhere in his view, grown
// this far (px) out from the screen's edges, and not on the quests page's scrolling area (which
// sits over part of it).
const PHONE_TAP_SLOP = 40;
export function phoneKitsuneTap(event) {
  if (event.target.closest('.quests')) return false;
  const { innerWidth: width, innerHeight: height } = window;
  // On its side he has the right half of the screen; upright, his shrunk band in the corner
  // (CherryBlossomScene.jsx kitsuneView).
  const band = width > height
    ? { width: width / 2, height }
    : {
      width: Math.min(width, height * PHONE_KITSUNE_SHARE * 1.6) * PHONE_KITSUNE_SCALE,
      height: height * PHONE_KITSUNE_SHARE * PHONE_KITSUNE_SCALE,
    };
  return event.clientX >= width - band.width - PHONE_TAP_SLOP && event.clientY >= height - band.height - PHONE_TAP_SLOP;
}
const tapListeners = new Set();
export function tapKitsune() {
  tapListeners.forEach((listener) => listener());
}
export function onKitsuneTap(listener) {
  tapListeners.add(listener);
  return () => tapListeners.delete(listener);
}

export const experienceStage = {
  show: 'lawson', scale: 1, hover: true, supported: false, hovered: -1, shown: false,
  // The tail the role card's cycle is showing (-1 for none), since when and for how long: it lights
  // up and fades out over that time.
  cycleTail: -1, cycleSince: 0, cycleMs: 7000,
};

// How lit the cycling tail is now: full as its role comes up, fading to nothing by the next.
export function cycleGlow(now) {
  const { cycleTail, cycleSince, cycleMs } = experienceStage;
  return cycleTail >= 0 ? Math.max(0, 1 - (now - cycleSince) / cycleMs) : 0;
}

// Whether the kitsune is on screen (fading in or shown), for the page content to fade in with it.
const shownListeners = new Set();

export function setKitsuneShown(shown) {
  if (shown === experienceStage.shown) return;
  experienceStage.shown = shown;
  shownListeners.forEach((listener) => listener(shown));
}

export function onKitsuneShown(listener) {
  shownListeners.add(listener);
  return () => shownListeners.delete(listener);
}

export function setHovered(index) {
  if (index === experienceStage.hovered) return;
  experienceStage.hovered = index;
  listeners.forEach((listener) => listener(index));
}

export function onHoveredChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Irelia's photos (IreliaCollage.jsx): opened by a click on her, on the ledge to his right.
const ireliaListeners = new Set();
export function openIrelia() {
  ireliaListeners.forEach((listener) => listener());
}
export function onIrelia(listener) {
  ireliaListeners.add(listener);
  return () => ireliaListeners.delete(listener);
}

// The lore popup: opened by a click on the kitsune, at the pointer; closed once the pointer moves
// off him. Listeners hear the popup's position, or null when it closes.
const loreListeners = new Set();
let loreOpen = false;

export function openLore(x, y) {
  loreOpen = true;
  loreListeners.forEach((listener) => listener({ x, y }));
}

export function closeLore() {
  if (!loreOpen) return;
  loreOpen = false;
  loreListeners.forEach((listener) => listener(null));
}

export function onLore(listener) {
  loreListeners.add(listener);
  return () => loreListeners.delete(listener);
}
