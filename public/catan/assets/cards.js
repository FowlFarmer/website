// Tidewrought card faces and icons. Everything is drawn in code as a linocut:
// flat blocks of ink, then tapered "gouge" cuts showing the lighter colour beneath.
// Cards are composed on a 500 x 700 unit sheet and scaled to the requested width.

const FONT = '"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif';
const CREAM = '#f7edd8';
const AMBER = '#efb23f';
const TAU = Math.PI * 2;

export const RES_INFO = {
  wood:  { name: 'Timber', color: '#2f6b46', ink: '#15321f' },
  brick: { name: 'Clay',   color: '#a9502f', ink: '#4a1d10' },
  sheep: { name: 'Fleece', color: '#8fa858', ink: '#333f1a' },
  wheat: { name: 'Barley', color: '#d1a03a', ink: '#553708' },
  ore:   { name: 'Iron',   color: '#66748a', ink: '#222a37' },
};

export const DEV_INFO = {
  knight: { name: 'Warden',        text: 'Move the Hollow and take a card.' },
  road:   { name: 'Causeway Crew', text: 'Lay two causeways for free.' },
  yop:    { name: 'Good Harvest',  text: 'Take any two resources.' },
  mono:   { name: 'Levy',          text: 'Name a resource. Everyone hands you theirs.' },
  vp:     { name: 'Landmark',      text: 'Worth 1 point, kept secret.' },
};

/* ------------------------------------------------------------------ tools */

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sheet(w) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(w);
  cv.height = Math.round(w * 1.4);
  const c = cv.getContext('2d');
  c.scale(cv.width / 500, cv.height / 700);
  c.lineCap = c.lineJoin = 'round';
  return [cv, c];
}

function rr(c, x, y, w, h, r) {
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
const box = (c, col, x, y, w, h, r = 0) => { c.fillStyle = col; c.beginPath(); rr(c, x, y, w, h, r); c.fill(); };
const disc = (c, col, x, y, r, ry = r) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, r, ry, 0, 0, TAU); c.fill(); };
const shape = (c, col, d) => { c.fillStyle = col; c.fill(new Path2D(d)); };
const line = (c, col, lw, d) => { c.strokeStyle = col; c.lineWidth = lw; c.stroke(new Path2D(d)); };
function poly(c, col, pts) {
  c.fillStyle = col; c.beginPath();
  for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath(); c.fill();
}

// One tapered chisel mark, added to the current path.
function cut(c, x, y, a, len, w) {
  const dx = Math.cos(a) * len / 2, dy = Math.sin(a) * len / 2;
  const nx = -Math.sin(a) * w, ny = Math.cos(a) * w;
  c.moveTo(x - dx, y - dy);
  c.quadraticCurveTo(x + nx, y + ny, x + dx, y + dy);
  c.quadraticCurveTo(x - nx, y - ny, x - dx, y - dy);
}
function cuts(c, col, list) {
  c.fillStyle = col; c.beginPath();
  for (const m of list) cut(c, ...m);
  c.fill();
}

// Sky or glow cuts radiating from a light.
function rays(c, col, cx, cy, r0, r1, step, w, rand, keep) {
  const list = [];
  let ring = 0;
  for (let r = r0; r < r1; r += step, ring++) {
    const n = Math.max(8, Math.round(TAU * r / 34));
    for (let i = 0; i < n; i++) {
      const a = (i + (ring % 2) / 2) / n * TAU + (rand() - .5) * .05;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (x < 10 || x > 490 || y < 10 || y > 600 || (keep && !keep(x, y))) continue;
      list.push([x, y, a, step * (.62 + rand() * .2), w * (.75 + rand() * .4)]);
    }
  }
  cuts(c, col, list);
}

// Horizontal water or ground cuts.
function ripples(c, col, x0, x1, y0, y1, step, w, rand, len = 46) {
  const list = [];
  let row = 0;
  for (let y = y0; y < y1; y += step, row++)
    for (let x = x0 + (row % 2) * len * .7; x < x1; x += len * 1.45)
      if (rand() > .12) list.push([x + (rand() - .5) * 14, y, 0, len * (.7 + rand() * .5), w]);
  cuts(c, col, list);
}

function speckle(c, col, n, x, y, w, h, rand, size = 1.5) {
  c.fillStyle = col; c.beginPath();
  for (let i = 0; i < n; i++) {
    const s = size * (.5 + rand());
    c.rect(x + rand() * w, y + rand() * h, s, s * (.6 + rand()));
  }
  c.fill();
}

// Drawn small caps, so the setting is the same whatever the font supports.
function caps(c, text, x, y, size, col, { align = 'center', max = 400, track = .07, weight = 700 } = {}) {
  const runs = [];
  let word = true;
  for (const ch of text) {
    runs.push([ch.toUpperCase(), word && /[a-z]/i.test(ch) ? 1 : .8]);
    word = ch === ' ';
  }
  const measure = s => runs.reduce((t, r) => {
    c.font = `${weight} ${s * r[1]}px ${FONT}`;
    return t + (r[2] = c.measureText(r[0]).width) + s * track;
  }, -s0(s));
  const s0 = s => s * track;
  let w = measure(size);
  if (w > max) { size *= max / w; w = measure(size); }
  let px = align === 'center' ? x - w / 2 : x;
  c.fillStyle = col; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  for (const r of runs) {
    c.font = `${weight} ${size * r[1]}px ${FONT}`;
    c.fillText(r[0], px, y);
    px += r[2] + size * track;
  }
  return w;
}

// Balanced centred paragraph.
function para(c, text, x, y, size, lead, max, col) {
  c.font = `${size}px ${FONT}`;
  c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  // Break at a sentence end if there is one, else so the lines balance, longer line first.
  const words = text.split(' ');
  let lines = [text], best = Infinity;
  if (c.measureText(text).width > max) for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const wa = c.measureText(a).width, wb = c.measureText(b).width, m = Math.max(wa, wb);
    const cost = m + Math.max(0, wb - wa) * .3 - (a.endsWith('.') ? max * .4 : 0) + Math.max(0, m - max) * 9;
    if (cost < best) { best = cost; lines = [a, b]; }
  }
  const n = lines.length, over = Math.max(...lines.map(l => c.measureText(l).width)) / max;
  if (over > 1) c.font = `${size / over}px ${FONT}`;
  lines.forEach((l, i) => c.fillText(l, x, y + (i - (n - 1) / 2) * lead));
}

/* ---------------------------------------------------------- shared motifs */

