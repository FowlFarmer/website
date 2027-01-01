// Terrain for the island tiles: painted ground textures and the miniature scenery standing on them.
// Everything is procedural and seeded. Scenery is emitted into one vertex-coloured mesh per tile (plus a
// small water mesh on the tidal flat); colours darken toward the ground to stand in for ambient occlusion.
// The same seed for terrainDeco and terrainTexture makes the painted contact shadows line up.
import * as THREE from 'three';
import { TILE_H, rng, makeNoise, tex } from './core.js';

export const decoMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0, envMapIntensity: 0.7 });
decoMaterial.userData.keep = true;
const waterMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, metalness: 0.1, envMapIntensity: 2 });
waterMaterial.userData.keep = true;

// ---------------------------------------------------------------- small maths
const { sin, cos, PI, min, max, abs, floor, hypot, sqrt, atan2 } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const colCache = new Map();
const C = (h) => { let c = colCache.get(h); if (!c) { const k = new THREE.Color(h); colCache.set(h, c = [k.r, k.g, k.b]); } return c; }; // linear rgb
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const noiseA = makeNoise(7, 64);
const n3 = (x, y, z) => noiseA(x + z * 0.71 + 40, y + z * 0.53 + 40) * 2 - 1;

// ---------------------------------------------------------------- geometry sink
class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; }
  get tris() { return this.p.length / 9; }
  // Flat triangle; colour is a function of (centroid, normal) or a plain colour, optionally one per corner.
  tri(a, b, c, col, cb, cc) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = hypot(nx, ny, nz); if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    if (typeof col === 'function') col = col([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], [nx, ny, nz]);
    this.p.push(...a, ...b, ...c); this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz); this.c.push(...col, ...(cb || col), ...(cc || col));
  }
  quad(a, b, c, d, ca, cb, cc, cd) { this.tri(a, b, c, ca, cb, cc); this.tri(a, c, d, ca, cc, cd); }
  // Smooth-shaded triangle with explicit normals.
  smooth(ps, ns, cs) { for (let i = 0; i < 3; i++) { this.p.push(...ps[i]); this.n.push(...ns[i]); this.c.push(...cs[i]); } }
  mesh(material, cast = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    const m = new THREE.Mesh(g, material); m.castShadow = cast; m.receiveShadow = true; return m;
  }
}

const icoCache = {};
function ico(detail) {
  if (!icoCache[detail]) { const g = new THREE.IcosahedronGeometry(1, detail), a = g.attributes.position.array; icoCache[detail] = Array.from({ length: a.length / 3 }, (_, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]); g.dispose(); }
  return icoCache[detail];
}
// Lumpy ellipsoid. `col(t, n)` gets height 0..1 and the sphere normal.
function blob(k, x, y, z, sx, sy, sz, col, { d = 1, amp = 0.12, freq = 2, ry = 0, rz = 0, flat = false, cut = -1, seed = 0 } = {}) {
  const v = ico(d), cr = cos(ry), sr = sin(ry), cz = cos(rz), sz_ = sin(rz);
  const at = (q) => {
    const m = 1 + amp * n3(q[0] * freq + seed, q[1] * freq + seed * 1.7, q[2] * freq);
    const px = q[0] * m * sx, py = max(q[1] * m, cut) * sy, pz = q[2] * m * sz;
    const rx = px * cz - py * sz_, ryy = px * sz_ + py * cz;
    return [x + rx * cr + pz * sr, y + ryy, z - rx * sr + pz * cr];
  };
  const nn = (q) => { let a = q[0] / sx, b = q[1] / sy, c = q[2] / sz; const l = hypot(a, b, c); a /= l; b /= l; c /= l; const rx = a * cz - b * sz_, ryy = a * sz_ + b * cz; return [rx * cr + c * sr, ryy, -rx * sr + c * cr]; };
  for (let i = 0; i < v.length; i += 3) {
    const q = [v[i], v[i + 1], v[i + 2]]; if (cut > -1 && q[0][1] < cut && q[1][1] < cut && q[2][1] < cut) continue;
    const ps = q.map(at), cs = q.map((e) => col(e[1] * 0.5 + 0.5, e));
    if (flat) k.tri(ps[0], ps[1], ps[2], cs[0], cs[1], cs[2]); else k.smooth(ps, q.map(nn), cs);
  }
}
// Box with jittered corners, flat shaded; base darker than top.
function block(k, x, y, z, w, h, d, ry, col, { jit = 0, r = null, rx = 0, dark = 0.6 } = {}) {
  const c = cos(ry), s = sin(ry), j = () => (r ? (r() - 0.5) * 2 * jit : 0), cx = cos(rx), sx = sin(rx);
  const P = []; for (let i = 0; i < 8; i++) {
    const a = ((i & 1) - 0.5) * w * (1 + j()), b0 = ((i >> 1) & 1) * h * (1 + j()), e0 = ((i >> 2) - 0.5) * d * (1 + j());
    const b = b0 * cx - e0 * sx, e = b0 * sx + e0 * cx; P.push([x + a * c + e * s, y + b, z - a * s + e * c]);
  }
  const lo = mul(col, dark), hi = col, top = mul(col, 1.12);
  const side = (a, b) => k.quad(P[a], P[b], P[b + 2], P[a + 2], lo, lo, hi, hi);
  side(4, 5); side(1, 0); side(5, 1); side(0, 4);
  k.quad(P[6], P[7], P[3], P[2], top, top, top, top);
}
// Tapered tube through points [x,y,z,r]; ends capped with endCol.
function tube(k, pts, sides, col, endCol) {
  const rings = pts.map((p, i) => {
    const a = pts[max(0, i - 1)], b = pts[min(pts.length - 1, i + 1)];
    const t = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const u = new THREE.Vector3(0, 1, 0).cross(t); if (u.lengthSq() < 0.01) u.set(1, 0, 0).addScaledVector(t, -t.x); u.normalize(); const v = t.clone().cross(u);
    return Array.from({ length: sides }, (_, s) => { const q = (s / sides) * PI * 2, n = [u.x * cos(q) + v.x * sin(q), u.y * cos(q) + v.y * sin(q), u.z * cos(q) + v.z * sin(q)]; return { p: [p[0] + n[0] * p[3], p[1] + n[1] * p[3], p[2] + n[2] * p[3]], n, c: col(i / (pts.length - 1), n, s) }; });
  });
  for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < sides; s++) {
    const a = rings[i][s], b = rings[i][(s + 1) % sides], c = rings[i + 1][(s + 1) % sides], d = rings[i + 1][s];
    k.smooth([a.p, b.p, c.p], [a.n, b.n, c.n], [a.c, b.c, c.c]); k.smooth([a.p, c.p, d.p], [a.n, c.n, d.n], [a.c, c.c, d.c]);
  }
  if (endCol) for (const e of [0, rings.length - 1]) {
    const R = rings[e], o = pts[e].slice(0, 3), rim = mul(endCol, 0.6);
    for (let s = 0; s < sides; s++) { const a = R[s].p, b = R[(s + 1) % sides].p; if (e) k.tri(a, b, o, rim, rim, endCol); else k.tri(b, a, o, rim, rim, endCol); }
  }
}
// Rolling ground ring between the number's clearing and the tile's rim. Sinks just below the tile at both ends.
function relief(k, H, col, { nt = 64, nr = 9, r0 = 0.385, r1 = 0.8 } = {}) {
  const e = 0.01, rows = [];
  for (let i = 0; i <= nr; i++) {
    const r = lerp(r0, r1, i / nr), row = [];
    for (let j = 0; j < nt; j++) {
      const a = (j / nt) * PI * 2, x = cos(a) * r, z = sin(a) * r, h = H(x, z);
      const nx = (H(x - e, z) - H(x + e, z)) / (2 * e), nz = (H(x, z - e) - H(x, z + e)) / (2 * e), l = hypot(nx, 1, nz);
      row.push({ h, p: [x, TILE_H + h - 0.004, z], n: [nx / l, 1 / l, nz / l], c: col(x, z, h, 1 / l) });
    }
    rows.push(row);
  }
  for (let i = 0; i < nr; i++) for (let j = 0; j < nt; j++) {
    const a = rows[i][j], b = rows[i][(j + 1) % nt], c = rows[i + 1][(j + 1) % nt], d = rows[i + 1][j];
    if (max(a.h, b.h, c.h, d.h) < 0.0045) continue;
    k.smooth([a.p, b.p, c.p], [a.n, b.n, c.n], [a.c, b.c, c.c]); k.smooth([a.p, c.p, d.p], [a.n, c.n, d.n], [a.c, c.c, d.c]);
  }
}
// Height from a few soft mounds [x, z, radius, height], held to zero at the clearing and rim.
const mounds = (list) => (x, z) => {
  const r = hypot(x, z); let h = 0; for (const m of list) { const q = ((x - m[0]) ** 2 + (z - m[1]) ** 2) / (m[2] * m[2]); if (q < 1) h = max(h, m[3] * (1 - q) ** 2) + min(h, m[3] * (1 - q) ** 2) * 0.35; }
  return h * step(0.385, 0.47, r) * (1 - step(0.69, 0.795, r));
};

