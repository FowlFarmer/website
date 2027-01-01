// Procedural textures, drawn once on canvases. No image files: everything is generated.
import * as THREE from 'three';

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Smooth value noise on a tiling grid.
function makeNoise(seed, size = 256) {
  const r = rng(seed); const g = new Float32Array(size * size); for (let i = 0; i < g.length; i++) g[i] = r();
  const at = (x, y) => g[((y & (size - 1)) * size) + (x & (size - 1))];
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}
const fbm = (n, x, y, oct = 4) => { let v = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < oct; i++) { v += n(x * f, y * f) * a; t += a; a *= 0.5; f *= 2.03; } return v / t; };

const hex = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function paint(size, fn) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d'); const img = ctx.createImageData(size, size); const d = img.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = fn(x / size, y / size, x, y); const i = (y * size + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { cv, ctx };
}

function tex(cv, { srgb = true, repeat, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}

// ---------------------------------------------------------------- table: long-grain wooden boards
export function tableTextures() {
  const n1 = makeNoise(11), n2 = makeNoise(29);
  const S = 1024;
  const dark = hex(0x24130a), mid = hex(0x43261a), light = hex(0x5e3a25);
  const height = new Float32Array(S * S);
  const { cv, ctx } = paint(S, (u, v, x, y) => {
    const plank = Math.floor(v * 6); const pv = v * 6 - plank;
    const seed = plank * 7.13;
    const grain = fbm(n1, u * 3 + seed, v * 60 + plank * 40, 4);
    const ring = Math.sin((fbm(n2, u * 1.2 + seed, v * 6 + plank * 9, 3) * 16 + grain * 6)) * 0.5 + 0.5;
    let t = grain * 0.55 + ring * 0.45;
    const tint = n1(plank * 1.7, 3.3);
    let c = mix(mix(dark, mid, t), light, Math.max(0, t - 0.6) * 1.0);
    c = mix(c, mix(dark, light, tint), 0.14);
    const seam = Math.min(pv, 1 - pv) < 0.008 ? 0.35 : 1;
    height[y * S + x] = seam < 1 ? 0 : 0.5 + grain * 0.5;
    return [c[0] * seam, c[1] * seam, c[2] * seam];
  });
  const map = tex(cv, { repeat: [1, 1] });
  // rough/bump from luminance
  const bump = document.createElement('canvas'); bump.width = bump.height = S;
  const bctx = bump.getContext('2d'); const bi = bctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) { const h = Math.max(0, Math.min(255, height[i] * 255)); bi.data[i * 4] = bi.data[i * 4 + 1] = bi.data[i * 4 + 2] = h; bi.data[i * 4 + 3] = 255; }
  bctx.putImageData(bi, 0, 0);
  return { map, bump: tex(bump, { srgb: false }) };
}

// ---------------------------------------------------------------- sea frame
export function seaTexture() {
  const n = makeNoise(5);
  const { cv } = paint(512, (u, v) => {
    const w = fbm(n, u * 6, v * 6, 4);
    const ripple = Math.sin((u * 40 + w * 9)) * 0.5 + 0.5;
    const c = mix(hex(0x1b5f8e), hex(0x2f8fb8), w * 0.8 + ripple * 0.2);
    return mix(c, hex(0x7fd0e8), Math.max(0, ripple - 0.86) * 1.2);
  });
  return tex(cv, { repeat: [2, 2] });
}

// ---------------------------------------------------------------- terrain tops (512px = the hex's bounding square)
const POLY = (ctx, s, r) => { ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = ((30 + 60 * k) * Math.PI) / 180; const x = s / 2 + Math.cos(a) * r, y = s / 2 + Math.sin(a) * r; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.closePath(); };