function pine(c, x, base, h, w, col, hi, tiers = 6) {
  const L = [], R = [];
  for (let i = 0; i < tiers; i++) {
    const t = (i + 1) / tiers, y = base - h + h * .92 * t;
    const out = w / 2 * (.16 + .84 * Math.pow(t, .9)), inn = out * .5;
    L.push([x - out, y + h * .025], [x - inn, y - h * .012]);
    R.push([x + out * .96, y + h * .03], [x + inn, y - h * .012]);
  }
  box(c, col, x - w * .045, base - h * .1, w * .09, h * .12);
  c.fillStyle = col; c.beginPath(); c.moveTo(x, base - h);
  for (const p of R) c.lineTo(p[0], p[1]);
  for (const p of L.reverse()) c.lineTo(p[0], p[1]);
  c.closePath(); c.fill();
  if (!hi) return;
  const m = [];
  for (let i = 1; i < tiers; i++) {
    const t = (i + 1) / tiers, y = base - h + h * .92 * t, out = w / 2 * t;
    for (let k = 0; k < 3; k++)
      m.push([x + out * (.16 + k * .24), y - h * (.062 - k * .014), .95 - k * .12, h * .07, h * .0085]);
    m.push([x - out * .3, y - h * .05, Math.PI - .9, h * .045, h * .006]);
  }
  cuts(c, hi, m);
}

function barleyEar(c, x, y, a, s, col, awn) {
  c.save(); c.translate(x, y); c.rotate(a); c.scale(s, s);
  if (awn) {
    c.strokeStyle = awn; c.lineWidth = 2.2; c.beginPath();
    for (let i = 0; i < 5; i++) for (const k of [-1, 1]) {
      c.moveTo(k * 5, -12 - i * 13);
      c.quadraticCurveTo(k * 15, -40 - i * 13, k * (21 - i * 2), -74 - i * 11);
    }
    c.stroke();
  }
  c.fillStyle = col; c.beginPath();
  for (let i = 0; i < 6; i++) for (const k of [-1, 1]) cut(c, k * (8 - i * .5), -10 - i * 13, -Math.PI / 2 + k * .42, 24 - i, 8 - i * .4);
  cut(c, 0, -92, -Math.PI / 2, 26, 7);
  c.fill(); c.restore();
}

// Storm lantern; (x, y) is the centre of the glass.
function lantern(c, x, y, s, frame, glass, flame) {
  c.save(); c.translate(x, y); c.scale(s, s);
  line(c, frame, 4, 'M-12 -24C-14 -46 14 -46 12 -24');
  shape(c, frame, 'M-20 -18L-11 -29H11L20 -18ZM-20 20H20L23 30H-23Z');
  shape(c, glass, 'M-15 -18H15L18 20H-18Z');
  if (flame) shape(c, flame, 'M0 -13C9 -1 9 5 7 10A8 8 0 0 1 -7 10C-9 4 -4 1 0 -13Z');
  line(c, frame, 3, 'M-15 -18L-18 20M15 -18L18 20');
  c.restore();
}

const hexPath = (x, y, r, rot = 0) => {
  let d = '';
  for (let i = 0; i < 6; i++) { const a = rot + i * TAU / 6; d += `${i ? 'L' : 'M'}${x + Math.cos(a) * r} ${y + Math.sin(a) * r}`; }
  return d + 'Z';
};

/* ------------------------------------------------------------ chip glyphs */

// Glyphs fill a box of about +-27 units around the origin.
const GLYPH = {
  wood(c, a) {
    shape(c, a, 'M0 -31L14 -11H8L20 7H12L25 25H5V33H-5V25H-25L-12 7H-20L-8 -11H-14Z');
  },
  brick(c, a) {
    c.fillStyle = a; c.beginPath();
    rr(c, -13, -23, 26, 14, 2.5);
    rr(c, -28, -5, 26, 14, 2.5); rr(c, 2, -5, 26, 14, 2.5);
    rr(c, -13, 13, 26, 14, 2.5); c.rect(-28, 13, 11, 14); c.rect(17, 13, 11, 14);
    c.fill();
  },
  sheep(c, a) {
    c.fillStyle = a; c.beginPath();
    for (const [x, y, r] of [[-9, -11, 11], [5, -14, 11], [17, -6, 10], [18, 6, 9], [6, 9, 11], [-8, 8, 11], [4, -2, 13]]) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); }
    c.rect(-9, 12, 7, 17); c.rect(11, 12, 7, 17);
    c.fill();
  },
  wheat(c, a) {
    c.fillStyle = a; c.beginPath();
    for (let i = 0; i < 3; i++) for (const k of [-1, 1]) cut(c, k * 10.5, -12 + i * 14, -Math.PI / 2 + k * .62, 24, 11);
    cut(c, 0, -23, -Math.PI / 2, 25, 11);
    c.rect(-2.4, -14, 4.8, 48);
    c.fill();
  },
  ore(c, a) {
    c.save(); c.rotate(Math.PI / 4);
    box(c, a, -4.5, -35, 9, 72, 3);
    shape(c, a, 'M-37 -7C-28 -21 -18 -28 -9 -30H9C18 -28 28 -21 37 -7C26 -14 17 -17 9 -17H-9C-17 -17 -26 -14 -37 -7Z');
    c.restore();
  },
};
const CHIP = { wood: '#2f6b46', brick: '#a9502f', sheep: '#6d8539', wheat: '#b57d17', ore: '#5b6a82' };

function chip(c, res, x, y, r) {
  const k = r / 50, I = RES_INFO[res];
  c.save(); c.translate(x, y); c.scale(k, k);
  disc(c, I.ink, 0, 0, 50);
  disc(c, '#fff6e0', 0, 0, 46.5);
  disc(c, CHIP[res], 0, 0, 42.5);
  GLYPH[res](c, '#fff8e6');
  if (res === 'sheep') { shape(c, I.ink, 'M-10 -15C-19 -20 -30 -12 -31 1C-31 8 -23 10 -19 5L-9 -3Z'); }
  c.restore();
}

const iconCache = new Map();
export function resIcon(res, px = 64) {
  const key = res + px;
  if (!iconCache.has(key)) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = Math.round(px);
    const c = cv.getContext('2d');
    c.scale(cv.width / 100, cv.width / 100);
    chip(c, res, 50, 50, 49);
    iconCache.set(key, cv.toDataURL());
  }
  return iconCache.get(key);
}

/* ---------------------------------------------------------- resource cards */