// Angles are measured from the back of the tile (away from the player), positive to the right; `mir` flips a layout.
const placer = (mir) => (deg, r) => { const a = (deg * PI) / 180; return [sin(a) * r * mir, -cos(a) * r]; };

// The painted ground's colour at a point (linear), so raised ground grows out of the texture without a seam.
function groundAt(kind, s) {
  const { broad } = getFields(), r = rng(s ^ 0x5bd1), ox = floor(r() * SIZE), oy = floor(r() * SIZE), g = ground[kind], A = C(g.ha), B = C(g.hb), D = C(g.hc);
  return (x, z) => { const px = floor((x + 1) * SIZE / 2), py = floor((1 - z) * SIZE / 2), n = broad[((py + oy) & MASK) * SIZE + ((px + ox) & MASK)], m = broad[((py + 200) & MASK) * SIZE + ((px + oy) & MASK)]; return mixc(mixc(A, B, clamp((n - 0.5) * 1.7 + 0.5)), D, clamp((m - 0.58) * 4) * g.u); };
}

// ---------------------------------------------------------------- pinewood
function pineTier(k, r, x, y, z, rad, h, n, wind, dark, light) {
  const N = n * 2, ph = r() * 6.28, top = [x, y + h, z], mid = [], rim = [];
  for (let i = 0; i < N; i++) {
    const a = ph + (i / N) * PI * 2, w = 1 + wind * cos(a - 0.35), tip = i % 2 ? 0.68 : 1, q = rad * w * tip * (0.92 + r() * 0.16);
    rim.push([x + cos(a) * q, y - (i % 2 ? 0 : h * 0.16), z + sin(a) * q]);
    mid.push([x + cos(a) * rad * w * 0.44, y + h * (i % 2 ? 0.36 : 0.5), z + sin(a) * rad * w * 0.44]);
  }
  const cT = mixc(dark, light, 0.5), cM = mixc(dark, light, 0.25), under = mul(dark, 0.45), o = [x, y + h * 0.2, z];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, ci = i % 2 ? mul(dark, 0.8) : light, cj = j % 2 ? mul(dark, 0.8) : light;
    k.tri(mid[j], mid[i], top, cM, cM, cT); k.quad(rim[j], rim[i], mid[i], mid[j], cj, ci, cM, cM); k.tri(rim[i], rim[j], o, under);
  }
}
function pine(k, r, x, z, y0, h, hue) {
  const lean = h * (0.16 + r() * 0.1), tiers = h > 0.4 ? 5 : h > 0.27 ? 4 : 3, base = h * 0.16, rad = h * (0.3 + r() * 0.05);
  const at = (t) => [x + lean * t * t, y0 + h * t, z + lean * 0.3 * t * t];
  const bark = C(0x5d3a26); tube(k, [0, 0.25, 0.5].map((t) => [...at(t), h * 0.045 * (1 - t)]), 5, (t) => mul(bark, 0.45 + t));
  const dark = mixc(C(0x17352b), C(0x27472a), hue), light = mixc(C(0x4f7c50), C(0x7c9149), hue);
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers, p = at(0.16 + t * 0.66), s = 1 - t * 0.74, g = 0.72 + t * 0.4;
    pineTier(k, r, p[0], p[1], p[2], rad * s, (h - base) * (0.42 - t * 0.1), i < 2 ? 8 : 6, 0.24, mul(dark, g), mul(light, g));
  }
}
function buildWood(k, r, P, out) {
  const ms = [[...P(-40, 0.6), 0.34, 0.075], [...P(30, 0.6), 0.3, 0.05]];
  const H = mounds(ms);
  const gr = groundAt('wood', out.s);
  relief(k, H, (x, z, h) => { const n = n3(x * 7, z * 7, 1); return mixc(gr(x, z), mixc(mixc(C(0x3c4728), C(0x5b6a38), clamp(h * 10 + n * 0.35)), C(0x6b4a2a), clamp(n3(x * 4, z * 4, 5) * 0.5)), step(0.004, 0.045, h)); });
  // One tall stand at the back, a second lower one, and a few outliers: big, medium, small.
  const spots = [[-34, 0.6, 0.56], [-57, 0.58, 0.47], [-12, 0.63, 0.49], [-47, 0.68, 0.4], [-76, 0.64, 0.36], [-22, 0.47, 0.33], [13, 0.68, 0.37],
    [40, 0.6, 0.47], [60, 0.66, 0.37], [30, 0.68, 0.33], [78, 0.58, 0.3], [-66, 0.48, 0.27], [-3, 0.49, 0.26], [24, 0.52, 0.3], [51, 0.49, 0.24], [-88, 0.68, 0.3], [-35, 0.68, 0.44], [70, 0.68, 0.3], [-98, 0.6, 0.25], [97, 0.68, 0.22], [-112, 0.69, 0.17], [118, 0.58, 0.15]];
  for (const [a, d, h] of spots) { const [x, z] = P(a + (r() - 0.5) * 9, min(0.67, d) + (r() - 0.5) * 0.03), hh = h * (0.92 + r() * 0.14); pine(k, r, x, z, TILE_H + H(x, z) - 0.01, hh, r()); out.blobs.push([x + 0.03, z, hh * 0.5, 0.5]); }
  // Undergrowth and the fallen log, kept low at the front.
  const [lx, lz] = P(-158, 0.6), la = (P(1, 1)[0] > 0 ? 0.25 : -0.25) + (r() - 0.5) * 0.3, dx = cos(la), dz = sin(la), bark = C(0x6a4630), moss = C(0x6f8340);
  const L = [-0.19, -0.07, 0.06, 0.18].map((t, i) => [lx + dx * t, TILE_H + 0.036 + (i % 2) * 0.004, lz + dz * t, 0.04 - i * 0.004]);
  tube(k, L, 9, (t, n, s) => mixc(mul(bark, 0.55 + 0.45 * (n[1] * 0.5 + 0.5) + (s % 2) * 0.12), moss, step(0.55, 0.95, n[1] + n3(t * 5, 1, s) * 0.3) * 0.85), C(0xb98d58));
  tube(k, [[lx + dx * 0.03, TILE_H + 0.05, lz + dz * 0.03, 0.013], [lx + dx * 0.07, TILE_H + 0.105, lz + dz * 0.07 - 0.015, 0.007]], 5, () => bark, C(0xb98d58));
  out.blobs.push([lx, lz, 0.2, 0.55]);
  for (const [a, d, n] of [[150, 0.6, 5], [-138, 0.5, 3], [128, 0.48, 3], [-172, 0.72, 3], [-90, 0.45, 3]]) for (let i = 0; i < n; i++) {
    const [cx, cz] = P(a, d), x = cx + (r() - 0.5) * 0.15, z = cz + (r() - 0.5) * 0.1, s = 0.024 + r() * 0.024, hue = r();
    if (hypot(x, z) < 0.4) continue;
    blob(k, x, TILE_H + H(x, z) + s * 0.4, z, s * 1.2, s, s * 1.1, (t) => mixc(C(0x2a3d22), hue > 0.75 ? C(0x9a5a2c) : C(0x6a8442), t * t), { amp: 0.3, flat: true, seed: i * 3 + a, cut: -0.6 }); out.blobs.push([x, z, s * 2, 0.4]);
  }
}