export function terrainTexture(kind, seed = 1) {
  const n = makeNoise(seed * 13 + kind.length), n2 = makeNoise(seed * 7 + 91);
  const S = 512;
  let fn;
  if (kind === 'wood') fn = (u, v) => { const t = fbm(n, u * 10, v * 10, 5); const b = fbm(n2, u * 3, v * 3, 3); return mix(hex(0x2b6330), hex(0x4f8f3c), t * 0.9 + b * 0.2); };
  else if (kind === 'sheep') fn = (u, v) => { const t = fbm(n, u * 8, v * 8, 5); const blade = n2(u * 160, v * 160); return mix(mix(hex(0x5fa336), hex(0x8fc44d), t), hex(0x4d8a2a), blade > 0.7 ? 0.5 : 0); };
  else if (kind === 'wheat') fn = (u, v) => { const t = fbm(n, u * 6, v * 6, 4); const furrow = Math.sin((u * 1.0 + v * 0.18) * 150 + t * 3) * 0.5 + 0.5; return mix(mix(hex(0xd6a532), hex(0xe9c65a), t), hex(0xa97d1e), furrow * 0.4); };
  else if (kind === 'brick') fn = (u, v) => { const t = fbm(n, u * 7, v * 7, 5); const terrace = Math.sin(t * 40) * 0.5 + 0.5; return mix(mix(hex(0x9a4a30), hex(0xc0663f), t), hex(0x7e3722), terrace * 0.35); };
  else if (kind === 'ore') fn = (u, v) => { const t = fbm(n, u * 9, v * 9, 5); const vein = Math.abs(fbm(n2, u * 6, v * 6, 3) - 0.5) < 0.02 ? 0.5 : 0; return mix(mix(hex(0x6b7380), hex(0xa9b1bd), t), hex(0x3b4150), vein); };
  else fn = (u, v) => { const t = fbm(n, u * 5, v * 5, 4); const dune = Math.sin((u * 0.7 + v) * 40 + t * 8) * 0.5 + 0.5; return mix(mix(hex(0xe8cc8e), hex(0xf6e1ab), t), hex(0xc9a468), dune * 0.35); };
  const { cv, ctx } = paint(S, fn);
  // printed rim so each tile reads as a cut piece of card
  ctx.lineJoin = 'round';
  POLY(ctx, S, S * 0.5 * 0.93); ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 6; ctx.stroke();
  POLY(ctx, S, S * 0.5 * 0.985); ctx.strokeStyle = 'rgba(0,0,0,.32)'; ctx.lineWidth = 10; ctx.stroke();
  return tex(cv);
}

export function cardboardTexture() {
  const n = makeNoise(77);
  const { cv } = paint(128, (u, v) => mix(hex(0xd8c8a2), hex(0xbfae86), fbm(n, u * 20, v * 20, 3)));
  return tex(cv, { repeat: [2, 2] });
}

// ---------------------------------------------------------------- number token
export function tokenTexture(num) {
  const S = 256; const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 20, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#f6e8c4'); g.addColorStop(1, '#e2cd9c');
  c.fillStyle = g; c.fillRect(0, 0, S, S);
  c.strokeStyle = 'rgba(120,90,40,.55)'; c.lineWidth = 6; c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 16, 0, Math.PI * 2); c.stroke();
  const hot = num === 6 || num === 8;
  c.fillStyle = hot ? '#b3201a' : '#2b2118';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `700 ${hot ? 132 : 120}px "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif`;
  c.fillText(String(num), S / 2, S / 2 - 14);
  const pips = 6 - Math.abs(7 - num); const gap = 20; const x0 = S / 2 - ((pips - 1) * gap) / 2;
  for (let i = 0; i < pips; i++) { c.beginPath(); c.arc(x0 + i * gap, S / 2 + 78, 7, 0, Math.PI * 2); c.fill(); }
  return tex(cv);
}

