// Playing pieces: hamlets, harbour towns, causeways, the Hollow, number tokens and dice.
// Each piece is sculpted from small bevelled parts and painted per vertex (base coat, dark wash near the
// table, drybrushed edges), then merged into at most one mesh per finish: paint, matte and glow.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { M4, rng, makeNoise, fbm, paint, tex } from './core.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const keep = (m) => { m.userData.keep = true; return m; }; // shared across games: never disposed

// ---------------------------------------------------------------- finishes
const plastic = new Map();
export function plasticMat(color) {
  if (!plastic.has(color)) plastic.set(color, keep(new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.4, envMapIntensity: 0.45 })));
  return plastic.get(color);
}
const paintMat = keep(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.66, metalness: 0, specularIntensity: 0.45, envMapIntensity: 0.45 }));
const matteMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 0.5 }));
const warmGlow = keep(new THREE.MeshStandardMaterial({ color: 0x3a1c06, emissive: 0xff851a, emissiveIntensity: 1.4, roughness: 0.4 }));
const coldGlow = keep(new THREE.MeshStandardMaterial({ color: 0x0c2414, emissive: 0x1cff6a, emissiveIntensity: 1.1, roughness: 0.4 }));

const WOOD = 0x6b4527, WOOD_D = 0x42291a, STONE = 0x77726a, STONE_D = 0x55524e, IRON = 0x26221f;

// Paint chips for one player. The lamp is strong and the tone curve bleaches bright paint, so up-facing
// roofs are mixed deep and saturated; they then read as the player's true colour on the table.
function coats(color) {
  const c = new THREE.Color(color), hsl = c.getHSL({});
  const pale = hsl.s < 0.4;
  const mul = (f) => { const q = c.clone().multiplyScalar(f); if (!pale) q.offsetHSL(0, 0.08, 0); return q; };
  return pale ? { roof: mul(0.46), wall: mul(0.68), deep: mul(0.34), light: mul(0.66) } : { roof: mul(0.5), wall: mul(0.86), deep: mul(0.26), light: mul(0.62) };
}

// ---------------------------------------------------------------- sculpting
class Sculpt {
  constructor(seed = 1) { this.r = rng(seed); this.layers = { paint: [], matte: [], glow: [] }; this.m = new THREE.Matrix4(); }
  // `hi` (optional per-vertex attribute, -1..1) is the brushwork: positive drybrush, negative wash.
  add(layer, geo, color, m, jitter = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    g.applyMatrix4(this.m);
    const p = g.attributes.position, hi = g.attributes.hi, n = p.count, col = new Float32Array(n * 3);
    const base = new THREE.Color(color).multiplyScalar(1 + (this.r() - 0.5) * 2 * jitter);
    for (let i = 0; i < n; i++) {
      const h = hi ? hi.getX(i) : 0, y = Math.min(1, Math.max(0, p.getY(i) / 0.13));
      const k = (0.66 + 0.34 * y * (2 - y)) * (1 + h * (h > 0 ? 0.3 : 0.5)), up = h > 0 ? h * 0.02 : 0;
      col[i * 3] = base.r * k + up; col[i * 3 + 1] = base.g * k + up; col[i * 3 + 2] = base.b * k + up;
    }
    this.layers[layer].push({ p: p.array, n: g.attributes.normal.array, c: col });
    return this;
  }
  group(glow = warmGlow) {
    const out = new THREE.Group();
    for (const [name, mat] of [['paint', paintMat], ['matte', matteMat], ['glow', glow]]) {
      const parts = this.layers[name]; if (!parts.length) continue;
      const geo = new THREE.BufferGeometry();
      for (const [attr, key] of [['position', 'p'], ['normal', 'n'], ['color', 'c']]) {
        const a = new Float32Array(parts.reduce((s, q) => s + q[key].length, 0)); let o = 0;
        for (const q of parts) { a.set(q[key], o); o += q[key].length; }
        geo.setAttribute(attr, new THREE.BufferAttribute(a, 3));
      }
      const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = name !== 'glow'; mesh.receiveShadow = true; out.add(mesh);
    }
    return out;
  }
  box(layer, color, x, y, z, w, h, d, o = {}) { return this.add(layer, cbox(w, h, d, o.b ?? 0.008, o.top ?? 1, o.bottom), color, M4(x, y + h / 2, z, 1, 1, 1, o.ry || 0, o.rx || 0, o.rz || 0), o.j || 0); }
  beam(layer, color, a, b, w, d, o = {}) { // squared timber from a to b
    const dir = b.clone().sub(a), len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize());
    return this.add(layer, cbox(w, len, d, o.b ?? 0.004, 1, true), color, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)), o.j || 0);
  }
}

function raw(pos, nor, hi) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('hi', new THREE.Float32BufferAttribute(hi, 1));
  return g;
}