// ---------------------------------------------------------------- clay banks
function buildBrick(k, r, P, out) {
  const mir = out.mir, strata = [0x7c4129, 0xa05a34, 0xc39868, 0x85452c, 0xad6b42, 0x5f3322];
  // Benches cut back into the bank; each wall is faceted where the spade took a bite.
  const bench = (a0, a1, ri, y1, s0, seg) => {
    const pts = []; let bite = 0; const y0 = y1 - 0.115;
    for (let i = 0; i <= seg; i++) {
      if (i % 2 === 0) bite = (r() - 0.5) * 0.028; const t = i / seg, a = lerp(a0, a1, t), end = min(t, 1 - t) * 2, open = (1 - step(0, 0.3, end)) * 0.09;
      const ro = 0.775 - open * 0.7; pts.push([ri + bite + open * 0.9, ro, a, 1 - (1 - step(0, 0.12, end)) * 0.25]);
    }
    const Q = (i, q, y) => { const [x, z] = P(pts[i][2], q); return [x, TILE_H + y, z]; }, rows = [0, 0.3, 0.44, 0.78, 1];
    const face = (a, b, c, d, ...cs) => (mir > 0 ? k.quad(a, b, c, d, ...cs) : k.quad(b, a, d, c, cs[1], cs[0], cs[3], cs[2]));
    for (let i = 0; i < seg; i++) {
      const A = pts[i], B = pts[i + 1], ha = A[3], hb = B[3], j = 0.9 + r() * 0.2;
      for (let m = 0; m < 4; m++) {
        const ya = lerp(y0, y1 * ha, rows[m]), yb = lerp(y0, y1 * hb, rows[m]), yc = lerp(y0, y1 * hb, rows[m + 1]), yd = lerp(y0, y1 * ha, rows[m + 1]), c = mul(C(strata[(m + s0) % 6]), j * (0.55 + 0.45 * rows[m + 1])), lo = mul(c, m ? 0.92 : 0.6);
        face(Q(i, A[0] + rows[m] * 0.014, ya), Q(i + 1, B[0] + rows[m] * 0.014, yb), Q(i + 1, B[0] + rows[m + 1] * 0.014, yc), Q(i, A[0] + rows[m + 1] * 0.014, yd), lo, lo, c, c);
      }
      const t1 = mul(C(0xb47a50), j), t2 = mul(C(0x8c5234), j), a1 = A[0] + 0.014, b1 = B[0] + 0.014, d1 = mul(C(0x5c3429), j);
      face(Q(i, a1, y1 * ha), Q(i + 1, b1, y1 * hb), Q(i + 1, B[1] - 0.05, y1 * hb), Q(i, A[1] - 0.05, y1 * ha), t1, t1, t2, t2);
      face(Q(i, A[1] - 0.05, y1 * ha), Q(i + 1, B[1] - 0.05, y1 * hb), Q(i + 1, B[1], -0.01), Q(i, A[1], -0.01), t2, t2, d1, d1);
    }
    for (const i of [0, seg]) { const A = pts[i], c = C(strata[s0 % 6]), lo = mul(c, 0.5), q = [Q(i, A[0], 0), Q(i, A[1], 0), Q(i, A[1] - 0.05, y1 * A[3]), Q(i, A[0] + 0.014, y1 * A[3])]; if ((i === 0) === (mir > 0)) k.quad(q[1], q[0], q[3], q[2], lo, lo, c, c); else k.quad(...q, lo, lo, c, c); }
  };
  const sh = (r() - 0.5) * 14;
  bench(-98 + sh, 42 + sh * 0.5, 0.425, 0.115, 0, 26); bench(-80 + sh, 26 + sh, 0.525, 0.23, 2, 20); bench(-58 + sh, 6 + sh, 0.625, 0.335, 4, 13);
  out.blobs.push([...P(-60, 0.44), 0.16, 0.5], [...P(-20, 0.42), 0.16, 0.5], [...P(20, 0.42), 0.14, 0.45]);

  // Beehive kiln laid in courses, with a fired mouth facing the player.
  const [kx, kz] = P(74, 0.6), R = 0.165, KH = 0.25, n = 18, courses = 9, ring = (i) => { const t = i / courses; return [R * (i < 2 ? 1 : sqrt(max(0, 1 - ((t - 0.15) / 0.9) ** 2))), TILE_H + KH * t]; };
  for (let i = 0; i < courses; i++) for (let j = 0; j < n; j++) {
    const [ra, ya] = ring(i), [rb, yb] = ring(i + 1), o = (i % 2) * 0.5, a = ((j + o) / n) * PI * 2, b = ((j + 1 + o) / n) * PI * 2, v = 0.82 + r() * 0.36, soot = i > 6 ? 0.55 : 1;
    const c = mul(mixc(C(0xa5532f), C(0xc98a5a), r() * 0.5), v * soot * (0.6 + 0.4 * i / courses)), q = (rr, aa, y) => [kx + cos(aa) * rr, y, kz + sin(aa) * rr];
    k.quad(q(ra, b, ya), q(ra, a, ya), q(rb + 0.004, a, yb - 0.004), q(rb + 0.004, b, yb - 0.004), mul(c, 0.8), mul(c, 0.8), c, c);
    k.quad(q(rb + 0.004, b, yb - 0.004), q(rb + 0.004, a, yb - 0.004), q(rb - 0.004, a, yb), q(rb - 0.004, b, yb), mul(c, 0.5));
  }
  const [cr, cy] = ring(courses); tube(k, [[kx, cy - 0.02, kz, cr + 0.008], [kx, cy + 0.055, kz, cr * 0.85], [kx, cy + 0.06, kz, cr * 1.05], [kx, cy + 0.08, kz, cr * 1.05]], 10, (t) => mul(C(0x8a4a30), 0.6 + t * 0.4), C(0x1a1210));
  { // mouth: an arch of voussoirs around a dark opening with embers
    const fz = kz + R - 0.012, N = 7, w = 0.052, yy = TILE_H + 0.045, arch = (q, z) => (t) => t <= 0 ? [kx - q, TILE_H, z] : t >= N + 1 ? [kx + q, TILE_H, z] : [kx - cos(((t - 1) / (N - 1)) * PI) * q, yy + sin(((t - 1) / (N - 1)) * PI) * q, z];
    const zi = fz + 0.035, I = arch(w, zi), O = arch(w + 0.024, zi), B = arch(w + 0.024, fz - 0.05);
    for (let t = 0; t <= N; t++) { const c = mul(C(0xd09a68), 0.78 + (t % 2) * 0.25); k.quad(O(t), I(t), I(t + 1), O(t + 1), c, c, c, c); k.quad(B(t), O(t), O(t + 1), B(t + 1), mul(c, 0.7), c, c, mul(c, 0.7)); k.tri(I(t + 1), I(t), [kx, TILE_H + 0.005, zi - 0.001], C(0x140b08), C(0x140b08), [1.1, 0.24, 0.03]); }
  }
  out.blobs.push([kx, kz, 0.27, 0.7]);

  // Brick stacks and a low drying rack at the front.
  const brick = (x, y, z, a, s = 1) => block(k, x, y, z, 0.062 * s, 0.024 * s, 0.03 * s, a, mul(mixc(C(0xb15c34), C(0xd08f5c), r() * 0.7), 0.85 + r() * 0.3), { dark: 0.7 });
  const stack = (cx, cz, a, nx, nz, ny) => { const ca = cos(a), sa = sin(a); for (let y = 0; y < ny; y++) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { if (y === ny - 1 && r() < 0.35) continue; const u = (i - (nx - 1) / 2) * 0.067, v = (j - (nz - 1) / 2) * 0.036; brick(cx + u * ca + v * sa, TILE_H + y * 0.026, cz - u * sa + v * ca, a + (r() - 0.5) * 0.12); } out.blobs.push([cx, cz, 0.13, 0.6]); };
  stack(...P(128, 0.6), 0.5 * mir + (r() - 0.5) * 0.3, 2, 3, 4); stack(...P(150, 0.66), -0.2 * mir, 2, 2, 2);
  const [rx, rz] = P(-146, 0.6), ra = -0.5 * mir + (r() - 0.5) * 0.2, ca = cos(ra), sa = sin(ra), W = (u, v) => [rx + u * ca + v * sa, rz - u * sa + v * ca], wood = C(0x7a5234);
  for (const u of [-0.16, 0, 0.16]) for (const v of [-0.045, 0.045]) { const [x, z] = W(u, v); block(k, x, TILE_H, z, 0.014, 0.1, 0.014, ra, wood, { dark: 0.5 }); }
  for (const y of [0.028, 0.072]) { const [x, z] = W(0, 0); block(k, x, TILE_H + y, z, 0.37, 0.009, 0.115, ra, mul(wood, 1.2)); for (let i = 0; i < 7; i++) { if (r() < 0.12) continue; const [bx, bz] = W(-0.145 + i * 0.048, 0); brick(bx, TILE_H + y + 0.009, bz, ra + PI / 2 + (r() - 0.5) * 0.1, 1.05); } }
  out.blobs.push([rx - ca * 0.09, rz + sa * 0.09, 0.15, 0.6], [rx + ca * 0.09, rz - sa * 0.09, 0.15, 0.6]);
}