const SCENE = {
  wood(c, I, rand) {
    box(c, '#dbe2bd', 0, 0, 500, 600);
    rays(c, '#eef0d2', 300, 215, 84, 420, 30, 3.2, rand, (x, y) => y < 380);
    disc(c, CREAM, 300, 215, 62);
    for (let i = 0; i < 13; i++) pine(c, 20 + i * 39, 400 + (i % 3) * 8, 92 + (i * 37 % 41), 58, '#94b388');
    box(c, '#94b388', 0, 385, 500, 100);
    for (let i = 0; i < 6; i++) pine(c, 190 + i * 62, 470, 150 + (i * 53 % 47), 92, I.color, i % 2 ? null : '#5c9168');
    shape(c, I.color, 'M0 450C150 430 320 455 500 440V600H0Z');
    pine(c, 62, 560, 330, 190, I.color, '#5c9168', 7);
    pine(c, 150, 560, 470, 230, I.ink, '#94b388', 8);
    shape(c, I.ink, 'M0 520C140 500 330 528 500 505V600H0Z');
    ripples(c, I.color, 30, 480, 552, 575, 11, 3, rand, 40);
    const r = 37;
    for (const [x, y] of [[268, 508], [343, 508], [418, 508], [305, 443], [381, 443], [343, 378]]) {
      disc(c, I.ink, x, y, r + 1);
      disc(c, '#e8bb6c', x, y, r - 6);
      c.strokeStyle = '#a8702c'; c.lineWidth = 3;
      for (const q of [22, 13, 5]) { c.beginPath(); c.arc(x - 2, y + 1, q, .3 + q, 5.6 + q); c.stroke(); }
      cuts(c, I.ink, [[x + 12, y - 11, -.75, 24, 3]]);
    }
  },

  brick(c, I, rand) {
    box(c, '#f2d3ab', 0, 0, 500, 600);
    rays(c, '#fae6c8', 120, 190, 70, 460, 30, 3.2, rand, (x, y) => y < 400);
    disc(c, CREAM, 120, 190, 50);
    shape(c, '#dd9468', 'M0 360C90 330 180 352 280 338C360 326 430 345 500 330V600H0Z');
    // smoke
    shape(c, CREAM, 'M306 196C300 160 262 158 258 124C254 92 214 96 204 66C236 70 246 84 262 84C292 86 290 112 304 126C330 146 336 170 334 196Z');
    line(c, '#dd9468', 4, 'M319 186C316 156 284 146 280 118');
    // bottle kiln
    shape(c, I.ink, 'M282 190H360L366 212H358C364 300 436 380 444 530H198C206 380 278 300 284 212H276Z');
    shape(c, I.color, 'M294 220H348C354 310 422 384 431 520H212C220 384 288 310 294 220Z');
    c.save(); c.clip(new Path2D('M294 220H348C354 310 422 384 431 520H212C220 384 288 310 294 220Z'));
    shape(c, '#c8693f', 'M294 220H312C306 320 250 400 250 520H212C220 384 288 310 294 220Z');
    c.strokeStyle = I.ink; c.lineWidth = 3.2; c.beginPath();
    for (let y = 246, k = 0; y < 520; y += 25, k++) {
      c.moveTo(200, y); c.quadraticCurveTo(321, y + 13, 442, y);
      for (let x = 206 + (k % 2) * 23; x < 440; x += 46) { const s = 6.5 * (1 - ((x - 321) / 121) ** 2); c.moveTo(x, y + s); c.lineTo(x, y + 25 + s); }
    }
    c.stroke(); c.restore();
    shape(c, I.ink, 'M272 530V462A49 52 0 0 1 370 462V530Z');
    shape(c, AMBER, 'M284 530V464A37 40 0 0 1 358 464V530Z');
    shape(c, '#fbe3a0', 'M298 530C292 500 312 496 310 470C330 482 326 498 334 496C348 506 346 520 342 530Z');
    // cut bank: three spade-cut benches under turf
    shape(c, I.ink, 'M0 268C40 258 74 262 102 272L112 346L160 354L170 428L214 436L226 600H0Z');
    for (const [y, x1, col] of [[290, 96, I.color], [364, 154, '#c8693f'], [446, 206, '#dd9468']]) {
      poly(c, col, [0, y, x1 - 8, y + 2, x1 + 1, y + 60, 0, y + 64]);
      const t = []; for (let x = 20; x < x1 - 8; x += 21) t.push([x, y + 31, Math.PI / 2 - .1, 42 + (x * 7 % 13), 4.5]);
      cuts(c, col === I.color ? '#dd9468' : I.ink, t);
    }
    const g = []; for (let i = 0; i < 7; i++) for (const k of [-.45, 0, .45]) g.push([14 + i * 14 + k * 20, 266 - (i % 2) * 6, -Math.PI / 2 + k, 34, 4.5]);
    cuts(c, I.ink, g);
    shape(c, I.ink, 'M0 520C160 500 320 532 500 512V600H0Z');
    // drying bricks
    for (const [x, y] of [[48, 528], [128, 528], [88, 494]]) { box(c, I.ink, x - 4, y - 4, 80, 38, 4); box(c, '#dd9468', x, y, 72, 30, 3); box(c, '#f2d3ab', x + 6, y + 5, 60, 5, 2); }
    cuts(c, I.color, [[260, 556, 0, 60, 4], [360, 550, 0, 70, 4], [430, 562, 0, 50, 4]]);
  },

  sheep(c, I, rand) {
    box(c, '#e9ebcb', 0, 0, 500, 600);
    rays(c, '#f6f5de', 130, 150, 66, 460, 30, 3.2, rand, (x, y) => y < 330);
    disc(c, '#fbe6a6', 130, 142, 46);
    shape(c, '#c3cf97', 'M0 300C70 240 130 236 200 280C270 226 350 216 500 290V600H0Z');
    cuts(c, '#e9ebcb', [[90, 280, -.35, 50, 4], [120, 300, -.3, 60, 4], [310, 262, -.3, 60, 4], [340, 284, -.25, 70, 4], [420, 290, .3, 50, 4]]);
    shape(c, I.color, 'M0 400C130 340 330 350 500 388V600H0Z');
    ripples(c, '#a9bd75', 20, 490, 400, 500, 20, 3.5, rand, 44);
    shape(c, I.ink, 'M0 520C120 474 340 470 500 512V600H0Z');
    // sheep
    const wool = [[170, 300, 44], [214, 268, 46], [270, 256, 48], [326, 266, 46], [370, 300, 44], [384, 346, 42], [358, 390, 42], [304, 408, 42], [246, 410, 42], [190, 390, 42], [162, 346, 40]];
    c.save(); c.translate(0, -22);
    c.fillStyle = I.ink; c.beginPath();
    for (const x of [200, 238, 304, 342]) rr(c, x, 400, 21, 132, 5);
    for (const [x, y, r] of wool) { c.moveTo(x + r + 8, y); c.arc(x, y, r + 8, 0, TAU); }
    c.fill();
    c.fillStyle = CREAM; c.beginPath();
    for (const [x, y, r] of wool) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); }
    c.rect(180, 290, 190, 110); c.fill();
    cuts(c, I.color, [[207, 482, Math.PI / 2, 44, 3], [311, 482, Math.PI / 2, 44, 3]]);
    c.strokeStyle = I.ink; c.lineWidth = 5; c.beginPath();
    for (const [x, y] of [[268, 262], [322, 268], [246, 306], [300, 310], [354, 312], [222, 352], [276, 354], [330, 356], [376, 356], [250, 396], [304, 398], [352, 396]]) {
      c.moveTo(x - 19, y - 5); c.bezierCurveTo(x - 17, y + 19, x + 17, y + 19, x + 16, y - 2); c.bezierCurveTo(x + 15, y - 15, x - 3, y - 14, x - 2, y - 1);
    }
    c.stroke();
    // head
    shape(c, I.ink, 'M188 262C160 244 124 258 108 292C98 314 84 334 92 350C102 366 126 364 142 352C168 344 196 318 196 290Z');
    line(c, CREAM, 20, 'M168 268C196 238 232 262 222 292C214 312 190 306 194 290');
    line(c, '#d9a546', 13, 'M168 268C196 238 232 262 222 292C214 312 190 306 194 290');
    disc(c, CREAM, 139, 296, 7); disc(c, I.ink, 137, 297, 3.5);
    cuts(c, '#a9bd75', [[108, 340, .5, 18, 3], [122, 318, 2.2, 30, 3], [150, 330, 2.5, 30, 3]]);
    c.restore();
    // heath
    const t = [];
    for (let i = 0; i < 15; i++) { const x = 46 + i * 29.5, y = 540 + (i * 31 % 24); for (const k of [-.5, 0, .5]) t.push([x + k * 17, y - 8 + Math.abs(k) * 6, -Math.PI / 2 + k, 27, 3.4]); }
    cuts(c, I.color, t);
  },

  wheat(c, I, rand) {
    box(c, '#f8e4ae', 0, 0, 500, 600);
    rays(c, '#fdf3d2', 250, 262, 130, 460, 30, 3.4, rand, (x, y) => y < 330);
    disc(c, '#fffaf0', 250, 222, 138);
    shape(c, '#b27a22', 'M0 318C80 282 150 288 230 306C320 276 420 284 500 312V360H0Z');
    box(c, I.color, 0, 330, 500, 300);
    c.fillStyle = '#eec565'; c.beginPath();
    for (let i = -9; i <= 9; i += 2) { c.moveTo(250 + i * 9, 330); c.lineTo(250 + i * 62, 600); c.lineTo(250 + (i + 1) * 62, 600); c.lineTo(250 + (i + 1) * 9, 330); }
    c.fill();
    const t = [];
    for (let r = 0; r < 7; r++) { const q = .12 + r * .15, y = 330 + 270 * q * 1; for (let i = -9; i <= 9; i++) t.push([250 + (i + .5) * (9 + 53 * q), y, Math.PI / 2 + (i * -.05), 12 + 22 * q, 1.5 + 3 * q]); }
    cuts(c, '#b27a22', t);
    const sheaf = (x, y, s, n) => {
      c.save(); c.translate(x, y); c.scale(s, s);
      const ears = [];
      for (let i = 0; i < n; i++) { const u = i / (n - 1) * 2 - 1; ears.push([u * 84, -208 - 62 * (1 - u * u) + (i % 2) * 26, u * .62]); }
      c.strokeStyle = I.ink; c.lineWidth = 9; c.beginPath();
      for (const [ex, ey] of ears) { c.moveTo(0, -110); c.quadraticCurveTo(ex * .35, -160, ex, ey); } c.stroke();
      for (const e of ears) { barleyEar(c, e[0], e[1], e[2], 1, I.ink, I.ink); }
      for (const e of ears) { c.save(); c.translate(e[0], e[1]); c.rotate(e[2]); c.translate(0, -5); c.scale(.72, .9); barleyEar(c, 0, 0, 0, 1, '#f3c555'); c.restore(); }
      shape(c, I.ink, 'M-66 -214C-44 -160 -36 -140 -36 -112C-40 -70 -62 -40 -82 4H82C62 -40 40 -70 36 -112C36 -140 44 -160 66 -214C30 -190 -30 -190 -66 -214Z');
      const m = [];
      for (let i = -4; i <= 4; i++) { m.push([i * 12.5, -48, Math.PI / 2 - i * .1, 92, 8]); if (Math.abs(i) < 4) m.push([i * 10, -152, Math.PI / 2 + i * .13, 66, 7]); }
      cuts(c, '#f3c555', m);
      box(c, I.ink, -44, -124, 88, 26, 10); box(c, '#a9502f', -38, -118, 76, 14, 6);
      c.restore();
    };
    sheaf(92, 424, .36, 5); sheaf(412, 438, .44, 5);
    shape(c, I.ink, 'M0 548C140 528 340 528 500 544V600H0Z');
    sheaf(250, 548, 1.06, 9);
  },

  ore(c, I, rand) {
    box(c, '#d3dae0', 0, 0, 500, 600);
    rays(c, '#e9edee', 360, 210, 60, 460, 30, 3.2, rand, (x, y) => y < 380 && !(x > 370 && y < 130));
    disc(c, CREAM, 360, 210, 44);
    poly(c, '#a7b3c1', [0, 300, 70, 240, 130, 310, 300, 300, 400, 250, 500, 330, 500, 600, 0, 600]);
    // crag
    poly(c, I.ink, [0, 330, 46, 236, 84, 214, 138, 92, 176, 60, 214, 128, 262, 176, 290, 262, 352, 330, 372, 404, 440, 470, 500, 500, 500, 600, 0, 600]);
    poly(c, I.color, [176, 74, 206, 134, 196, 220, 232, 300, 214, 400, 150, 400, 120, 300, 142, 200, 130, 130]);
    poly(c, '#a7b3c1', [176, 74, 206, 134, 252, 184, 278, 268, 232, 300, 196, 220]);
    poly(c, '#a7b3c1', [244, 306, 284, 282, 340, 340, 358, 406, 300, 420, 226, 396]);
    poly(c, I.color, [92, 222, 118, 210, 108, 300, 136, 404, 20, 420, 10, 340, 54, 244]);
    cuts(c, '#e9edee', [[196, 112, 1.1, 50, 5], [226, 196, 1.1, 66, 6], [250, 250, 1.25, 50, 5], [290, 330, .9, 60, 5], [326, 370, 1.1, 50, 5]]);
    cuts(c, I.ink, [[168, 170, 1.8, 70, 5], [176, 260, 1.4, 80, 5], [150, 320, 1.5, 60, 5], [70, 300, 1.9, 70, 5], [206, 330, 1.3, 50, 4], [40, 360, 1.7, 40, 4]]);
    // adit
    shape(c, I.ink, 'M76 540L92 392H212L228 540Z');
    shape(c, AMBER, 'M106 540L114 408H190L198 540Z');
    shape(c, '#fbe3a0', 'M124 540L132 440H172L180 540Z');
    line(c, '#c99a5b', 15, 'M100 536L108 392M204 536L196 392M88 388H216');
    line(c, I.ink, 2.5, 'M102 500L106 420M202 500L198 420M104 388H200');
    shape(c, I.ink, 'M0 524C150 506 330 526 500 498V600H0Z');
    // rails
    line(c, '#a7b3c1', 6, 'M150 524C170 546 230 556 490 556M118 524C130 562 220 574 490 574');
    // cart
    for (const p of [[262, 384, 302, 342, 336, 366, 340, 410, 262, 410], [318, 380, 352, 322, 398, 340, 404, 410, 318, 410], [384, 376, 424, 352, 448, 388, 440, 412, 384, 412]]) poly(c, I.ink, p);
    poly(c, '#a7b3c1', [272, 388, 302, 353, 312, 384, 296, 408, 272, 408]); poly(c, I.color, [306, 354, 328, 370, 330, 404, 304, 404, 318, 384]);
    poly(c, '#e9edee', [330, 382, 354, 333, 366, 372, 350, 408, 330, 408]); poly(c, I.color, [360, 335, 390, 347, 394, 404, 358, 404, 373, 372]);
    poly(c, '#a7b3c1', [398, 380, 422, 363, 438, 388, 430, 408, 396, 408]);
    shape(c, I.ink, 'M238 396H466L444 520H262Z');
    shape(c, '#b5623a', 'M254 418H450L435 508H270Z');
    shape(c, '#d98a55', 'M254 418H450L448 430H256Z');
    line(c, I.ink, 5, 'M312 418L318 508M392 418L386 508');
    c.fillStyle = I.ink; c.beginPath(); for (const [x, y] of [[284, 446], [290, 490], [352, 446], [352, 490], [420, 446], [414, 490]]) { c.moveTo(x + 4.5, y); c.arc(x, y, 4.5, 0, TAU); } c.fill();
    for (const x of [300, 404]) { disc(c, I.ink, x, 534, 32); disc(c, '#a7b3c1', x, 534, 23); disc(c, I.ink, x, 534, 15); disc(c, '#e9edee', x, 534, 5); }
  },
};