// Bevelled box for 44 triangles: the chamfer strips borrow their neighbours' normals, so they shade as a
// soft round, and carry the drybrushed edge. `top` tapers the upper end.
function cbox(w, h, d, b = 0.008, top = 1, bottom = false) {
  const half = [w / 2, h / 2, d / 2], pos = [], nor = [], hi = [];
  b = Math.min(b, half[0] * 0.9, half[1] * 0.9, half[2] * 0.9);
  const vert = (s, a) => { const p = s.map((q, i) => q * (half[i] - (i === a ? 0 : b))); const t = p[1] > 0 ? top : 1; return { p: [p[0] * t, p[1], p[2] * t], n: [0, 1, 2].map((i) => (i === a ? s[i] : 0)), a, s }; };
  const tri = (A, B, C, e) => {
    const u = B.p.map((q, i) => q - A.p[i]), v = C.p.map((q, i) => q - A.p[i]);
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const out = [0, 1, 2].reduce((t, i) => t + c[i] * (A.n[i] + B.n[i] + C.n[i]), 0);
    (out < 0 ? [A, C, B] : [A, B, C]).forEach((q) => { pos.push(...q.p); nor.push(...q.n); hi.push(e); });
  };
  const S = [-1, 1];
  for (let a = 0; a < 3; a++) {
    const e = (a + 1) % 3, f = (a + 2) % 3;
    for (const sa of S) { // faces
      if (a === 1 && sa < 0 && !bottom) continue;
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const s = [0, 0, 0]; s[a] = sa; s[e] = x; s[f] = y; return vert(s, a); });
      tri(q[0], q[1], q[2], 0); tri(q[0], q[2], q[3], 0);
    }
    for (const se of S) for (const sf of S) { // edges running along a
      if (!bottom && ((e === 1 && se < 0) || (f === 1 && sf < 0))) continue;
      const mk = (sa, ax) => { const s = [0, 0, 0]; s[a] = sa; s[e] = se; s[f] = sf; return vert(s, ax); };
      const A = mk(-1, e), B = mk(1, e), C = mk(1, f), D = mk(-1, f); tri(A, B, C, 0.8); tri(A, C, D, 0.8);
    }
  }
  for (const x of S) for (const y of S) for (const z of S) if (y > 0 || bottom) tri(vert([x, y, z], 0), vert([x, y, z], 1), vert([x, y, z], 2), 0.8);
  return raw(pos, nor, hi);
}

// Free hexahedron: corners 0-3 run round one side, 4-7 the matching corners of the other. Flat shaded.
function hexa(c, his = null, skip = []) {
  const pos = [], nor = [], hi = [];
  const mid = c.reduce((s, p) => s.add(p), V(0, 0, 0)).multiplyScalar(1 / 8);
  [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].forEach((f, k) => {
    if (skip.includes(k)) return;
    const n = c[f[2]].clone().sub(c[f[0]]).cross(c[f[3]].clone().sub(c[f[1]])).normalize();
    const flip = n.dot(c[f[0]].clone().add(c[f[1]]).add(c[f[2]]).add(c[f[3]]).multiplyScalar(0.25).sub(mid)) < 0;
    if (flip) n.negate();
    for (const i of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { const p = c[f[i]]; pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); hi.push(his ? his[f[i]] : 0); }
  });
  return raw(pos, nor, hi);
}

// Gnarled tapering branch through a list of points.
function branch(pts, r0, r1, sides = 6, per = 3) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), n = (pts.length - 1) * per;
  const g = new THREE.TubeGeometry(curve, n, 1, sides, false), p = g.attributes.position;
  for (let i = 0; i <= n; i++) {
    const c = curve.getPointAt(i / n), rad = (r0 + (r1 - r0) * (i / n)) * (1 + 0.14 * Math.sin(i * 2.4));
    for (let j = 0; j <= sides; j++) { const k = i * (sides + 1) + j; p.setXYZ(k, c.x + (p.getX(k) - c.x) * rad, c.y + (p.getY(k) - c.y) * rad, c.z + (p.getZ(k) - c.z) * rad); }
  }
  g.computeVertexNormals(); return g;
}