// ---------------------------------------------------------------- heath
function sheep(k, r, x, y, z, a, s, graze) {
  const ca = cos(a), sa = sin(a), L = (f, u, sd) => [x + (f * ca + sd * sa) * s, y + u * s, z + (-f * sa + sd * ca) * s];
  const wool = mixc(C(0xb5a68a), C(0xcabb9f), r()), dark = C(0x2b2320), sd = r() * 50;
  for (const f of [-0.25, 0.25]) for (const d of [-0.15, 0.15]) tube(k, [[...L(f, 0, d), 0.045 * s], [...L(f, 0.34, d), 0.055 * s]], 5, () => dark);
  blob(k, ...L(0, 0.52, 0), 0.5 * s, 0.35 * s, 0.35 * s, (t, q) => mul(wool, (0.42 + 0.6 * step(0.05, 0.8, t)) * (1 + 0.28 * n3(q[0] * 4.2 + sd, q[1] * 4.2 + sd * 1.7, q[2] * 4.2))), { d: 2, amp: 0.13, freq: 4.2, ry: a, seed: sd });
  const hx = 0.58, hy = graze ? 0.3 : 0.72;
  blob(k, ...L(0.42, graze ? 0.5 : 0.66, 0), 0.19 * s, 0.2 * s, 0.19 * s, (t) => mul(wool, 0.6 + 0.4 * t), { d: 1, amp: 0.15, freq: 3, ry: a });
  blob(k, ...L(hx, hy, 0), 0.19 * s, 0.12 * s, 0.115 * s, (t) => mixc(dark, C(0x4d4038), t), { d: 1, amp: 0, ry: a, rz: graze ? -1.0 : -0.45 });
  for (const d of [-1, 1]) blob(k, ...L(hx - 0.1, hy + 0.08, d * 0.15), 0.035 * s, 0.03 * s, 0.085 * s, () => C(0x3d312b), { d: 0, amp: 0, ry: a + d * 0.3 });
  blob(k, ...L(-0.5, 0.5, 0), 0.08 * s, 0.13 * s, 0.08 * s, () => mul(wool, 0.85), { d: 0, amp: 0, ry: a });
}
function buildSheep(k, r, P, out) {
  const j = () => (r() - 0.5) * 12;
  const ms = [[...P(-36 + j(), 0.6), 0.36, 0.17], [...P(30 + j(), 0.63), 0.32, 0.12], [...P(88, 0.6), 0.26, 0.075], [...P(-96, 0.62), 0.24, 0.07]], H = mounds(ms);
  const pale = C(0x8c9150), mid = C(0x62703a), deep = C(0x414f2c), gr = groundAt('sheep', out.s);
  relief(k, H, (x, z, h, ny) => { const n = n3(x * 6, z * 6, 2); const c = mixc(mixc(mixc(deep, mid, 0.5), mid, step(0, 0.05, h + n * 0.012)), pale, step(0.04, 0.16, h + n * 0.03)); return mixc(gr(x, z), mul(c, lerp(0.7, 1.04, step(0.75, 0.99, ny))), step(0.004, 0.04, h)); }, { nt: 84, nr: 14 });
  // Drystone wall riding over the hills.
  const N = 30, stone = [0x77746b, 0x8d897c, 0x66655f, 0x9a9384];
  const wall = (t) => P(lerp(-88, 62, t), 0.66 + sin(t * 7 + ms[0][0] * 9) * 0.045 - 0.02);
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1); if (i === 21) continue; const [x, z] = wall(t), [x2, z2] = wall(t + 0.01), a = -atan2(z2 - z, x2 - x), y = TILE_H + H(x, z) - 0.012;
    for (let c = 0; c < 3; c++) { const o = (c % 2) * 0.5 - 0.25, [sx, sz] = wall(t + o / N), cc = mul(C(stone[floor(r() * 4)]), 0.62 + c * 0.17); block(k, sx, y + c * 0.025, sz, c === 2 ? 0.046 : 0.058, c === 2 ? 0.036 : 0.028, 0.046 - c * 0.005, a + (r() - 0.5) * 0.25, mixc(cc, C(0x7b8442), c === 2 && r() < 0.3 ? 0.45 : 0), { jit: 0.13, r }); }
    if (i % 2) out.blobs.push([x, z, 0.07, 0.4]);
  }
  // Heather in a few drifts.
  for (const [a, d, n, sp] of [[-60, 0.5, 9, 0.1], [14, 0.5, 7, 0.08], [70, 0.7, 6, 0.07], [112, 0.66, 8, 0.1], [-112, 0.7, 7, 0.08], [-142, 0.69, 6, 0.08], [160, 0.47, 5, 0.06]]) {
    const [cx, cz] = P(a + j() * 0.6, d);
    for (let i = 0; i < n; i++) {
      const q = r() * 6.28, w = sqrt(r()) * sp, x = cx + cos(q) * w * 1.3, z = cz + sin(q) * w, rr = hypot(x, z); if (rr < 0.41 || rr > 0.76) continue;
      const s = 0.032 * (1.15 - w / sp * 0.5), hue = r(), top = mixc(C(0x7d4c7c), C(0x9c6486), hue);
const y = TILE_H + H(x, z) - 0.004, root = C(0x2f3a22), stem = C(0x54603a); // a tuft: flowering sprigs fanned out from one root
      for (let e = 0; e < 9; e++) {
        const g = e * 2.4, f = sqrt((e + 0.4) / 9), ux = cos(g), uz = sin(g), q = 0.0155, bx = x + ux * f * s * 0.75, bz = z + uz * f * s * 0.75, hh = s * (1.75 - f * 0.85) * (0.85 + r() * 0.3), mx = bx + ux * f * s * 0.35, mz = bz + uz * f * s * 0.35, tp = [mx + ux * f * s * 0.3 + 0.004, y + hh, mz + uz * f * s * 0.3], c1 = mul(top, 0.8 + r() * 0.35), c0 = mul(mixc(stem, top, 0.45), 0.7);
        for (let w3 = 0; w3 < 3; w3++) { const A = g + w3 * 2.094, B = A + 2.094, a0 = [bx + cos(A) * q * 0.7, y, bz + sin(A) * q * 0.7], b0 = [bx + cos(B) * q * 0.7, y, bz + sin(B) * q * 0.7], a1 = [mx + cos(A) * q, y + hh * 0.5, mz + sin(A) * q], b1 = [mx + cos(B) * q, y + hh * 0.5, mz + sin(B) * q]; k.quad(b0, a0, a1, b1, root, root, c0, c0); k.tri(b1, a1, tp, c0, c0, c1); }
      }
    }
    out.blobs.push([cx, cz, sp * 1.7, 0.35]);
  }
  const flock = [[90, 0.57, 0.17, 0], [-86, 0.56, 0.165, 1], [172, 0.6, 0.15, 1], [-162, 0.55, 0.125, 0], [34, 0.5, 0.16, 1]];
  for (const [a, d, s, g] of flock) { const [x, z] = P(a + j(), d), dir = (r() < 0.5 ? 0 : PI) + (r() - 0.5) * 1.2; sheep(k, r, x, TILE_H + H(x, z) - 0.005, z, dir, s, g); out.blobs.push([x, z, s * 0.75, 0.6]); }
}