function stock(c, col) { c.beginPath(); rr(c, 0, 0, 500, 700, 36); c.fillStyle = col; c.fill(); c.clip(); }

export function drawResourceCard(res, w = 240) {
  const [cv, c] = sheet(w), I = RES_INFO[res], rand = rng(res.length * 977 + res.charCodeAt(0));
  stock(c, CREAM);
  c.save(); c.beginPath(); rr(c, 24, 24, 452, 548, 20); c.clip();
  SCENE[res](c, I, rand);
  speckle(c, CREAM, 130, 24, 24, 452, 548, rand, 1.6);
  c.restore();
  c.strokeStyle = I.ink; c.lineWidth = 5; c.beginPath(); rr(c, 24, 24, 452, 548, 20); c.stroke();
  chip(c, res, 72, 634, 40);
  caps(c, I.name, 130, 655, 62, I.ink, { align: 'left', max: 334 });
  speckle(c, '#dfcda6', 130, 0, 0, 500, 700, rand, 1.8);
  return cv;
}

/* ------------------------------------------------------- development cards */

const N = { ground: '#132440', deep: '#0b1628', mid: '#24406a', line: '#dcaa4e', lite: '#f8e2ab', dim: '#8f7038' };

// A warden, feet at the origin, about 340 units tall. Lit from the left.
function warden(c, { lamp = true, p = N, side = 1 } = {}) {
  if (side) { // staff, on either hand
  c.save(); c.scale(side, 1);
  line(c, p.deep, 21, 'M92 -8V-322'); line(c, p.deep, 12, 'M92 -372C112 -344 110 -326 97 -312H87C74 -326 72 -344 92 -372Z');
  line(c, p.line, 9, 'M92 -8V-330');
  shape(c, p.lite, 'M92 -372C112 -344 110 -326 97 -312H87C74 -326 72 -344 92 -372Z');
  c.restore();
  }
  if (lamp) {
    shape(c, p.deep, 'M-34 -232L-128 -262L-132 -232L-44 -176Z');
    shape(c, p.line, 'M-36 -226L-122 -254L-125 -238L-48 -186Z');
    disc(c, p.lite, -128, -250, 13);
  }
  shape(c, p.deep, 'M-46 -238C-78 -200 -96 -80 -106 4H106C100 -90 82 -200 48 -238Z');
  shape(c, p.line, 'M-42 -232C-70 -196 -86 -80 -96 -2H-6L0 -222Z');
  shape(c, p.dim, 'M8 -222L10 -2H96C90 -90 74 -196 44 -232Z');
  cuts(c, p.deep, [[-40, -110, 1.75, 170, 7], [-64, -70, 1.78, 120, 6], [-20, -70, 1.64, 130, 6], [40, -110, 1.4, 170, 7], [66, -70, 1.38, 120, 6]]);
  cuts(c, p.lite, [[-62, -130, 1.83, 130, 6]]);
  // scarf, face, hat
  shape(c, p.deep, 'M-50 -236C-30 -262 30 -262 50 -236C34 -210 -34 -210 -50 -236Z');
  shape(c, p.lite, 'M-42 -236C-24 -252 24 -252 42 -236C26 -218 -26 -218 -42 -236Z');
  shape(c, p.deep, 'M-34 -302H34V-262C30 -240 -30 -240 -34 -262Z');
  shape(c, p.lite, 'M-28 -302H4L-4 -274L6 -268L0 -246C-18 -246 -28 -254 -28 -268Z');
  shape(c, p.dim, 'M4 -302H28V-268C28 -254 18 -246 0 -246L6 -268L-4 -274Z');
  shape(c, p.deep, 'M-34 -300H34V-277C20 -272 -20 -272 -34 -277Z');
  shape(c, p.deep, 'M-84 -290C-60 -306 -46 -306 -40 -326C-30 -362 30 -362 40 -326C46 -306 60 -306 84 -290C50 -278 -50 -278 -84 -290Z');
  shape(c, p.line, 'M-74 -292C-50 -302 -38 -306 -32 -326C-24 -352 24 -352 32 -326C38 -306 50 -302 74 -292C40 -285 -40 -285 -74 -292Z');
  line(c, p.deep, 5, 'M-36 -311C-16 -304 16 -304 36 -311');
}

