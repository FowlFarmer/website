// Shared toolkit for the asset modules: geometry merging, seeded random, noise, canvas textures.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const TILE_H = 0.14; // top of a land tile; 1 unit = one hex side

export class Merger {
  constructor() { this.parts = []; }
  add(geo, color, m = new THREE.Matrix4()) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    const n = g.attributes.position.count; const col = new Float32Array(n * 3); const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    this.parts.push(g);
    return this;
  }
  mesh(material) {
    const geo = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    const m = new THREE.Mesh(geo, material); m.castShadow = true; m.receiveShadow = true; return m;
  }
}
export const M4 = (x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
export const tint = (hexCol, r, amt = 0.12) => { const c = new THREE.Color(hexCol); c.offsetHSL((r() - 0.5) * amt * 0.4, (r() - 0.5) * amt, (r() - 0.5) * amt); return c; };


export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Smooth value noise on a tiling grid.
export function makeNoise(seed, size = 256) {
  const r = rng(seed); const g = new Float32Array(size * size); for (let i = 0; i < g.length; i++) g[i] = r();
  const at = (x, y) => g[((y & (size - 1)) * size) + (x & (size - 1))];
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}
export const fbm = (n, x, y, oct = 4) => { let v = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < oct; i++) { v += n(x * f, y * f) * a; t += a; a *= 0.5; f *= 2.03; } return v / t; };

export const hex = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function paint(size, fn) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d'); const img = ctx.createImageData(size, size); const d = img.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = fn(x / size, y / size, x, y); const i = (y * size + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { cv, ctx };
}

export function tex(cv, { srgb = true, repeat, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}