// ---------------------------------------------------------------- barley terraces
function buildWheat(k, r, P, out) {
  const mir = out.mir, cx = (0.75 + r() * 0.35) * mir, cz = 1.35 + r() * 0.2, w = 0.063, sheaves = [P(-150, 0.62), P(-128, 0.64), P(-171, 0.53)];
  const mown = (x, z) => sheaves.some(([a, b]) => hypot(x - a, z - b) < 0.17);
  const ok = (x, z) => { const q = hypot(x, z); return q > 0.405 && q < 0.765 && !mown(x, z); };
  const R0 = 0.55, lvl = (R) => clamp(floor((R - 1.52) / (w * 5)) + 1, 0, 3), gold = C(0xb8862f), pale = C(0xd8b45c), straw = C(0x8a6527), root = C(0x4a3518), wallc = [0x7c6a54, 0x94806a, 0x67584a];
  const ph = r() * 6, arcs = [];
  for (let i = 0; i < 37; i++) {
    const R = R0 + i * w, L = lvl(R), bank = i > 0 && lvl(R - w) !== L, base = L * 0.034, da = 0.033 / R; let run = [];
    const flush = () => { if (run.length > 6) arcs.push([run, L, base, bank]); run = []; };
    for (let a = -PI; a < 0; a += da) { const x = cx + cos(a) * R, z = cz + sin(a) * R; if (ok(x, z)) run.push([x, z, a]); else flush(); } flush();
  }
  for (const [run, L, base, bank] of arcs) {
    if (bank) { // retaining wall of fieldstones holding up the next terrace
      for (let i = 0; i < run.length; i += 1.5) { const [x, z, a] = run[floor(i)]; const hh = base + 0.008 + r() * 0.01, cs = L + 1; for (let c = 0; c < cs; c++) block(k, x + (r() - 0.5) * 0.012, TILE_H + hh * c / cs, z + (r() - 0.5) * 0.012, 0.05, hh / cs, 0.05 - c * 0.004, -a + PI / 2 + (r() - 0.5) * 0.2, mul(C(wallc[floor(r() * 3)]), 0.7 + 0.3 * (c + 1) / cs), { jit: 0.1, r, dark: 0.6 }); }
      continue;
    }
    const H = 0.085 + L * 0.008, prof = [[-0.5, 0.42], [-0.3, 0.9], [0.26, 1], [0.5, 0.42]];
    const ring = run.map(([x, z, a], i) => {
      const gust = n3(x * 4 + ph, z * 4, 3), e = min(i, run.length - 1 - i) === 0 ? 0.82 : 1, h = H * (1 + gust * 0.22) * e;
      return prof.map(([o, t], m) => { const s = o * w + (t > 0.5 ? 0.012 * gust : 0); return { p: [x + cos(a) * s, TILE_H + base + h * t + (r() - 0.5) * 0.006 * (t > 0.5), z + sin(a) * s], c: t < 0.5 ? root : mul(mixc(gold, pale, clamp(0.3 + gust * 0.9)), m === 1 ? 0.86 : 1.0) }; });
    });
    const foot = (p) => [p[0], TILE_H - 0.002, p[2]], soil = mul(root, 0.7); // raised rows stand on solid earth
    if (base > 0) for (let i = 0; i < ring.length - 1; i++) { const a = ring[i], b = ring[i + 1]; k.quad(foot(a[0].p), foot(b[0].p), b[0].p, a[0].p, soil, soil, root, root); k.quad(a[3].p, b[3].p, foot(b[3].p), foot(a[3].p), root, root, soil, soil); }
    for (let i = 0; i < ring.length - 1; i++) for (let m = 0; m < 3; m++) { const a = ring[i][m], b = ring[i + 1][m], c = ring[i + 1][m + 1], d = ring[i][m + 1]; k.quad(a.p, b.p, c.p, d.p, a.c, b.c, c.c, d.c); }
    for (const [i, s] of [[0, 1], [ring.length - 1, 0]]) { const q = ring[i].map((v) => v.p), lo = [[...q[0]], [...q[3]]]; lo[0][1] = lo[1][1] = TILE_H; const pts = [lo[0], q[0], q[1], q[2], q[3], lo[1]], cs = [mul(root, 0.7), root, straw, straw, root, mul(root, 0.7)]; for (let t = 1; t < 5; t++) if (!s) k.tri(pts[0], pts[t], pts[t + 1], cs[0], cs[t], cs[t + 1]); else k.tri(pts[0], pts[t + 1], pts[t], cs[0], cs[t + 1], cs[t]); }
    // Ears, staggered either side of the row and bowed by the same wind as the pines.
    for (let i = 0; i < ring.length; i++) for (const m of [1, 2]) {
      const v = ring[i][m].p, h = 0.03 + r() * 0.014, x = v[0] + (r() - 0.5) * 0.02, z = v[2] + (r() - 0.5) * 0.02, y = v[1] - 0.006, q = 0.009, b = [[x - q, y, z + q], [x + q, y, z + q * 0.6], [x, y, z - q]], tp = [x + 0.016 + r() * 0.008, y + h, z + 0.006], c = mul(mixc(gold, pale, 0.35 + r() * 0.6), 1.05), d = mul(straw, 0.9);
      for (let e = 0; e < 3; e++) k.tri(b[e], b[(e + 1) % 3], tp, d, d, c);
    }
  }
  for (const [x, z] of sheaves) { // tied sheaf: flared foot, cinched waist, spread ears
    const h = 0.15 + r() * 0.02, lean = (r() - 0.5) * 0.03, pr = [[0, 0.056], [0.42, 0.034], [0.54, 0.034], [0.78, 0.045], [1, 0.054]], n = 11;
    tube(k, pr.map(([t, q]) => [x + lean * t, TILE_H + h * t * 0.8, z, q]), n, (t, _, s) => mul(t > 0.3 && t < 0.6 ? C(0x7d5a2c) : mixc(gold, pale, t), (s % 2 ? 0.8 : 1.05) * (0.6 + t * 0.45)), null);
    for (let i = 0; i < 22; i++) { const a = i * 2.4, q = 0.056 * sqrt(i / 22), px = x + lean + cos(a) * q, pz = z + sin(a) * q, y = TILE_H + h * 0.78, tp = [x + lean + cos(a) * q * 1.5, y + 0.05 - q * 0.35, z + sin(a) * q * 1.5]; for (let e = 0; e < 3; e++) { const u = a + e * 2.09, v = a + (e + 1) * 2.09; k.tri([px + cos(v) * 0.014, y, pz + sin(v) * 0.014], [px + cos(u) * 0.014, y, pz + sin(u) * 0.014], tp, straw, straw, pale); } }
    out.blobs.push([x, z, 0.12, 0.65]);
  }
  out.rows = { cx, cz, w, R0, sheaves };
}