const PICT = {
  knight(c, rand) {
    const lx = 122, ly = 196;
    rays(c, N.mid, lx, ly, 78, 420, 30, 4, rand, (x, y) => y < 440);
    disc(c, N.mid, lx, ly, 66); disc(c, '#3d5f8f', lx, ly, 46);
    c.save(); c.translate(262, 444); c.scale(1.06, 1.06); warden(c); c.restore();
    lantern(c, lx, ly + 24, 1.25, N.line, N.lite, '#c9781f');
  },

  road(c, rand) {
    disc(c, N.mid, 250, 196, 120);
    rays(c, N.mid, 250, 196, 142, 360, 30, 4, rand, (x, y) => y < 350);
    ripples(c, N.mid, 40, 470, 398, 450, 13, 4, rand, 50);
    // causeway on piles
    c.fillStyle = N.dim; for (const x of [70, 152, 234, 316]) c.fillRect(x, 378, 18, 62); c.fillRect(398, 394, 18, 46);
    box(c, N.deep, 36, 352, 334, 34, 4);
    for (let i = 0; i < 9; i++) box(c, i % 2 ? N.line : N.lite, 44 + i * 36, 356, 31, 20, 2);
    c.setLineDash([9, 8]); line(c, N.line, 3.5, 'M374 357H412V376H374M412 357H452V376H412'); c.setLineDash([]);
    // two bearers
    const man = (x, flip) => {
      c.save(); c.translate(x, 354); c.scale(flip, 1);
      shape(c, N.deep, 'M-26 -158C-50 -152 -50 -120 -46 -54L-56 2H-20L-3 -46L14 2H50L40 -54C46 -120 44 -152 20 -158Z');
      shape(c, N.line, 'M-24 -151C-42 -146 -42 -116 -39 -56L-47 -5H-25L-6 -58H0L19 -5H40L32 -56C38 -116 36 -146 18 -151Z');
      shape(c, N.dim, 'M4 -151H18C36 -146 38 -116 32 -56L40 -5H19L0 -58Z');
      box(c, N.deep, -41, -76, 76, 9);
      cuts(c, N.lite, [[-28, -34, 1.85, 44, 4]]);
      shape(c, N.deep, 'M-27 -194H21V-170C18 -148 -24 -148 -27 -170Z');
      shape(c, N.lite, 'M-20 -192H2L-5 -177L2 -173L-3 -159C-14 -159 -20 -164 -20 -172Z');
      shape(c, N.dim, 'M2 -192H14V-172C14 -164 8 -159 -3 -159L2 -173L-5 -177Z');
      shape(c, N.deep, 'M-27 -194H21V-179H-27Z');
      shape(c, N.deep, 'M-52 -184C-36 -190 -34 -224 -3 -224C28 -224 30 -190 46 -184Z');
      shape(c, N.line, 'M-40 -189C-29 -194 -26 -216 -3 -216C20 -216 23 -194 34 -189Z');
      c.restore();
    };
    man(142, 1); man(330, 1);
    box(c, N.deep, 48, 218, 396, 34, 4); box(c, N.lite, 54, 224, 384, 20, 2);
    cuts(c, N.dim, [[130, 234, 0, 90, 3], [250, 231, 0, 80, 3], [370, 236, 0, 80, 3]]);
    line(c, N.line, 11, 'M114 240C112 226 120 218 132 218M302 240C300 226 308 218 320 218');
    line(c, N.line, 4, 'M236 246V262'); lantern(c, 236, 298, .95, N.line, N.lite, '#c9781f');
  },

  yop(c, rand) {
    rays(c, N.mid, 250, 300, 190, 420, 30, 4, rand, (x, y) => y < 430);
    for (let i = 0; i < 7; i++) {
      const u = (i - 3) / 3, x = 250 + u * 120, y = 196 + u * u * 54 + (i % 2) * 20;
      line(c, N.line, 6, `M${250 + u * 60} 310Q${250 + u * 84} 250 ${x} ${y}`);
      barleyEar(c, x, y, u * .62, 1.05, i % 2 ? N.line : N.lite, N.dim);
    }
    for (const [x, y, r] of [[160, 292, 36], [340, 292, 36], [218, 280, 40], [284, 282, 40]]) { disc(c, N.deep, x, y, r + 6); disc(c, N.line, x, y, r); cuts(c, N.lite, [[x - r * .45, y - r * .3, -1, r, 6]]); line(c, N.deep, 5, `M${x} ${y - r + 9}q4 -12 12 -16`); }
    shape(c, N.deep, 'M92 296H408L372 448H128Z');
    shape(c, N.dim, 'M110 318H390L362 438H138Z');
    c.save(); c.clip(new Path2D('M110 318H390L362 438H138Z'));
    for (let r = 0; r < 5; r++) for (let i = 0; i < 9; i++) if ((i + r) % 2) box(c, N.line, 92 + i * 36, 322 + r * 25, 33, 20, 7);
    c.restore();
    box(c, N.deep, 86, 288, 328, 38, 16); box(c, N.lite, 94, 295, 312, 22, 11);
    const m = []; for (let i = 0; i < 15; i++) m.push([112 + i * 20, 306, -.9, 24, 3.4]); cuts(c, N.dim, m);
  },

  mono(c, rand) {
    rays(c, N.mid, 250, 300, 150, 420, 30, 4, rand, (x, y) => y < 430);
    const coin = (x, y, r) => { disc(c, N.deep, x, y, r + 6); disc(c, N.lite, x, y, r); disc(c, N.dim, x, y, r * .78); disc(c, N.line, x, y, r * .68); shape(c, N.deep, `M${x} ${y - r * .4}L${x + r * .28} ${y}L${x} ${y + r * .4}L${x - r * .28} ${y}Z`); };
    // open lid and coffer
    shape(c, N.deep, 'M96 322L120 246C160 226 340 226 380 246L404 322Z');
    shape(c, N.dim, 'M110 314L130 254C170 238 330 238 370 254L390 314Z');
    shape(c, N.deep, 'M128 314L144 268C180 256 320 256 356 268L372 314Z');
    for (const [x, y] of [[176, 306], [226, 296], [278, 296], [328, 306], [252, 312]]) coin(x, y, 25);
    box(c, N.deep, 84, 312, 332, 132, 10);
    box(c, N.line, 94, 322, 312, 112, 5);
    box(c, N.dim, 94, 350, 312, 84, 4);
    c.fillStyle = N.line; for (const x of [122, 346]) c.fillRect(x, 340, 32, 94);
    cuts(c, N.deep, [[202, 376, 0, 74, 4], [300, 384, 0, 70, 4], [196, 410, 0, 66, 4], [306, 414, 0, 76, 4]]);
    c.fillStyle = N.deep; for (const x of [138, 362]) for (const y of [364, 392, 420]) { c.beginPath(); c.arc(x, y, 5, 0, TAU); c.fill(); }
    shape(c, N.deep, 'M218 322H282V372C282 396 250 404 250 404C250 404 218 396 218 372Z');
    shape(c, N.lite, 'M226 322H274V370C274 388 250 394 250 394C250 394 226 388 226 370Z');
    shape(c, N.deep, 'M250 342A10 10 0 0 1 256 360L260 378H240L244 360A10 10 0 0 1 250 342Z');
    // tokens called in from every side
    for (const [x, y, a] of [[92, 200, .75], [184, 116, 1.25], [316, 116, Math.PI - 1.25], [408, 200, Math.PI - .75]]) {
      const ux = Math.cos(a), uy = Math.sin(a), q = [];
      for (const k of [-16, 0, 16]) q.push([x - ux * (46 + (k ? 0 : 8)) - uy * k, y - uy * (46 + (k ? 0 : 8)) + ux * k, a, 40, 4]);
      cuts(c, N.line, q);
      coin(x, y, 32);
    }
  },

  vp(c, rand) {
    const ly = 142;
    rays(c, N.mid, 250, ly, 80, 420, 30, 4, rand, (x, y) => y < 360 && Math.abs(y - ly) > Math.abs(x - 250) * .24);
    poly(c, N.mid, [250, ly, 30, ly - 62, 30, ly + 50]); poly(c, N.mid, [250, ly, 470, ly - 62, 470, ly + 50]);
    const b = [];
    for (const k of [-1, 1]) for (let i = -2; i <= 2; i++) for (let j = 0; j < 3; j++) {
      const a = (k < 0 ? Math.PI : 0) - k * .03 + i * .088, r = 76 + j * 58 + Math.abs(i % 2) * 24;
      b.push([250 + Math.cos(a) * r, ly + Math.sin(a) * r, a, 54, 4 + j * 1.6]);
    }
    cuts(c, N.lite, b);
    shape(c, N.deep, 'M202 176H298L318 410H182Z');
    shape(c, N.lite, 'M212 180H250V404H192Z'); shape(c, N.line, 'M250 180H288L308 404H250Z');
    shape(c, N.ground, 'M208 222H292L296 264H204ZM201 306H299L303 350H197Z');
    box(c, N.deep, 184, 160, 132, 22, 4); box(c, N.line, 190, 164, 120, 13, 2);
    box(c, N.deep, 210, 108, 80, 56, 4); box(c, N.lite, 217, 114, 66, 48, 2); disc(c, '#c9781f', 250, 139, 13);
    line(c, N.line, 5, 'M234 114V162M266 114V162');
    shape(c, N.deep, 'M196 114C206 78 294 78 304 114Z'); shape(c, N.line, 'M206 108C218 84 282 84 294 108Z');
    line(c, N.line, 6, 'M250 84V66');
    shape(c, N.deep, 'M238 404V382A12 12 0 0 1 262 382V404Z');
    poly(c, N.deep, [70, 446, 112, 406, 168, 384, 200, 396, 300, 390, 356, 380, 398, 412, 434, 446]);
    poly(c, N.dim, [92, 446, 122, 414, 170, 394, 204, 406, 196, 446]); poly(c, N.line, [212, 446, 216, 406, 296, 400, 306, 446]); poly(c, N.dim, [320, 446, 308, 400, 352, 391, 388, 418, 412, 446]);
    ripples(c, N.line, 50, 160, 424, 446, 14, 4, rand, 44); ripples(c, N.line, 380, 460, 424, 446, 14, 4, rand, 44);
  },
};

