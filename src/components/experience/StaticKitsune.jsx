import { useEffect, useRef, useState } from 'react';
import { TAILS, UPRIGHT_QUERY, kitsuneStillsLayout, mapUrl, stillUrl } from './kitsuneStills.js';
import { MOBILE_SCENE_QUERY, cycleGlow, experienceStage, openLore, setHovered, tapKitsune } from './experienceStage.js';

// The quests page's view with 3D off: pictures of the live scene (scripts/dev/shoot-stills.mjs), filling the
// screen. The page opens on `near`; scrolled down, `far`, with the camera drawn back from him, fades in over it.
// Hovering a tail (a map of each picture says what's where) lights it, one more picture over `near`, and brings
// up its role card; the role card's cycle lights its tail too; a click on him opens the lore. On phones a tap on
// him moves the role card on instead (Quests.jsx; the lore has its own button).
// Clicks through the page count; ones on anything that handles its own click don't (as live).
const OWN_CLICKS = 'a, button, input, textarea, select, label, video, iframe, dialog, [role="button"], [role="dialog"], [contenteditable], .media-frame, .navbar, .scene-performance-control, .popup-backdrop';

// Read an image's pixels once, for lookups.
async function pixelsOf(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

// How lit each tail is now, shared with the page's copy of the backdrop (sceneMirror.jsx).
const shownLit = new Float32Array(TAILS);

// `mirror`: the copy inside a masked scrolling area, for its glass to blur (sceneMirror.jsx): it
// only shows what the real one does.
export default function StaticKitsune({ shown, mirror = false }) {
  const [phone] = useState(() => window.matchMedia(MOBILE_SCENE_QUERY).matches);
  const [upright, setUpright] = useState(() => window.matchMedia(UPRIGHT_QUERY).matches);
  const [layouts, setLayouts] = useState(null);
  const frameRef = useRef(null);
  const tailsRef = useRef([]);
  const kind = upright ? 'phone' : 'wide';

  useEffect(() => {
    const query = window.matchMedia(UPRIGHT_QUERY);
    const change = () => setUpright(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    let cancelled = false;
    kitsuneStillsLayout().then((data) => { if (!cancelled) setLayouts(data); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!layouts || !shown) return undefined;
    let frame = 0;
    let stopped = false;
    let last = performance.now();
    let pointer = null;
    let hovered = -1;
    const maps = {};
    const lit = mirror ? shownLit : new Float32Array(TAILS);
    const drawn = new Array(TAILS).fill('');
    // (The page says when it's scrolled away from him: Quests.jsx.)
    const show = () => {
      const far = String(!experienceStage.hover);
      if (frameRef.current && frameRef.current.dataset.far !== far) frameRef.current.dataset.far = far;
      tailsRef.current.forEach((layer, tail) => {
        const opacity = lit[tail].toFixed(3);
        if (!layer || drawn[tail] === opacity) return;
        drawn[tail] = opacity;
        layer.style.opacity = opacity;
      });
    };
    if (mirror) {
      const step = () => {
        frame = window.requestAnimationFrame(step);
        show();
      };
      step();
      return () => window.cancelAnimationFrame(frame);
    }
    ['near', 'far'].forEach((name) => {
      pixelsOf(mapUrl(kind, name)).then((pixels) => { if (!stopped) maps[name] = pixels; }).catch(() => {});
    });

    // What's under a point on screen: a tail (0-5), him ('body'), or nothing (null).
    const under = (x, y) => {
      const map = maps[experienceStage.hover ? 'near' : 'far'];
      const bounds = frameRef.current?.getBoundingClientRect();
      if (!map || !bounds) return null;
      const u = (x - bounds.left) / bounds.width;
      const v = (y - bounds.top) / bounds.height;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
      const at = (Math.floor(v * map.height) * map.width + Math.floor(u * map.width)) * 4;
      if (map.data[at]) return map.data[at] - 1;
      return map.data[at + 1] ? 'body' : null;
    };
    const pick = () => {
      if (phone) return;
      const at = pointer && experienceStage.hover ? under(pointer.x, pointer.y) : null;
      const tail = typeof at === 'number' ? at : -1;
      if (tail === hovered) return;
      hovered = tail;
      setHovered(tail);
      document.body.style.cursor = tail >= 0 ? 'pointer' : '';
    };
    const handleMove = (event) => { pointer = { x: event.clientX, y: event.clientY }; };
    const handleLeave = () => { pointer = null; };
    const TAP_SLOP = 28; // px, as live
    const handleClick = (event) => {
      if (event.target.closest(OWN_CLICKS)) return;
      const { clientX: x, clientY: y } = event;
      if (!phone) {
        if (under(x, y) !== null) openLore(x, y);
        return;
      }
      if (event.target.closest('.gallery-page > *')) return;
      // (The role's card lets clicks through.)
      const card = document.querySelector('.kitsune-role:not(.kitsune-role-sizer)')?.getBoundingClientRect();
      if (card && x > card.left && x < card.right && y > card.top && y < card.bottom) return;
      if ([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([across, down]) => under(x + across * TAP_SLOP, y + down * TAP_SLOP) !== null)) tapKitsune();
    };

    const step = (now) => {
      frame = window.requestAnimationFrame(step);
      const seconds = Math.min((now - last) / 1000, 0.1);
      last = now;
      pick();
      // Lit tails ease in and out as the live glow does.
      for (let tail = 0; tail < TAILS; tail += 1) {
        const target = tail === hovered ? 1 : tail === experienceStage.cycleTail ? cycleGlow(now) : 0;
        lit[tail] += (target - lit[tail]) * Math.min(seconds * 6, 1);
      }
      shownLit.set(lit);
      show();
    };
    frame = window.requestAnimationFrame(step);
    window.addEventListener('pointermove', handleMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', handleLeave);
    window.addEventListener('click', handleClick);
    return () => {
      stopped = true;
      window.cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', handleMove);
      document.documentElement.removeEventListener('pointerleave', handleLeave);
      window.removeEventListener('click', handleClick);
      if (hovered >= 0) setHovered(-1);
      document.body.style.cursor = '';
    };
  }, [layouts, shown, phone, mirror, kind]);

  const layout = layouts?.[kind];
  const share = (value) => `${value * 100}%`;
  const box = layout && Object.fromEntries(Object.entries(layout.tails).map(([side, value]) => [side, share(value)]));
  return (
    <div className="static-kitsune" data-shown={shown} data-kind={kind} aria-hidden="true">
      {layout && (
        <div key={kind} ref={frameRef} className="static-kitsune-frame" style={{ '--aspect': layout.aspect }}>
          <img src={stillUrl(kind, 'near')} alt="" decoding="async" />
          {Array.from({ length: TAILS }, (_, tail) => (
            <img
              key={tail}
              ref={(node) => { tailsRef.current[tail] = node; }}
              src={stillUrl(kind, `near-tail-${tail}`)}
              alt=""
              decoding="async"
              style={{ ...box, opacity: 0 }}
            />
          ))}
          <img className="static-kitsune-far" src={stillUrl(kind, 'far')} alt="" decoding="async" />
        </div>
      )}
    </div>
  );
}