// ---------------------------------------------------------------- iron crags
// Plane-cut rock built from ledges whose bedding tilts along `dip`, so silhouettes are sawtoothed, not conical.
function crag(k, r, x, z, rad, h, { dip = 0.4, dir = 0, ledges = 3, n = 16, stretch = 1, ry = 0, top = 0.34, col, y0 = TILE_H, flare = 1.12 }) {
  const planes = Array.from({ length: 7 }, (_, i) => [(i / 7) * PI * 2 + (r() - 0.5) * 0.6, 0.78 + r() * 0.24]), dx = cos(dir), dz = sin(dir), cr = cos(ry), sr = sin(ry), rings = [];
  const ringAt = (t, s, j) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * PI * 2; let q = 1.3; for (const p of planes) { const c = cos(a - p[0]); if (c > 0.2) q = min(q, (p[1] + sin(p[0] * 5 + j * 2.1) * 0.07) / c); }
    const u = cos(a) * q * rad * s * stretch, v = sin(a) * q * rad * s, lx = u * cr + v * sr, lz = -u * sr + v * cr, sh = t * h * dip * 0.5;
    const px = lx - dx * sh, pz = lz - dz * sh;
    return [x + px, y0 + max(t > 0 ? 0.004 : 0, t * h - (lx * dx + lz * dz) * dip * min(1, t * 2.2) + n3(px * 22, pz * 22, t * 5) * h * 0.022 * (t > 0)), z + pz];
  });
  let s = flare; rings.push(ringAt(0, s, 0));
  for (let j = 0; j < ledges; j++) { const t = (j + 0.75 + r() * 0.3) / ledges * 0.94, s2 = s * (0.93 - r() * 0.04); rings.push(ringAt(t * (j ? 1 : 0.5), (s + s2) / 2, j)); rings.push(ringAt(t, s2, j)); s = lerp(s2, top, j === ledges - 1 ? 0.3 : 0.26 + r() * 0.2); rings.push(ringAt(t + 0.03, s, j + 1)); }
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) { const a = rings[j][i], b = rings[j][(i + 1) % n], c = rings[j + 1][(i + 1) % n], d = rings[j + 1][i]; if ((i + j) % 2) { k.tri(b, a, d, col); k.tri(b, d, c, col); } else { k.tri(b, a, c, col); k.tri(a, d, c, col); } }
  const L = rings[rings.length - 1], o = [0, 0, 0]; L.forEach((p) => { o[0] += p[0] / n; o[1] += p[1] / n; o[2] += p[2] / n; }); o[1] += h * 0.05; o[0] -= dx * rad * top * 0.3;
  for (let i = 0; i < n; i++) k.tri(L[(i + 1) % n], L[i], o, col);
}
function buildOre(k, r, P, out) {
  const mir = out.mir, dir = mir > 0 ? 0.35 : PI - 0.35, dx = cos(dir), dz = sin(dir), bands = [0x565a63, 0x474b55, 0x6b6d72, 0x4f5159, 0x5d5a5b], off = r() * 3;
  const rock = (c, n) => {
    const y = c[1] - TILE_H, b = (y + (c[0] * dx + c[2] * dz) * 0.42) * 13 + off, i = floor(b), snow = y > 0.13 && n[1] > 0.1 && y + n[1] * 0.32 + n3(c[0] * 7, c[2] * 7, 4) * 0.07 > 0.415;
    if (snow) return mixc(C(0xa9b4c0), C(0xd5dadb), step(0.1, 0.45, y));
    const seam = ((i % 5) + 5) % 5 === 2, base = seam ? mixc(C(0x643826), C(0x85502f), clamp(0.5 + n3(c[0] * 20, c[2] * 20, 1))) : C(bands[((i % 5) + 5) % 5]);
    return mul(base, (0.5 + 0.5 * step(0, 0.16, y)) * (0.93 + 0.12 * n[1]) * (0.94 + r() * 0.12));
  };
  // One connected massif: each summit is the overlap of a few sloping planes, leaning with the dip, and the
  // whole is notched into ledges along the tilted bedding before being faceted.
  const peaks = [[-26, 0.6, 0.56], [-58, 0.6, 0.42], [7, 0.63, 0.41], [37, 0.61, 0.3], [-40, 0.49, 0.25], [64, 0.62, 0.19], [-90, 0.6, 0.24], [20, 0.5, 0.17]].map(([a, d, h]) => {
    const [x, z] = P(a + (r() - 0.5) * 10, d + (r() - 0.5) * 0.03), q = r() * 6.28; out.blobs.push([x, z, 0.12 + h * 0.32, 0.6]);
    return { x, z, h: h * (0.92 + r() * 0.12), pl: Array.from({ length: 6 }, (_, i) => { const t = q + (i / 6) * PI * 2 + (r() - 0.5) * 0.7, c = cos(t), e = sin(t); return [c, e, (1.75 + r() * 0.9 + (c * dx + e * dz) * 0.8) * (0.72 + h * 0.75)]; }) };
  });
  const mh = (x, z) => {
    const q = hypot(x, z); let h = 0;
    for (const p of peaks) { let f = -9; for (const g of p.pl) f = max(f, ((x - p.x) * g[0] + (z - p.z) * g[1]) * g[2]); h = max(h, p.h - f); }
    h = min(h, (q - 0.405) * 5.5, (0.79 - q) * 5); if (h <= 0) return 0;
    const bed = (x * dx + z * dz) * 0.42, u = (h + bed) * 8 + off, e = u - floor(u); return max(0, lerp(h, (floor(u) + step(0.3, 0.8, e) - off) / 8 - bed, 0.42 * step(0.02, 0.08, h)) + n3(x * 9, z * 9, 2) * 0.014);
  };
  const gs = 0.029, M = 29, grid = []; // jittered triangular lattice
  for (let i = -M; i <= M; i++) { const row = []; for (let q = -M; q <= M; q++) { const x = (q + (i & 1) * 0.5) * gs + (r() - 0.5) * gs * 0.4, z = i * gs * 0.866 + (r() - 0.5) * gs * 0.4, h = mh(x, z); row.push({ h, p: [x, TILE_H + (h > 0 ? h : -0.004), z] }); } grid.push(row); }
  const face = (a, b, c) => { if (a.h + b.h + c.h > 0.004) k.tri(a.p, b.p, c.p, rock); };
  for (let i = 0; i < M * 2; i++) for (let q = 0; q < M * 2; q++) { const a = grid[i][q], b = grid[i][q + 1], c = grid[i + 1][q], d = grid[i + 1][q + 1]; if ((i - M) & 1) { face(a, c, d); face(a, d, b); } else { face(a, c, b); face(b, c, d); } }
  // Scree, and boulders split open on the ore.
  for (const [a, d, q] of [[88, 0.66, 0.06], [-112, 0.68, 0.05], [128, 0.6, 0.075], [-140, 0.62, 0.08], [150, 0.7, 0.04], [-122, 0.5, 0.035], [108, 0.52, 0.035], [-160, 0.69, 0.045], [176, 0.6, 0.032]]) {
    const [x, z] = P(a + (r() - 0.5) * 10, d), rich = q > 0.07;
    crag(k, r, x, z, q, q * 1.35, { dip: 0.35, dir, ledges: 2, n: 9, ry: r() * 3, top: 0.5, flare: 1.02, col: (c, n) => { const y = c[1] - TILE_H, v = (0.5 + 0.5 * step(0, 0.07, y)) * (0.9 + r() * 0.2); return mul(rich && (n[1] > 0.5 || r() < 0.25) ? mixc(C(0x74402b), C(0x96602f), r()) : n[1] > 0.6 && !rich ? C(0x83858a) : C(bands[floor(r() * 5)]), v); } });
    out.blobs.push([x, z, q * 2, 0.6]);
  }
}