// Brass double rule with stepped corners.
function brassFrame(c, col, thin) {
  const f = (m, k) => `M${m + k} ${m}H${500 - m - k}V${m + k}H${500 - m}V${700 - m - k}H${500 - m - k}V${700 - m}H${m + k}V${700 - m - k}H${m}V${m + k}H${m + k}Z`;
  line(c, col, 6, f(20, 22));
  line(c, thin, 2.5, f(31, 22));
}

export function drawDevCard(type, w = 240) {
  const [cv, c] = sheet(w), I = DEV_INFO[type], rand = rng(type.charCodeAt(0) * 131 + 7);
  stock(c, N.ground);
  c.save(); c.beginPath(); c.rect(33, 33, 434, 418); c.clip();
  PICT[type](c, rand);
  c.restore();
  box(c, N.ground, 33, 451, 434, 200);
  speckle(c, '#2c4670', 110, 33, 451, 434, 200, rand, 1.8);
  line(c, N.line, 4, 'M33 452H467');
  caps(c, I.name, 250, 518, 52, N.lite, { max: 396 });
  para(c, I.text, 250, 594, 34, 41, 372, '#f4ead2');
  brassFrame(c, N.line, N.dim);
  return cv;
}

/* ------------------------------------------------------------------ backs */

function waveRows(c, col, y0, y1, step, r, lw) {
  c.strokeStyle = col; c.lineWidth = lw; c.beginPath();
  let k = 0;
  for (let y = y0; y <= y1; y += step, k++)
    for (let x = -r * 2 + (k % 2) * r; x < 520; x += r * 2)
      for (const q of [r, r * .62, r * .26]) { c.moveTo(x - q, y); c.arc(x, y, q, Math.PI, TAU); }
  c.stroke();
}