// A northern hall with its ridge along local x: battered walls, a sway-backed shingled roof whose ends
// kick up like a hull, crossed gable boards, and lit windows in the gables and the long walls.
function hall(s, C, { L, W, wall, rise, curve = 0.03, rows = 4, cols = 6, over = 0.02, gableWin = [1], sideWin = [], backWin = [], finial = 0.035 }) {
  s.box('paint', C.wall, 0, 0, 0, L, wall, W, { b: 0.01, top: 0.98 });
  const Lr = L + over * 2, Wr = W / 2 + over, y0 = wall - over * 0.9;
  const P = (u, v, sd, off = 0) => { // point on a roof slope; off lifts along the slope normal
    const e = Math.pow(Math.abs(2 * u / Lr), 2.2) * curve * (0.35 + 0.65 * v), len = Math.hypot(rise, Wr);
    return V(u, y0 + rise * v + e + (off * Wr) / len, sd * (Wr * (1 - v) + (off * rise) / len));
  };
  // gable infill, in two halves so that it follows the sway
  for (const e of [-1, 1]) {
    const x = (e * L) / 2 * 0.985, zw = W / 2 * 0.98, yw = wall - 0.012, top = (u) => P(u, 0.97, 1).y;
    s.add('paint', hexa([V(0, yw, -zw), V(x, yw, -zw), V(x, yw, zw), V(0, yw, zw), V(0, top(0), -0.003), V(x, top(x), -0.003), V(x, top(x), 0.003), V(0, top(0), 0.003)], null, [0, 1]), C.wall);
  }
  // shingles: proud and bright at the butt, washed dark where the course above laps over
  for (const sd of [-1, 1]) for (let i = 0; i < rows; i++) {
    const v0 = i / rows - (i ? 0.05 : 0), v1 = (i + 1) / rows;
    const n = cols + (i % 2), cuts = [0];
    for (let j = 1; j < n; j++) cuts.push((j + (i % 2 ? -0.5 : 0) + (s.r() - 0.5) * 0.28) / cols); cuts.push(1);
    for (let j = 0; j < n; j++) {
      const a = -Lr / 2 + cuts[j] * Lr + (j ? 0.0016 : 0), b = -Lr / 2 + cuts[j + 1] * Lr - (j < n - 1 ? 0.0016 : 0), d = v0 - (i ? (s.r() * 0.05) : 0), t = 0.014 + s.r() * 0.004;
      s.add('paint', hexa([P(a, d, sd), P(b, d, sd), P(b, v1, sd), P(a, v1, sd), P(a, d, sd, t), P(b, d, sd, t), P(b, v1, sd, 0.004), P(a, v1, sd, 0.004)], [0, 0, -0.6, -0.6, 0.45, 0.45, -0.45, -0.45], [0, 4]), C.roof, null, 0.09);
    }
  }
  // ridge cap
  const rs = [-0.5, -0.3, 0, 0.3, 0.5].map((k) => P(k * (Lr + 0.01), 1, 1).add(V(0, 0.006, 0)));
  for (let i = 0; i < 4; i++) s.beam('paint', C.light, rs[i], rs[i + 1], 0.02, 0.026, { b: 0.006 });
  // gable boards
  for (const e of [-1, 1]) for (const sd of [-1, 1]) {
    const x = e * (Lr / 2 + 0.004), a = P(e * Lr / 2, -0.02, sd, 0.006), b = P(e * Lr / 2, 1, sd, 0.006);
    a.x = b.x = x + e * sd * 0.003; const k = 1 + finial / b.distanceTo(a);
    s.beam('matte', WOOD_D, a, a.clone().lerp(b, k), 0.013, 0.024, { b: 0.004 });
  }
  const window = (x, y, z, ry, w, h) => {
    const m0 = s.m.clone(); s.m.multiply(M4(x, y, z, 1, 1, 1, ry));
    s.box('matte', WOOD_D, 0, -h / 2 - 0.008, 0, w + 0.02, h + 0.016, 0.012, { b: 0.003 });
    s.add('glow', new THREE.BoxGeometry(w, h, 0.016), 0xffffff, M4(0, 0, 0));
    s.box('matte', WOOD_D, 0, -h / 2, 0.005, 0.006, h, 0.009, { b: 0.001 });
    s.m.copy(m0);
  };
  for (const e of gableWin) window((e * L) / 2 * 0.988, wall + rise * 0.16, 0, (e * Math.PI) / 2, 0.036, 0.05);
  for (const x of sideWin) window(x, wall * 0.54, W / 2 * 0.99, 0, 0.034, 0.045);
  for (const x of backWin) window(x, wall * 0.54, -W / 2 * 0.99, Math.PI, 0.034, 0.045);
}
const at = (s, m, fn) => { const k = s.m.clone(); s.m.multiply(m); fn(); s.m.copy(k); };

function lantern(s, x, y, z, k = 1) {
  // glass flares upward past a small cap, so the light still shows from straight above
  const glass = new THREE.CylinderGeometry(0.023 * k, 0.014 * k, 0.036 * k, 6);
  s.add('glow', glass, 0xffffff, M4(x, y + 0.018 * k, z));
  s.box('matte', IRON, x, y - 0.007 * k, z, 0.032 * k, 0.008 * k, 0.032 * k, { b: 0.002 });
  s.add('matte', new THREE.ConeGeometry(0.0155 * k, 0.018 * k, 6), IRON, M4(x, y + 0.045 * k, z));
}
function rocks(s, list, color = STONE) {
  list.forEach(([x, z, k]) => s.add('matte', new THREE.DodecahedronGeometry(k, 0), color, M4(x, k * 0.3, z, 1.2, 0.75, 1, s.r() * 6, s.r()), 0.16));
}