// ---------------------------------------------------------------- tidal flat
function buildDesert(k, r, P, out) {
  const mir = out.mir;
  // A crescent of old standing stones, wet and weeded at the foot, lichen on the shoulders.
  const rockc = (c, n) => { const y = c[1] - TILE_H, li = n3(c[0] * 14, c[2] * 14 + c[1] * 9, 6); let q = mixc(C(0x5b5d60), C(0x85837d), step(0.05, 0.4, y) * 0.8 + n[1] * 0.2); if (li > 0.1 && n[1] > 0.3) q = mixc(q, C(0x9a8a48), 0.45); if (y < 0.055) q = mixc(C(0x2f3a2a), q, step(0.015, 0.06, y)); return mul(q, 0.92 + r() * 0.16); };
  for (const [a, d, q, h, t] of [[-48, 0.58, 0.075, 0.4, 0.12], [-18, 0.62, 0.095, 0.5, 0.06], [14, 0.61, 0.075, 0.46, 0.2], [44, 0.6, 0.07, 0.32, 0.3], [-78, 0.61, 0.06, 0.24, 0.25]]) {
    const [x, z] = P(a + (r() - 0.5) * 9, d), hh = h * (0.9 + r() * 0.14), ya = -(a * mir * PI) / 180 + (r() - 0.5) * 0.6, lean = t * (r() - 0.5) * 1.3, slant = (r() < 0.5 ? -1 : 1) * (0.25 + r() * 0.35), sd = r() * 30, n = 14, lv = 8, rings = [];
    for (let l = 0; l <= lv; l++) { // weathered slab: squarish section, waist and shoulder, top broken on a slant
      const v = l / lv, wd = l === lv ? 0.62 : 1.06 - 0.3 * v + 0.07 * sin(v * 5 + sd);
      rings.push(Array.from({ length: n }, (_, i) => { const g = (i / n) * PI * 2, cu = cos(g), sv = sin(g), sq = 1 / (abs(cu) ** 4 + abs(sv) ** 4) ** 0.25, w = wd * (1 + 0.1 * n3(cu * 1.6 + sd, sv * 1.6, v * 4)), u = cu * sq * q * w + lean * v * hh, f = sv * sq * q * 0.52 * w; return [x + u * cos(ya) + f * sin(ya), TILE_H - 0.004 + v * hh + (l === lv ? 0.012 : 0) + cu * slant * q * v * v, z - u * sin(ya) + f * cos(ya)]; }));
    }
    for (let l = 0; l < lv; l++) for (let i = 0; i < n; i++) { const e = (i + 1) % n, A = rings[l][i], B = rings[l][e], D = rings[l + 1][e], E = rings[l + 1][i]; if ((i + l) % 2) { k.tri(B, A, E, rockc); k.tri(B, E, D, rockc); } else { k.tri(B, A, D, rockc); k.tri(A, E, D, rockc); } }
    const T = rings[lv], o = [0, 1, 2].map((e) => T.reduce((v, p) => v + p[e], 0) / n); for (let i = 0; i < n; i++) k.tri(T[(i + 1) % n], T[i], o, rockc);
    out.blobs.push([x, z, q * 2, 0.7]);
  }
  // Tide pool.
  const w = new Kit(), [px, pz] = P(-140, 0.585), n = 30, pa = 0.35 * mir, edge = (i, s) => { const a = (i / n) * PI * 2, q = (1 + 0.2 * sin(a * 2 + off) + 0.1 * sin(a * 3 + off * 2)) * s, u = cos(a) * 0.185 * q, v = sin(a) * 0.1 * q; return [px + u * cos(pa) + v * sin(pa), 0, pz - u * sin(pa) + v * cos(pa)]; }, off = r() * 6;
  const Y = (p, y) => [p[0], TILE_H + y, p[2]];
  for (let i = 0; i < n; i++) {
    w.quad(Y(edge(i + 1, 0.92), 0.004), Y(edge(i, 0.92), 0.004), Y(edge(i, 0.6), 0.004), Y(edge(i + 1, 0.6), 0.004), C(0x4f7d78), C(0x4f7d78), C(0x1f5459), C(0x1f5459)); w.tri(Y(edge(i + 1, 0.6), 0.004), Y(edge(i, 0.6), 0.004), Y(edge(0, 0), 0.004), C(0x1f5459), C(0x1f5459), C(0x123d47));
    const c1 = C(0x6f5a40), c2 = C(0xa0855f); k.quad(Y(edge(i + 1, 1.02), 0.014), Y(edge(i, 1.02), 0.014), Y(edge(i, 0.9), 0), Y(edge(i + 1, 0.9), 0), c2, c2, c1, c1); k.quad(Y(edge(i + 1, 1.16), -0.002), Y(edge(i, 1.16), -0.002), Y(edge(i, 1.02), 0.014), Y(edge(i + 1, 1.02), 0.014), c2, c2, c2, c2);
  }
  out.pool = Array.from({ length: n }, (_, i) => edge(i, 1.3));
  out.water = w;
  for (const [i, s] of [[2, 0.03], [3.6, 0.02], [16, 0.026], [18, 0.016], [24, 0.018]]) { const p = edge(i, 1.0); blob(k, p[0], TILE_H + s * 0.3, p[2], s * 1.25, s * 0.85, s, (t) => mixc(C(0x34382f), C(0x7b7a74), t), { amp: 0.25, flat: true, seed: i }); }
  // Driftwood and shells.
  const [dx, dz] = P(138, 0.6), da = 0.5 * mir + (r() - 0.5) * 0.4, c = cos(da), s = sin(da), grey = C(0xa79a86), D = (u, y, v, q) => [dx + u * c + v * s, TILE_H + y, dz - u * s + v * c, q], dw = (t, nn, i) => mul(grey, (0.5 + 0.5 * (nn[1] * 0.5 + 0.5)) * (i % 2 ? 0.85 : 1.05));
  tube(k, [D(-0.17, 0.018, 0, 0.022), D(-0.07, 0.024, 0.015, 0.024), D(0.04, 0.03, 0, 0.019), D(0.15, 0.055, -0.02, 0.008)], 7, dw, C(0xc2ae8c)); tube(k, [D(-0.02, 0.03, 0.01, 0.013), D(0.03, 0.06, 0.05, 0.009), D(0.06, 0.1, 0.06, 0.004)], 5, dw, grey);
  out.blobs.push([dx, dz, 0.16, 0.45]);
  for (const [a, d] of [[100, 0.64], [112, 0.5], [168, 0.63], [-104, 0.5], [178, 0.5]]) { const [x, z] = P(a + (r() - 0.5) * 12, d), q = 0.017 + r() * 0.008; blob(k, x, TILE_H + 0.004, z, q, q * 0.6, q * 0.85, (t) => mixc(C(0x9a6a55), C(0xe2cfb2), t), { amp: 0, flat: true, cut: -0.2, d: 1, ry: r() * 6 }); out.blobs.push([x, z, q * 2, 0.4]); }
}

const builders = { wood: buildWood, brick: buildBrick, sheep: buildSheep, wheat: buildWheat, ore: buildOre, desert: buildDesert };
const kindSalt = { wood: 11, brick: 23, sheep: 37, wheat: 41, ore: 59, desert: 67 };
const plans = new Map(); // what the texture needs to know about the scenery, by kind and seed
function build(kind, seed) {
  const s = (Math.imul((seed | 0) + 1, 2654435761) ^ Math.imul(kindSalt[kind], 40503)) >>> 0, r = rng(s), mir = r() < 0.5 ? -1 : 1, k = new Kit(), out = { mir, blobs: [], s };
  builders[kind](k, r, placer(mir), out);
  plans.set(`${kind}:${seed}`, { mir, blobs: out.blobs, rows: out.rows, pool: out.pool, s });
  return { k, water: out.water };
}
export function terrainDeco(kind, seed = 0) {
  const { k, water } = build(kind, seed), g = new THREE.Group();
  g.add(k.mesh(decoMaterial)); if (water) g.add(water.mesh(waterMaterial, false));
  return g;
}