// ---------------------------------------------------------------- port disc
export const ICON = {
  wood: (c, s) => { c.fillStyle = '#2f6a2c'; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(s / 2, s * (0.2 + i * 0.16)); c.lineTo(s * (0.72 - i * 0.02), s * (0.42 + i * 0.16)); c.lineTo(s * (0.28 + i * 0.02), s * (0.42 + i * 0.16)); c.closePath(); c.fill(); } c.fillStyle = '#6b4226'; c.fillRect(s * 0.47, s * 0.66, s * 0.06, s * 0.14); },
  brick: (c, s) => { c.fillStyle = '#b4492d'; [[0.22, 0.3], [0.52, 0.3], [0.37, 0.48], [0.22, 0.66], [0.52, 0.66]].forEach(([x, y]) => c.fillRect(s * x, s * y, s * 0.26, s * 0.14)); },
  sheep: (c, s) => { c.fillStyle = '#f4f1ea'; [[0.36, 0.46], [0.5, 0.42], [0.64, 0.46], [0.5, 0.56], [0.4, 0.56], [0.6, 0.56]].forEach(([x, y]) => { c.beginPath(); c.arc(s * x, s * y, s * 0.11, 0, 7); c.fill(); }); c.fillStyle = '#2b2118'; c.beginPath(); c.ellipse(s * 0.76, s * 0.52, s * 0.07, s * 0.08, 0, 0, 7); c.fill(); c.fillRect(s * 0.4, s * 0.62, s * 0.04, s * 0.14); c.fillRect(s * 0.6, s * 0.62, s * 0.04, s * 0.14); },
  wheat: (c, s) => { c.strokeStyle = '#a57b14'; c.fillStyle = '#d9a421'; c.lineWidth = s * 0.02; c.beginPath(); c.moveTo(s / 2, s * 0.82); c.lineTo(s / 2, s * 0.3); c.stroke(); for (let i = 0; i < 5; i++) { const y = s * (0.3 + i * 0.09); [-1, 1].forEach((d) => { c.beginPath(); c.ellipse(s / 2 + d * s * 0.07, y, s * 0.04, s * 0.075, d * 0.6, 0, 7); c.fill(); }); } },
  ore: (c, s) => { c.fillStyle = '#586073'; c.beginPath(); c.moveTo(s * 0.18, s * 0.74); c.lineTo(s * 0.42, s * 0.3); c.lineTo(s * 0.58, s * 0.56); c.lineTo(s * 0.7, s * 0.4); c.lineTo(s * 0.84, s * 0.74); c.closePath(); c.fill(); c.fillStyle = '#eef2f7'; c.beginPath(); c.moveTo(s * 0.34, s * 0.44); c.lineTo(s * 0.42, s * 0.3); c.lineTo(s * 0.5, s * 0.44); c.lineTo(s * 0.42, s * 0.5); c.closePath(); c.fill(); },
};

export function portTexture(type) {
  const S = 256; const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#f8efd8'); g.addColorStop(1, '#e0cc9e'); c.fillStyle = g; c.fillRect(0, 0, S, S);
  c.strokeStyle = 'rgba(100,70,30,.5)'; c.lineWidth = 8; c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 14, 0, 7); c.stroke();
  c.strokeStyle = 'rgba(100,70,30,.25)'; c.lineWidth = 2; c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 28, 0, 7); c.stroke();
  c.fillStyle = '#2b2118'; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (type === 'any') {
    c.font = '700 104px "Iowan Old Style",Georgia,serif'; c.fillText('3:1', S / 2, S / 2 - 6);
    c.font = 'italic 36px Georgia,serif'; c.fillText('any resource', S / 2, S / 2 + 68);
  } else {
    c.save(); c.translate(S * 0.22, S * 0.06); c.scale(0.56, 0.56); ICON[type](c, S); c.restore();
    c.font = '700 70px "Iowan Old Style",Georgia,serif'; c.fillText('2:1', S / 2, S * 0.76);
  }
  return tex(cv);
}

export function softShadowTexture() {
  const S = 128; const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, S, S); return tex(cv);
}

export function glowTexture() {
  const S = 128; const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.35, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, S, S); return tex(cv);
}