// ---------------------------------------------------------------- hamlet
export function makeSettlement(color) {
  const s = new Sculpt(11), C = coats(color);
  s.box('matte', STONE, 0, 0, 0.0, 0.43, 0.028, 0.3, { b: 0.01 });
  at(s, M4(0, 0.022, -0.035), () => hall(s, C, { L: 0.37, W: 0.2, wall: 0.125, rise: 0.17, curve: 0.04, rows: 4, cols: 7, gableWin: [-1, 1], sideWin: [0.125], backWin: [-0.09, 0.03] }));
  at(s, M4(-0.065, 0.022, 0.085, 1, 1, 1, -Math.PI / 2), () => hall(s, C, { L: 0.17, W: 0.13, wall: 0.1, rise: 0.115, curve: 0.016, rows: 3, cols: 3, over: 0.016, gableWin: [1], finial: 0.026 }));
  s.box('matte', STONE_D, 0.095, 0.2, -0.07, 0.056, 0.19, 0.056, { b: 0.008, top: 0.86 });
  s.box('matte', STONE, 0.095, 0.385, -0.07, 0.062, 0.018, 0.062, { b: 0.006 });
  s.beam('matte', WOOD_D, V(0.165, 0.02, 0.115), V(0.165, 0.135, 0.115), 0.016, 0.016);
  lantern(s, 0.165, 0.142, 0.115, 1.45);
  rocks(s, [[0.2, 0.02, 0.022], [0.07, 0.135, 0.018], [-0.19, 0.12, 0.024], [-0.2, -0.12, 0.022], [0.19, -0.14, 0.02]]);
  return s.group();
}

// ---------------------------------------------------------------- harbour town
export function makeCity(color) {
  const s = new Sculpt(23), C = coats(color), tx = 0.165, tz = -0.07;
  s.box('matte', STONE, 0, 0, -0.03, 0.6, 0.05, 0.42, { b: 0.014 });
  at(s, M4(-0.115, 0.044, -0.06), () => hall(s, C, { L: 0.33, W: 0.25, wall: 0.15, rise: 0.19, curve: 0.04, rows: 5, cols: 6, gableWin: [-1], sideWin: [-0.1, 0.01], backWin: [-0.09, 0.02], finial: 0.04 }));
  // beacon tower
  const ring = (layer, col, r0, r1, y, h, seg = 14, hi = 0) => { const g = new THREE.CylinderGeometry(r1, r0, h, seg); g.setAttribute('hi', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(hi), 1)); return s.add(layer, g, col, M4(tx, y + h / 2, tz)); };
  ring('matte', STONE_D, 0.138, 0.13, 0.04, 0.06);
  ring('paint', C.wall, 0.124, 0.088, 0.1, 0.42, 16);
  ring('paint', C.light, 0.1165, 0.1085, 0.235, 0.05, 16); ring('paint', C.deep, 0.099, 0.0935, 0.44, 0.035, 16);
  ring('matte', WOOD_D, 0.09, 0.122, 0.505, 0.025, 12); ring('matte', WOOD, 0.124, 0.124, 0.53, 0.012, 12);
  ring('glow', 0xffffff, 0.058, 0.058, 0.54, 0.085, 10);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, x = tx + Math.cos(a) * 0.063, z = tz + Math.sin(a) * 0.063; s.beam('matte', IRON, V(x, 0.54, z), V(x, 0.63, z), 0.01, 0.01, { b: 0.002 }); }
  ring('paint', C.light, 0.1, 0.094, 0.622, 0.014, 12, 0.3); ring('paint', C.roof, 0.094, 0.012, 0.636, 0.1, 12);
  s.add('matte', new THREE.IcosahedronGeometry(0.016, 1), 0xb98a3c, M4(tx, 0.744, tz));
  s.box('matte', WOOD_D, tx, 0.3, tz + 0.103, 0.044, 0.064, 0.014, { b: 0.004, rx: -0.08 }); s.box('glow', 0xffffff, tx, 0.307, tz + 0.107, 0.028, 0.048, 0.014, { b: 0.002, rx: -0.08 });
  s.box('matte', WOOD_D, tx, 0.3, tz - 0.103, 0.044, 0.064, 0.014, { b: 0.004, rx: 0.08 }); s.box('glow', 0xffffff, tx, 0.307, tz - 0.107, 0.028, 0.048, 0.014, { b: 0.002, rx: 0.08 });
  // boathouse on the quay
  at(s, M4(0.15, 0.044, 0.105, 1, 1, 1, -Math.PI / 2), () => hall(s, C, { L: 0.17, W: 0.15, wall: 0.1, rise: 0.12, curve: 0.016, rows: 3, cols: 3, over: 0.016, gableWin: [1], finial: 0.026 }));
  // jetty
  for (let i = 0; i < 5; i++) s.box('matte', WOOD, -0.25 + i * 0.05, 0.04, 0.215 + (i % 2) * 0.006, 0.046, 0.018, 0.13, { b: 0.004, j: 0.14 });
  for (const x of [-0.285, -0.015]) { s.beam('matte', WOOD_D, V(x, 0, 0.255), V(x, 0.1, 0.255), 0.024, 0.024); }
  lantern(s, -0.285, 0.107, 0.255, 1.45);
  s.box('paint', C.light, -0.07, 0.056, 0.2, 0.05, 0.045, 0.05, { ry: 0.3, j: 0.05 }); s.box('matte', WOOD, -0.125, 0.056, 0.185, 0.038, 0.034, 0.038, { ry: -0.2 });
  rocks(s, [[0.28, 0.16, 0.026], [0.3, -0.06, 0.026], [-0.3, -0.2, 0.026], [0.03, 0.19, 0.022]]);
  return s.group();
}