// ---------------------------------------------------------------- ground paint
const SIZE = 512, MASK = SIZE - 1; let fields = null;
// Two tiling noise fields, made once and re-read at seeded offsets so each texture is cheap.
function getFields() {
  if (fields) return fields;
  const mk = (seed, f0, oct) => { const ns = Array.from({ length: oct }, (_, i) => makeNoise(seed + i, f0 << i)), a = new Float32Array(SIZE * SIZE); let lo = 9, hi = -9;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) { let v = 0, am = 0.5; for (let i = 0; i < oct; i++) { const q = (f0 << i) / SIZE; v += ns[i](x * q, y * q) * am; am *= 0.5; } a[y * SIZE + x] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) / (hi - lo); return a; };
  return (fields = { broad: mk(101, 4, 4), fine: mk(301, 32, 3) });
}
const S = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const ground = {
  wood: { ha: 0x2f3a22, hb: 0x55613a, hc: 0x6b4b2c, u: 1 },
  brick: { ha: 0x80472f, hb: 0xa46a48, hc: 0x66341f, u: 0.7 },
  sheep: { ha: 0x55652f, hb: 0x7c8746, hc: 0x414f2a, u: 1 },
  wheat: { ha: 0x8a6532, hb: 0xaf8a48, hc: 0x5f4522, u: 0.6 },
  ore: { ha: 0x4c4e54, hb: 0x6f6f70, hc: 0x7a4a30, u: 1 },
  desert: { ha: 0x94795a, hb: 0xb59a73, hc: 0x77604a, u: 0.55 },
};
for (const g of Object.values(ground)) { g.a = S(g.ha); g.b = S(g.hb); g.c = S(g.hc); }
export function terrainTexture(kind, seed = 0) {
  const key = `${kind}:${seed}`; if (!plans.has(key)) build(kind, seed);
  const pl = plans.get(key), { broad, fine } = getFields(), r = rng(pl.s ^ 0x5bd1), ox = floor(r() * SIZE), oy = floor(r() * SIZE), ph = r() * 6, { a, b, c } = ground[kind];
  const cv = document.createElement('canvas'); cv.width = cv.height = SIZE; const ctx = cv.getContext('2d'), img = ctx.createImageData(SIZE, SIZE), d = img.data, rows = pl.rows;
  for (let y = 0; y < SIZE; y++) {
    const z = 1 - (2 * y) / SIZE;
    for (let x = 0; x < SIZE; x++) {
      const wx = (2 * x) / SIZE - 1, i = (((y + oy) & MASK) * SIZE) + ((x + ox) & MASK), n = broad[i], m = broad[(((y + 200) & MASK) * SIZE) + ((x + oy) & MASK)], f = fine[i];
      let t = clamp((n - 0.5) * 1.7 + 0.5), u = clamp((m - 0.58) * 4), v = 0.9 + f * 0.2;
      if (kind === 'desert') { const w = sin((z + wx * 0.4 * pl.mir + n * 0.34) * 52 + ph), s = w * (0.5 + m); v = 0.95 + s * 0.085 + f * 0.06; u *= 0.55; } // wave ripples
      else if (kind === 'wheat') { const q = hypot(wx - rows.cx, z - rows.cz); v *= 0.9 + 0.13 * sin(((q - rows.R0) / rows.w) * PI * 4); u *= 0.6; }
      else if (kind === 'brick') { const q = sin((wx * pl.mir * 0.8 + z + n * 0.25) * 26); v *= 0.97 + 0.06 * (q > 0.2 ? 1 : q < -0.6 ? -1.3 : 0); u *= 0.7; } // spade lifts
      else if (kind === 'ore') { const q = (wx * pl.mir * 0.9 + z * 0.35 + n * 0.3) * 9, e = q - floor(q); v *= 0.9 + 0.16 * e; u = clamp((m - 0.66) * 5) * 0.7; }
      else v *= 0.94 + 0.12 * f;
      const ax = abs(wx), rim = max(ax, ax * 0.5 + abs(z) * 0.866) / 0.866; v *= 1 - 0.3 * step(0.86, 1, rim); // edge of the card, rubbed darker
      const j = (y * SIZE + x) * 4; for (let e = 0; e < 3; e++) { const g = a[e] + (b[e] - a[e]) * t; d[j + e] = (g + (c[e] - g) * u) * v; } d[j + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.setTransform(SIZE / 2, 0, 0, -SIZE / 2, SIZE / 2, SIZE / 2); // draw in tile units from here, z down the canvas inverted
  const shade = { wood: '14,18,8', brick: '48,16,6', sheep: '22,34,12', wheat: '46,28,8', ore: '18,20,28', desert: '62,42,24' }[kind];
  if (kind === 'wood') for (let i = 0; i < 420; i++) { const x = r() * 2 - 1, z = r() * 2 - 1, q = r() * PI, l = 0.012 + r() * 0.016; ctx.strokeStyle = r() < 0.5 ? 'rgba(150,104,58,.4)' : 'rgba(126,142,78,.35)'; ctx.lineWidth = 0.004; ctx.beginPath(); ctx.moveTo(x, z); ctx.lineTo(x + cos(q) * l, z + sin(q) * l); ctx.stroke(); }
  if (kind === 'sheep' || kind === 'wheat') for (let i = 0; i < 520; i++) { const x = r() * 2 - 1, z = r() * 2 - 1, l = 0.012 + r() * 0.02; if (kind === 'wheat' && !rows.sheaves.some((s) => hypot(s[0] - x, s[1] - z) < 0.2)) continue; ctx.strokeStyle = kind === 'wheat' ? 'rgba(226,192,112,.7)' : r() < 0.5 ? 'rgba(170,184,98,.42)' : 'rgba(44,66,28,.36)'; ctx.lineWidth = 0.005; ctx.beginPath(); ctx.moveTo(x, z); ctx.lineTo(x + 0.008, z - l); ctx.stroke(); }
  if (kind === 'ore' || kind === 'brick') for (let i = 0; i < 130; i++) { const x = r() * 2 - 1, z = r() * 2 - 1, q = 0.004 + r() * r() * 0.013; ctx.fillStyle = `rgba(${shade},.45)`; ctx.beginPath(); ctx.ellipse(x + 0.003, z + 0.004, q * 1.2, q, 0, 0, 7); ctx.fill(); ctx.fillStyle = kind === 'ore' ? (r() < 0.25 ? '#9a5a34' : '#85868a') : '#c98a5e'; ctx.beginPath(); ctx.ellipse(x, z, q, q * 0.75, r(), 0, 7); ctx.fill(); }
  if (pl.pool) { ctx.fillStyle = 'rgba(92,70,44,.55)'; ctx.filter = 'blur(7px)'; ctx.beginPath(); pl.pool.forEach((p, i) => (i ? ctx.lineTo(p[0], p[2]) : ctx.moveTo(p[0], p[2]))); ctx.fill(); ctx.filter = 'none'; }
  for (const [x, z, q, s] of pl.blobs) { const g = ctx.createRadialGradient(x, z, 0, x, z, q); g.addColorStop(0, `rgba(${shade},${s})`); g.addColorStop(0.5, `rgba(${shade},${s * 0.62})`); g.addColorStop(1, `rgba(${shade},0)`); ctx.fillStyle = g; ctx.fillRect(x - q, z - q, q * 2, q * 2); }
  return tex(cv);
}