export function drawCardBack(kind, w = 240) {
  const dev = kind === 'dev', [cv, c] = sheet(w), rand = rng(dev ? 5 : 9);
  const g = dev ? N.ground : '#7a3b26', m = dev ? N.mid : '#96502f', l = dev ? N.line : '#f2d9ab';
  stock(c, dev ? g : CREAM);
  if (!dev) box(c, g, 20, 20, 460, 660, 22);
  // The lower half is the upper half turned round, so no card gives itself away.
  for (const half of [0, 1]) {
    c.save();
    if (half) { c.translate(500, 700); c.rotate(Math.PI); }
    c.beginPath(); if (dev) c.rect(31, 31, 438, 319); else { rr(c, 20, 20, 460, 660, 22); } c.clip();
    c.beginPath(); c.rect(0, 0, 500, 350); c.clip();
    waveRows(c, m, 50, 380, 25, 50, 5);
    c.restore();
  }
  shape(c, g, hexPath(250, 350, 168, Math.PI / 6));
  line(c, l, 7, hexPath(250, 350, 152, Math.PI / 6));
  line(c, dev ? N.dim : '#c98a55', 3, hexPath(250, 350, 136, Math.PI / 6));
  for (const half of [0, 1]) {
    c.save(); c.translate(250, 350); if (half) c.rotate(Math.PI);
    if (dev) {
      // compass rose: each point has a lit and a shaded side
      const t = []; for (let i = 0; i < 8; i++) { const a = -Math.PI + (i + .5) * Math.PI / 8; t.push([Math.cos(a) * 92, Math.sin(a) * 92, a, 24, 5]); }
      cuts(c, l, t);
      for (const [a0, r, q] of [[Math.PI / 4, 70, 24], [0, 118, 30]]) for (const a of [a0 - Math.PI, a0 - Math.PI / 2]) {
        const px = Math.cos(a) * r, py = Math.sin(a) * r;
        for (const k of [-1, 1]) poly(c, k < 0 ? N.lite : N.dim, [0, 0, Math.cos(a + k * Math.PI / 4) * q, Math.sin(a + k * Math.PI / 4) * q, px, py]);
      }
    } else {
      line(c, l, 15, 'M-106 8C-88 -74 2 -100 32 -52C48 -24 22 0 4 -18');
      line(c, l, 8, 'M-80 14C-66 -42 -18 -66 2 -50');
      line(c, l, 6, 'M-56 18C-48 -16 -30 -30 -16 -32');
    }
    c.restore();
  }
  if (dev) brassFrame(c, N.line, N.dim);
  else { c.strokeStyle = l; c.lineWidth = 4; c.beginPath(); rr(c, 34, 34, 432, 632, 14); c.stroke(); }
  speckle(c, dev ? '#2c4670' : '#dfb483', 130, 0, 0, 500, 700, rand, 1.8);
  return cv;
}

/* ------------------------------------------------------------------ awards */

const AWARD = {
  longest: { name: 'Longest Causeway', text: '5 or more in a row', g: '#0f4145', deep: '#08282c', mid: '#1f6468', dim: '#93793f' },
  army:    { name: 'Great Watch',      text: '3 or more Wardens',  g: '#5e1f24', deep: '#330d12', mid: '#8a3a38', dim: '#a3713c' },
};