// ---------------------------------------------------------------- causeway
export function makeRoad(color, len = 0.6) {
  const s = new Sculpt(37), C = coats(color), n = Math.max(3, Math.round(len / 0.068)), w = len / n;
  for (const z of [-0.05, 0.05]) s.box('matte', WOOD_D, 0, 0, z, len * 0.98, 0.04, 0.03, { b: 0.004 });
  for (let i = 0; i < n; i++) s.box('paint', C.roof, -len / 2 + w * (i + 0.5), 0.034 + s.r() * 0.004, (s.r() - 0.5) * 0.006, w - 0.007, 0.032, 0.16, { b: 0.007, j: 0.1, ry: (s.r() - 0.5) * 0.05 });
  for (const z of [-0.068, 0.068]) s.box('paint', C.light, 0, 0.066, z, len, 0.026, 0.026, { b: 0.007, bottom: true });
  for (const x of [-1, 1]) for (const z of [-0.068, 0.068]) s.box('matte', WOOD_D, x * (len / 2 - 0.035), 0, z, 0.03, 0.1, 0.034, { b: 0.006 });
  return s.group();
}

// ---------------------------------------------------------------- the Hollow
export function makeRobber() {
  const s = new Sculpt(53); const CLOAK = 0x33404a, BONE = 0xb9ae98;
  // cloak: one folded skin from ragged hem to shoulders, stooped forward
  const N = 30, M = 13, pos = [], idx = [], hi = [];
  const prof = [[0.0, 0.158], [0.03, 0.15], [0.1, 0.126], [0.2, 0.104], [0.3, 0.094], [0.36, 0.09], [0.4, 0.07], [0.43, 0.04]];
  const rad = (y) => { let i = 0; while (i < prof.length - 2 && prof[i + 1][0] < y) i++; const [a, b] = [prof[i], prof[i + 1]]; return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0]))); };
  for (let i = 0; i <= M; i++) for (let j = 0; j <= N; j++) {
    const a = (j / N) * Math.PI * 2, t = i / M, fold = Math.sin(a * 7 + t * 2.2) * 0.6 + Math.sin(a * 4 - t * 1.5 + 1) * 0.4;
    const y = 0.03 + t * 0.4 + (1 - t) ** 4 * 0.035 * Math.sin(a * 9 + 0.5), r = rad(y) * (1 + fold * 0.13 * (1 - t * 0.75));
    pos.push(Math.cos(a) * r, y, Math.sin(a) * r * 0.94 + t * t * 0.03); hi.push(fold * 0.75 * (1 - t * 0.5));
    if (i < M && j < N) { const k = i * (N + 1) + j; idx.push(k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2); }
  }
  const skin = (pos, idx, hi) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('hi', new THREE.Float32BufferAttribute(hi, 1)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  { const g = skin(pos, idx, hi).toNonIndexed(); g.computeVertexNormals(); s.add('matte', g, CLOAK); } // flat facets: hewn, not cloth
  // hood: a drawn-back teardrop whose front caves in to an empty dark
  { const pos = [], idx = [], hi = [], U = 20, W = 14, face = V(0, 0.12, 1).normalize();
    for (let i = 0; i <= W; i++) for (let j = 0; j <= U; j++) {
      const th = (i / W) * Math.PI, ph = (j / U) * Math.PI * 2, d = V(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
      const ang = Math.acos(Math.min(1, d.dot(face))), cave = ang < 0.72, lip = Math.exp(-(((ang - 0.86) / 0.16) ** 2));
      const k = cave ? 0.35 : 1 + lip * 0.14, peak = Math.max(0, d.y) ** 3;
      pos.push(d.x * 0.084 * k, d.y * 0.094 * k + peak * 0.03, d.z * 0.09 * k - peak * 0.05); hi.push(cave ? -1.9 : lip * 0.9);
      if (i < W && j < U) { const q = i * (U + 1) + j; idx.push(q, q + 1, q + U + 1, q + 1, q + U + 2, q + U + 1); }
    }
    s.add('matte', skin(pos, idx, hi), CLOAK, M4(0, 0.445, 0.04)); }
  for (const x of [-0.021, 0.021]) s.add('glow', new THREE.SphereGeometry(0.0105, 6, 5), 0xffffff, M4(x, 0.452, 0.088, 1, 0.75, 1));
  // driftwood: a crown of snags off the back, ribs wrapping the cloak, a crooked staff
  const wood = (pts, a, b, per = 3) => s.add('matte', branch(pts, a, b, 6, per), BONE, null, 0.12);
  wood([[0.04, 0.33, -0.07], [0.09, 0.43, -0.085], [0.1, 0.52, -0.06], [0.145, 0.6, -0.07]], 0.019, 0.005);
  wood([[0.098, 0.49, -0.07], [0.145, 0.52, -0.05], [0.16, 0.56, -0.02]], 0.01, 0.004, 2);
  wood([[-0.04, 0.33, -0.07], [-0.095, 0.42, -0.08], [-0.1, 0.5, -0.055], [-0.14, 0.56, -0.07]], 0.019, 0.005);
  wood([[-0.1, 0.46, -0.07], [-0.15, 0.48, -0.04], [-0.165, 0.525, -0.03]], 0.01, 0.004, 2);
  wood([[0.0, 0.36, -0.08], [0.01, 0.48, -0.1], [-0.015, 0.58, -0.085]], 0.014, 0.004);
  for (const sd of [-1, 1]) wood([[sd * 0.025, 0.22, 0.126], [sd * 0.088, 0.24, 0.088], [sd * 0.112, 0.27, 0.0]], 0.003, 0.013, 2);
  // mantle of split driftwood shards, layered over the shoulders like ragged feathers
  for (const [cnt, y, r0, len, off] of [[11, 0.335, 0.1, 0.105, 0], [9, 0.385, 0.074, 0.085, 0.3]]) for (let i = 0; i < cnt; i++) {
    const a = off + (i / cnt) * Math.PI * 2 + (s.r() - 0.5) * 0.12, l = len * (0.8 + s.r() * 0.45), w = 0.026 + s.r() * 0.007, c = V(0, y, 0.02);
    const o = V(Math.cos(a), 0, Math.sin(a) * 0.94), t = V(-Math.sin(a), 0, Math.cos(a)), Q = (out, down, side, lift = 0) => c.clone().addScaledVector(o, out + lift).addScaledVector(t, side).add(V(0, -down + lift * 0.5, 0));
    const e = r0 + l * 0.42, d = l * 0.86, k = (s.r() - 0.5) * 0.02;
    s.add('matte', hexa([Q(e, d, k - 0.006), Q(e, d * 0.9, k + 0.009), Q(r0 - 0.03, -0.02, w * 0.7), Q(r0 - 0.03, -0.02, -w * 0.7), Q(e, d, k - 0.005, 0.01), Q(e, d * 0.9, k + 0.008, 0.01), Q(r0 - 0.03, -0.02, w * 0.6, 0.014), Q(r0 - 0.03, -0.02, -w * 0.6, 0.014)], [0.3, 0.3, -0.7, -0.7, 0.4, 0.4, -0.7, -0.7]), i % 3 ? 0x8f8674 : 0x746d61, null, 0.16);
  }
  wood([[0.13, 0.0, 0.1], [0.14, 0.16, 0.105], [0.125, 0.3, 0.11], [0.14, 0.42, 0.1], [0.12, 0.475, 0.125], [0.075, 0.455, 0.16]], 0.013, 0.006, 2);
  wood([[0.08, 0.36, 0.02], [0.13, 0.33, 0.06], [0.132, 0.3, 0.105]], 0.016, 0.009, 2);
  s.beam('matte', IRON, V(0.078, 0.455, 0.158), V(0.078, 0.4, 0.158), 0.005, 0.005, { b: 0.001 });
  lantern(s, 0.078, 0.318, 0.16, 1.75);
  for (let i = 0; i < 9; i++) { const a = i * 0.698 + s.r() * 0.3, k = 0.032 + s.r() * 0.014; s.add('matte', new THREE.DodecahedronGeometry(k, 0), i % 3 ? 0x8d8a82 : 0x6a6d6b, M4(Math.cos(a) * 0.142, k * 0.5, Math.sin(a) * 0.142, 1.1, 0.8, 1, s.r() * 6, s.r()), 0.15); }
  return s.group(coldGlow);
}

// ---------------------------------------------------------------- number tokens
// Numerals are drawn as strokes in a unit cell (x 0..w, y 0 top..1 bottom), so they look the same everywhere.
const DIGITS = {
  0: [0.62, (c) => { c.ellipse(0.31, 0.5, 0.31, 0.5, 0, 0, 7); }],
  1: [0.3, (c) => { c.moveTo(0, 0.2); c.lineTo(0.24, 0); c.lineTo(0.24, 1); }],
  2: [0.6, (c) => { c.moveTo(0.02, 0.26); c.bezierCurveTo(0.06, -0.09, 0.6, -0.09, 0.58, 0.3); c.bezierCurveTo(0.57, 0.54, 0.2, 0.74, 0.02, 1); c.lineTo(0.61, 1); }],
  3: [0.58, (c) => { c.moveTo(0.03, 0.0); c.lineTo(0.54, 0.0); c.lineTo(0.25, 0.39); c.bezierCurveTo(0.69, 0.36, 0.69, 1.0, 0.27, 1.0); c.bezierCurveTo(0.14, 1.0, 0.05, 0.95, 0, 0.84); }],
  4: [0.66, (c) => { c.moveTo(0.46, 1); c.lineTo(0.46, 0); c.lineTo(0, 0.7); c.lineTo(0.66, 0.7); }],
  5: [0.58, (c) => { c.moveTo(0.53, 0); c.lineTo(0.1, 0); c.lineTo(0.05, 0.44); c.bezierCurveTo(0.24, 0.3, 0.58, 0.36, 0.58, 0.68); c.bezierCurveTo(0.58, 1.06, 0.14, 1.1, 0, 0.86); }],
  6: [0.62, (c) => { c.moveTo(0.47, 0); c.bezierCurveTo(0.2, 0.2, 0.0, 0.42, 0, 0.69); c.moveTo(0.62, 0.69); c.ellipse(0.31, 0.69, 0.31, 0.31, 0, 0, 7); }],
  8: [0.6, (c) => { c.ellipse(0.3, 0.23, 0.235, 0.23, 0, 0, 7); c.moveTo(0.6, 0.72); c.ellipse(0.3, 0.72, 0.3, 0.28, 0, 0, 7); }],
};
DIGITS[9] = [0.62, (c) => { c.moveTo(0.15, 1); c.bezierCurveTo(0.42, 0.8, 0.62, 0.58, 0.62, 0.31); c.moveTo(0.62, 0.31); c.ellipse(0.31, 0.31, 0.31, 0.31, 0, 0, 7); }];

const TOK = 512, tokenMats = new Map(); let grounds = null;
function tokenGrounds() {
  if (grounds) return grounds;
  const n = makeNoise(71, 64), slate = makeNoise(97, 64);
  return (grounds = {
    bone: paint(256, (x, y) => { const g = fbm(n, x * 5, y * 30, 3), f = fbm(n, x * 7 + 9, y * 7, 3), k = 0.86 + g * 0.16 + (f - 0.5) * 0.16; return [196 * k, 177 * k, 138 * k * (0.96 + f * 0.06)]; }).cv,
    slate: paint(256, (x, y) => { const g = fbm(slate, x * 6, y * 22, 4), k = 0.72 + g * 0.5; return [92 * k, 25 * k, 22 * k]; }).cv,
  });
}
function tokenMat(num) {
  if (tokenMats.has(num)) return tokenMats.get(num);
  const hot = num === 6 || num === 8, G = tokenGrounds(), R = TOK / 2;
  const mk = () => { const cv = document.createElement('canvas'); cv.width = cv.height = TOK; return [cv, cv.getContext('2d')]; };
  const [cv, c] = mk(), [bv, b] = mk();
  c.save(); c.translate(R, R); c.rotate(num * 0.9); c.drawImage(hot ? G.slate : G.bone, -R * 1.45, -R * 1.45, R * 2.9, R * 2.9); c.restore();
  const v = c.createRadialGradient(R, R, R * 0.5, R, R, R); v.addColorStop(0, 'rgba(40,20,5,0)'); v.addColorStop(1, hot ? 'rgba(10,0,0,.45)' : 'rgba(70,42,14,.5)'); c.fillStyle = v; c.fillRect(0, 0, TOK, TOK);
  b.fillStyle = '#fff'; b.fillRect(0, 0, TOK, TOK); b.globalAlpha = 0.16; b.drawImage(hot ? G.slate : G.bone, 0, 0, TOK, TOK); b.globalAlpha = 1;
  const ink = hot ? '#ffdf9c' : '#25160d';
  const both = (fn) => { c.strokeStyle = c.fillStyle = ink; fn(c); b.strokeStyle = b.fillStyle = '#222'; fn(b); };
  const ringAt = (r, w) => both((q) => { q.lineWidth = w; q.beginPath(); q.arc(R, R, r * R, 0, 7); q.stroke(); });
  if (hot) { ringAt(0.85, 13); } else { ringAt(0.84, 4); }
  const ds = String(num).split('').map((d) => DIGITS[d]), H = TOK * (hot ? 0.43 : 0.4), gap = 0.27, sq = ds.length > 1 ? 0.86 : 1;
  const w = ds.reduce((t, d) => t + d[0], 0) + gap * (ds.length - 1);
  both((q) => {
    q.save(); q.translate(R - (w * H * sq) / 2, TOK * 0.245); q.lineCap = 'round'; q.lineJoin = 'round'; q.lineWidth = TOK * (hot ? 0.088 : 0.074);
    ds.forEach(([dw, draw]) => { q.save(); q.scale(H * sq, H); q.beginPath(); draw(q); q.restore(); q.stroke(); q.translate((dw + gap) * H * sq, 0); });
    q.restore();
    const pips = 6 - Math.abs(7 - num), pr = TOK * (hot ? 0.027 : 0.025), step = pr * 2.7;
    for (let i = 0; i < pips; i++) { q.beginPath(); q.arc(R + (i - (pips - 1) / 2) * step, TOK * 0.785, pr, 0, 7); q.fill(); }
  });
  const map = tex(cv), bumpMap = tex(bv, { srgb: false });
  const m = keep(new THREE.MeshStandardMaterial({ map, bumpMap, bumpScale: 3, roughness: 0.68, metalness: 0, envMapIntensity: 0.5 }));
  tokenMats.set(num, m); return m;
}
export function makeToken(num) {
  // a lathe with a worn, slightly uneven outline; planar UVs carry the face art over the rounded rim
  const r = rng(num * 31 + 5), ph = [r() * 6, r() * 6, r() * 6], SEG = 48, pos = [], uv = [], idx = [];
  const prof = [[0.0, 0.05], [0.2, 0.0505], [0.283, 0.05], [0.299, 0.046], [0.309, 0.036], [0.312, 0.022], [0.305, 0.006], [0.296, 0]];
  prof.forEach(([rad, y]) => { for (let j = 0; j <= SEG; j++) {
    const a = (j / SEG) * Math.PI * 2, k = 1 + (rad > 0.25 ? 0.008 * Math.sin(a * 2 + ph[0]) + 0.006 * Math.sin(a * 5 + ph[1]) + 0.004 * Math.sin(a * 9 + ph[2]) : 0);
    const x = Math.cos(a) * rad * k, z = Math.sin(a) * rad * k; pos.push(x, y, z); uv.push(0.5 + x / 0.64, 0.5 - z / 0.64);
  } });
  for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < SEG; j++) { const k = i * (SEG + 1) + j; idx.push(k, k + 1, k + SEG + 1, k + 1, k + SEG + 2, k + SEG + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, tokenMat(num)); m.castShadow = m.receiveShadow = true;
  const g = new THREE.Group(); g.add(m); return g;
}

// ---------------------------------------------------------------- dice
export const DICE_FACES = [3, 4, 1, 6, 2, 5]; // values on +x -x +y -y +z -z
export const DICE_NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((a) => V(...a));
const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
let die = null;
function dieParts() {
  if (die) return die;
  // all six faces share one 3x2 atlas, so a die is a single draw call
  const S = 256, mk = () => { const cv = document.createElement('canvas'); cv.width = S * 3; cv.height = S * 2; return [cv, cv.getContext('2d')]; };
  const [cv, c] = mk(), [bv, b] = mk();
  c.drawImage(tokenGrounds().bone, 0, 0, S * 3, S * 2); c.fillStyle = 'rgba(222,206,172,.6)'; c.fillRect(0, 0, S * 3, S * 2);
  b.fillStyle = '#fff'; b.fillRect(0, 0, S * 3, S * 2);
  DICE_FACES.forEach((n, i) => PIPS[n].forEach(([px, py]) => {
    const x = ((i % 3) + 0.5) * S + px * S * 0.24, y = (Math.floor(i / 3) + 0.5) * S + py * S * 0.24, r = S * (n === 1 ? 0.13 : 0.088);
    c.fillStyle = n === 1 ? '#a8321c' : '#2a1a12'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    const g = b.createRadialGradient(x, y, 0, x, y, r * 1.08); [0, 0.25, 0.5, 0.75, 1].forEach((t) => { const q = Math.round(70 + 185 * t * t); g.addColorStop(t, `rgb(${q},${q},${q})`); }); b.fillStyle = g; b.beginPath(); b.arc(x, y, r * 1.08, 0, 7); b.fill();
  }));
  const mat = keep(new THREE.MeshPhysicalMaterial({ map: tex(cv), bumpMap: tex(bv, { srgb: false }), bumpScale: 2, roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.28, envMapIntensity: 0.5 }));
  return (die = { mat, S });
}
export function makeDie() {
  const { mat } = dieParts(), geo = new RoundedBoxGeometry(0.42, 0.42, 0.42, 4, 0.062), uv = geo.attributes.uv, p = geo.attributes.position, h = 0.21;
  const per = p.count / 6; // RoundedBoxGeometry lays its faces out in +x -x +y -y +z -z order
  for (let i = 0; i < p.count; i++) {
    const f = Math.floor(i / per), x = p.getX(i) / h, y = p.getY(i) / h, z = p.getZ(i) / h;
    const [u, v] = [[-z, y], [z, y], [x, -z], [x, z], [x, y], [-x, y]][f]; // projected flat on each face
    uv.setXY(i, ((f % 3) + 0.5 + u * 0.5) / 3, 1 - (Math.floor(f / 3) + 0.5 - v * 0.5) / 2);
  }
  geo.clearGroups();
  const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m;
}