export function drawAwardCard(kind, w = 240) {
  const [cv, c] = sheet(w), A = AWARD[kind], rand = rng(kind.length * 71);
  const p = { ground: A.g, deep: A.deep, mid: A.mid, line: N.line, lite: N.lite, dim: A.dim };
  stock(c, CREAM);
  box(c, A.g, 18, 18, 464, 664, 22);
  c.save(); c.beginPath(); rr(c, 32, 32, 436, 372, 12); c.clip();
  box(c, A.mid, 0, 0, 500, 420);
  const my = kind === 'army' ? 180 : 168;
  rays(c, A.g, 250, my, 150, 400, 30, 4.5, rand);
  disc(c, '#f6dfa6', 250, my, 128);
  if (kind === 'longest') {
    box(c, A.deep, 0, 300, 500, 130);
    ripples(c, A.mid, 40, 480, 322, 404, 15, 4, rand, 50);
    // five spans
    c.fillStyle = A.deep; c.beginPath(); c.moveTo(20, 236); c.quadraticCurveTo(250, 176, 480, 236); c.lineTo(480, 330); c.lineTo(20, 330); c.fill();
    c.fillStyle = p.line; c.beginPath(); c.moveTo(20, 244); c.quadraticCurveTo(250, 184, 480, 244); c.lineTo(480, 322); c.lineTo(20, 322); c.fill();
    for (let i = 0; i < 5; i++) {
      const x = 74 + i * 88, top = 272 - 16 * (1 - ((i - 2) / 2.4) ** 2);
      shape(c, A.deep, `M${x - 34} 332V${top + 24}A34 34 0 0 1 ${x + 34} ${top + 24}V332Z`);
      c.strokeStyle = p.lite; c.lineWidth = 5; c.beginPath(); c.arc(x, top + 24, 34, Math.PI, TAU); c.stroke();
    }
    line(c, p.lite, 9, 'M20 240Q250 180 480 240');
    for (let i = 1; i < 5; i++) { const x = 30 + i * 88, y = 240 - 29 * (1 - ((x - 250) / 230) ** 2); line(c, A.deep, 7, `M${x} ${y}V${y - 44}`); disc(c, A.deep, x, y - 50, 14); disc(c, AMBER, x, y - 50, 9); }
  } else {
    for (const [x, s, side] of [[130, .78, -1], [370, .78, 1], [250, 1, 0]]) { c.save(); c.translate(x, 408); c.scale(s, s); warden(c, { lamp: false, p, side }); c.restore(); }
  }
  c.restore();
  c.strokeStyle = p.line; c.lineWidth = 5; c.beginPath(); rr(c, 32, 32, 436, 636, 12); c.stroke();
  line(c, p.line, 5, 'M32 404H468');
  speckle(c, A.mid, 100, 36, 408, 428, 260, rand, 1.8);
  // points medal
  disc(c, A.deep, 250, 414, 82); disc(c, p.line, 250, 414, 76); disc(c, A.g, 250, 414, 64);
  const t = []; for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; t.push([250 + Math.cos(a) * 70, 414 + Math.sin(a) * 70, a, 9, 3]); } cuts(c, A.deep, t);
  c.font = `700 104px ${FONT}`; c.fillStyle = '#fff3d2'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  const mt = c.measureText('2'); c.fillText('2', 250, 414 + (mt.actualBoundingBoxAscent - mt.actualBoundingBoxDescent) / 2);
  caps(c, A.name, 250, 564, 46, p.lite, { max: 376 });
  para(c, A.text, 250, 622, 35, 40, 396, '#fbf0d8');
  return cv;
}

/* --------------------------------------------------------------- ui glyphs */

const UI = {
  road: '<path d="M9.5 4 5 20M14.5 4 19 20M12 5v2.5M12 11v2.5M12 17v3"/>',
  settlement: '<path d="M3.5 11.5 12 4.5l8.5 7M6 10v9.5h12V10M10 19.5v-5h4v5"/>',
  city: '<path d="M4 20V8.5L8 4l4 4.5V20M12 12.5h8V20M3 20h18M8 20v-3.5M8 10.5v1.5M16 16v.5"/>',
  dev: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M12 7.5c.5 2.6 1.4 3.7 3.5 4.5-2.1.8-3 1.9-3.5 4.5-.5-2.6-1.4-3.7-3.5-4.5 2.1-.8 3-1.9 3.5-4.5Z"/>',
  trade: '<path d="M4 8.5h15M15 4.5l4 4-4 4M20 15.500H5M9 11.500l-4 4 4 4"/>',
  end: '<path d="M4 12h11M10.500 7l5 5-5 5M20 5v14"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.500"/><path d="M8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01" stroke-width="2.600"/>',
  cards: '<rect x="9" y="6.500" width="11" height="14" rx="2"/><path d="M6 17.300 4 6.200a2 2 0 0 1 1.600-2.300L12.500 3"/>',
  warden: '<path d="M3.500 9.500h17M7 9.500c.3-3.600 1.800-5.500 5-5.500s4.700 1.900 5 5.500M8 9.500v2.500a4 4 0 0 0 8 0V9.500M4.500 20.500c.6-3 2.400-4.500 4.700-5.200M19.500 20.500c-.6-3-2.400-4.500-4.700-5.200"/>',
  causeway: '<path d="M3 9.500h18M3 13.500h18M8 9.500v4M13.500 9.500v4M6 13.500V20M18 13.500V20M10 18.500h4"/>',
  points: '<path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1.100 5.900L12 16.800l-5.300 2.900 1.100-5.900L3.500 9.700l5.900-.8Z"/>',
  help: '<circle cx="12" cy="12" r="8.500"/><path d="M9.500 9.700c.1-1.500 1.100-2.400 2.600-2.400 1.400 0 2.500.9 2.500 2.200 0 1.800-2.500 2-2.500 3.900M12 16.600h.01"/>',
  view: '<path d="M2.500 12C5 7.700 8.200 5.500 12 5.500s7 2.200 9.500 6.500c-2.500 4.300-5.700 6.500-9.500 6.500S5 16.300 2.500 12Z"/><circle cx="12" cy="12" r="3"/>',
  sound: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500ZM15.500 9.300a4 4 0 0 1 0 5.400M18.200 6.800a7.500 7.500 0 0 1 0 10.400"/>',
  mute: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500ZM16 9.500l5 5M21 9.500l-5 5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  hollow: '<path d="M12 2.500C7 6 4.500 10.500 4.500 20.500h15C19.500 10.500 17 6 12 2.500Z"/><path d="M12 8c-2.500 2-3.500 4.200-3.500 6.500 0 1.800 1.400 3 3.500 3s3.500-1.200 3.500-3c0-2.300-1-4.500-3.500-6.500Z"/>',
};
export function uiIcon(name) {
  return `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${UI[name] || ''}</svg>`;
}
