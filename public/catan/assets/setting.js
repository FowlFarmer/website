// The set around the land: oiled timber table, painted sea tray, harbours, jetties and card piles.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Merger, M4, rng, makeNoise, fbm, mix, hex, paint, tex } from './core.js';

const COL = { wood: 0x2f6b46, brick: 0xa9502f, sheep: 0x8fa858, wheat: 0xd1a03a, ore: 0x66748a, any: 0xe9dfc6 };
const shade = (c, k) => new THREE.Color(c).multiplyScalar(k);
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const canvas = (w, h = w) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return [cv, cv.getContext('2d')]; };
const keep = (m) => { m.userData.keep = true; return m; };

// Geometry from flat arrays (non-indexed triangles).
function rawGeometry(pos, nor, uv, col) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// ---------------------------------------------------------------- timber
// Sawn boards seen from above, one per horizontal strip. Grain runs along u and wraps; each strip has its own
// figure (heartwood arches or straight quarter-sawn lines). Surface map: R = height, G = roughness.
function timber({ w, h, strips, seed, dark, light, rings = 9, straight = false, rough = [0.5, 0.72] }) {
  const r = rng(seed);
  const slow = makeNoise(seed + 1, 8), mid = makeNoise(seed + 2, 32), fine = makeNoise(seed + 3, 128), wear = makeNoise(seed + 4, 16);
  const [cv, ctx] = canvas(w, h), img = ctx.createImageData(w, h), d = img.data;
  const sw = w >> 1, sh = h >> 1, [sc, sctx] = canvas(sw, sh), simg = sctx.createImageData(sw, sh), sd = simg.data;
  const per = h / strips;
  const figs = Array.from({ length: strips }, (_, i) => ({ c: straight || i % 2 ? 1.5 + r() * 1.2 : (r() - 0.5) * 0.7, arch: straight || i % 2 ? 0.35 : 1.5, off: 11.3 * i, n: rings * (0.8 + r() * 0.5) }));
  for (let y = 0; y < h; y++) {
    const s = Math.min(strips - 1, Math.floor(y / per)), f = figs[s], v = (y / per - s) * 2 - 1;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const a = slow(u * 8, f.off + v * 0.35), b = mid(u * 32, f.off + v * 2.5);
      const dy = v - f.c + (b - 0.5) * 0.07, hh = (a - 0.3) * f.arch;
      const ring = (Math.sqrt(dy * dy + hh * hh) + (b - 0.5) * 0.02) * f.n + (a - 0.5) * 1.2;
      const q = ring - Math.floor(ring);
      const late = q < 0.82 ? q / 0.82 : (1 - q) / 0.18; // slow build to a dark late-wood line, quick release
      const fib = fine(u * 128, y * 0.55), fib2 = fine(u * 256 + 40, y * 0.97 + 31);
      let t = 0.62 - late * late * (0.14 + b * 0.2) + (fib - 0.5) * 0.26 + (fib2 - 0.5) * 0.12 + (a - 0.5) * 0.34;
      const pore = fib2 > 0.8 ? (fib2 - 0.8) * (0.7 + late) : 0;
      t = clamp(t - pore);
      const i = (y * w + x) * 4;
      d[i] = dark[0] + (light[0] - dark[0]) * t; d[i + 1] = dark[1] + (light[1] - dark[1]) * t; d[i + 2] = dark[2] + (light[2] - dark[2]) * t; d[i + 3] = 255;
      if (!(x & 1) && !(y & 1)) {
        const j = ((y >> 1) * sw + (x >> 1)) * 4, k = wear(u * 16, f.off * 0.7 + v * 1.4);
        sd[j] = 200 - late * 22 - pore * 420; sd[j + 1] = 255 * (rough[0] + (rough[1] - rough[0]) * clamp(k * 0.75 + (1 - t) * 0.35)); sd[j + 2] = 0; sd[j + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0); sctx.putImageData(simg, 0, 0);
  return { map: tex(cv), surf: tex(sc, { srgb: false }) };
}

export function makeTable() {
  const SIZE = 70, H = SIZE / 2, LEN = 16, STRIPS = 5, r = rng(4107);
  const t = timber({ w: 2048, h: 1024, strips: STRIPS, seed: 31, dark: [36, 27, 23], light: [100, 77, 60], rings: 15 });
  const pos = [], nor = [], uv = [], col = [];
  const V = 0.016, D = 0.02; // the eased edge between neighbouring boards
  let z = -H, last = -1;
  while (z < H - 0.01) {
    let wd = 1.35 + r() * 0.5; if (H - z - wd < 0.9) wd = H - z;
    let x = -H - r() * 9;
    while (x < H) {
      const x0 = Math.max(x, -H), x1 = Math.min(H, x + 8 + r() * 7); x = x1 >= H ? H : x1;
      if (x1 - x0 < 0.05) continue;
      let s; do s = Math.floor(r() * STRIPS); while (s === last); last = s;
      const fu = r() < 0.5 ? -1 : 1, fv = r() < 0.5, off = r(), k = 0.8 + r() * 0.32, warm = (r() - 0.5) * 0.07;
      const c = [k * (1 + warm), k, k * (1 - warm)], dk = c.map((a) => a * 0.22), mk = c.map((a) => a * 0.5);
      const P = (px, pz, y, n, cc) => {
        pos.push(px, y, pz); nor.push(...n); col.push(...cc);
        const q = (pz - z) / wd; uv.push(off + (fu * px) / LEN, (s + 0.03 + 0.94 * (fv ? 1 - q : q)) / STRIPS);
      };
      const quad = (a, b, cc, dd, n, c1, c2) => { const A = () => P(...a, n, c1), B = () => P(...b, n, c1), C = () => P(...cc, n, c2), E = () => P(...dd, n, c2); A(); B(); C(); A(); C(); E(); };
      const xa = x0 + V, xb = x1 - V, za = z + V, zb = z + wd - V, z1 = z + wd;
      // P takes (x, z, y): corners listed clockwise from above
      quad([xb, za, 0], [xa, za, 0], [xa, zb, 0], [xb, zb, 0], [0, 1, 0], c, c);
      quad([xb, z, -D], [x0, z, -D], [xa, za, 0], [xb, za, 0], [0, 0.78, -0.62], dk, c);
      quad([xb, zb, 0], [xa, zb, 0], [xa, z1, -D], [xb, z1, -D], [0, 0.78, 0.62], c, dk);
      quad([xa, za, 0], [x0, z, -D], [x0, z1, -D], [xa, zb, 0], [-0.62, 0.78, 0], mk, mk);
      quad([x1, z, -D], [xb, za, 0], [xb, zb, 0], [x1, z1, -D], [0.62, 0.78, 0], mk, mk);
    }
    z += wd;
  }
  const mat = new THREE.MeshStandardMaterial({ map: t.map, bumpMap: t.surf, bumpScale: 0.6, roughnessMap: t.surf, roughness: 1, vertexColors: true, envMapIntensity: 0.55 });
  const m = new THREE.Mesh(rawGeometry(pos, nor, uv, col), mat); m.receiveShadow = true; m.name = 'table';
  return m;
}

// ---------------------------------------------------------------- sea
const LAND = [];
for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) if (Math.abs(q + r) <= 2) LAND.push([Math.sqrt(3) * (q + r / 2), 1.5 * r]);
// Signed distance to one pointy-top hex of circumradius 1.
function hexDist(px, pz) {
  const A = 0.8660254, x = Math.abs(px), y = Math.abs(pz), a = x - A, b = 0.5 * x + A * y - A;
  // o: height over the nearest edge line; s: how far past that edge's ends
  const along = (nx, ny) => { const o = x * nx + y * ny - A, s = Math.abs(y * nx - x * ny) - 0.5; return s > 0 && o > 0 ? Math.hypot(o, s) : o; };
  return a > b ? along(1, 0) : along(0.5, A);
}
export const coastDistance = (x, z) => { let m = 99; for (let i = 0; i < LAND.length; i++) { const dx = x - LAND[i][0], dz = z - LAND[i][1]; if (dx * dx + dz * dz > (m + 1) * (m + 1)) continue; const h = hexDist(dx, dz); if (h < m) m = h; } return m; };

function seaTexture() {
  const S = 2048, G = 512, W = 12, r = rng(77), px = S / W;
  const n1 = makeNoise(5, 64), n2 = makeNoise(9, 256);
  const X = (x) => (x / W + 0.5) * S;
  const N = G + 1, F = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i / G - 0.5) * W, z = (j / G - 0.5) * W;
    F[j * N + i] = coastDistance(x, z) + (n1(x * 1.9 + 20, z * 1.9 + 20) - 0.5) * 0.09 + (n1(x * 6 + 30, z * 6) - 0.5) * 0.035;
  }
  const at = (x, z) => { const i = clamp(Math.round((x / W + 0.5) * G), 1, G - 1), j = clamp(Math.round((z / W + 0.5) * G), 1, G - 1); return j * N + i; };
  // depth wash
  const sand = [168, 201, 184], shoal = [88, 156, 156], mid = [40, 108, 122], deep = [22, 74, 94], abyss = [15, 55, 76];
  const base = paint(G, (u, v, i, j) => {
    const x = u * 40, y = v * 40, d = F[j * N + i] + (fbm(n2, x, y * 1.5, 3) - 0.5) * 0.16;
    let c = mix(sand, shoal, smooth(0.03, 0.2, d)); c = mix(c, mid, smooth(0.2, 0.46, d)); c = mix(c, deep, smooth(0.5, 0.95, d)); c = mix(c, abyss, smooth(0.95, 1.5, d));
    const g = 1 + (n2(x * 3, y * 5) - 0.5) * 0.08; return [c[0] * g, c[1] * g, c[2] * g];
  });
  const [cv, c] = canvas(S); c.imageSmoothingQuality = 'high'; c.drawImage(base.cv, 0, 0, S, S); c.lineCap = 'round'; c.lineJoin = 'round';
  // brushwork: translucent strokes that follow the shore, turning level in open water
  for (let k = 0; k < 2200; k++) {
    const x = (r() - 0.5) * W, z = (r() - 0.5) * 10.6, i = at(x, z), d = F[i]; if (d < 0.05) continue;
    let tx = -(F[i + N] - F[i - N]), tz = F[i + 1] - F[i - 1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; if (tx < 0) { tx = -tx; tz = -tz; }
    const o = smooth(0.4, 1.1, d), a = Math.atan2(tz, tx) * (1 - o) + (r() - 0.5) * 0.25, len = (0.1 + r() * 0.26) * px;
    const up = r() < 0.5;
    c.strokeStyle = up ? `rgba(130,196,196,${0.04 + r() * 0.06})` : `rgba(6,40,60,${0.04 + r() * 0.07})`; c.lineWidth = 3 + r() * 11;
    const cx = X(x), cy = X(z), ux = Math.cos(a) * len, uy = Math.sin(a) * len;
    c.beginPath(); c.moveTo(cx - ux, cy - uy); c.quadraticCurveTo(cx - uy * 0.15, cy + ux * 0.15, cx + ux, cy + uy); c.stroke();
  }
  // contour strokes by marching squares; width follows noise so the brush presses and lifts
  const contour = (lv, style, width, lift = 0, sd = 0) => {
    const B = Array.from({ length: 8 }, () => new Path2D()), sc = S / G;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const o = j * N + i, a = F[o] - lv, b = F[o + 1] - lv, e = F[o + N + 1] - lv, f = F[o + N] - lv;
      if ((a > 0) === (b > 0) && (b > 0) === (e > 0) && (e > 0) === (f > 0)) continue;
      const k = (n1(i * 0.11 + sd, j * 0.11 + sd) - lift) / (1 - lift); if (k <= 0) continue;
      const q = [];
      if ((a > 0) !== (b > 0)) q.push(i + a / (a - b), j); if ((b > 0) !== (e > 0)) q.push(i + 1, j + b / (b - e));
      if ((e > 0) !== (f > 0)) q.push(i + 1 - e / (e - f), j + 1); if ((f > 0) !== (a > 0)) q.push(i, j + 1 - f / (f - a));
      const p = B[Math.min(7, Math.floor(k * 8))]; p.moveTo(q[0] * sc, q[1] * sc); p.lineTo(q[2] * sc, q[3] * sc);
    }
    c.strokeStyle = style; B.forEach((p, k) => { c.lineWidth = (width * (k + 1.5)) / 8; c.stroke(p); });
  };
  contour(0.085, '#e4ece0', 11); contour(0.2, 'rgb(190,222,210)', 7, 0.36, 9);
  contour(0.5, 'rgba(160,212,208,.34)', 3.4, 0.2, 21); contour(0.98, 'rgba(150,204,204,.2)', 3, 0.2, 33);

  // dark earth along the joints between tiles, so no surf shows through the gaps
  c.strokeStyle = '#3d3226'; c.lineWidth = 0.05 * px; c.lineCap = 'butt'; c.beginPath();
  LAND.forEach(([ax, az], i) => LAND.forEach(([bx, bz], j) => { if (j <= i || Math.hypot(ax - bx, az - bz) > 1.8) return; const mx = (ax + bx) / 2, mz = (az + bz) / 2, ex = ((bz - az) / Math.sqrt(3)) * 0.49, ez = ((bx - ax) / Math.sqrt(3)) * 0.49; c.moveTo(X(mx - ex), X(mz + ez)); c.lineTo(X(mx + ex), X(mz - ez)); }));
  c.stroke(); c.lineCap = 'round';

  // compass rose in the east corner
  const rx = 5.12, rz = 0, ink = 'rgba(214,226,206,'; c.save(); c.translate(X(rx), X(rz));
  c.strokeStyle = ink + '.1)'; c.lineWidth = 1.6;
  for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8; c.beginPath(); c.moveTo(Math.cos(a) * 0.66 * px, Math.sin(a) * 0.66 * px); c.lineTo(Math.cos(a) * 11 * px, Math.sin(a) * 11 * px); c.stroke(); }
  const ring = (q, w, al) => { c.strokeStyle = ink + al + ')'; c.lineWidth = w; c.beginPath(); c.arc(0, 0, q * px, 0, 7); c.stroke(); };
  ring(0.43, 3, 0.75); ring(0.395, 1.4, 0.6);
  for (let k = 0; k < 48; k++) { const a = (k * Math.PI) / 24; c.beginPath(); c.lineWidth = 1.5; c.moveTo(Math.cos(a) * 0.395 * px, Math.sin(a) * 0.395 * px); c.lineTo(Math.cos(a) * 0.43 * px, Math.sin(a) * 0.43 * px); c.stroke(); }
  const ray = (a, L, w, l, dk) => { c.save(); c.rotate(a); [[-1, l], [1, dk]].forEach(([s, f]) => { c.fillStyle = f; c.beginPath(); c.moveTo(0, -L * px); c.lineTo(s * w * px, -w * px); c.lineTo(0, 0); c.fill(); }); c.restore(); };
  for (let k = 0; k < 4; k++) ray(Math.PI / 4 + (k * Math.PI) / 2, 0.35, 0.05, '#a9c6bb', '#2b6672');
  for (let k = 0; k < 4; k++) ray((k * Math.PI) / 2, k ? 0.52 : 0.6, 0.075, '#efe7cd', k ? '#c0894a' : '#b5542f');
  c.fillStyle = '#efe7cd'; c.beginPath(); c.arc(0, 0, 0.03 * px, 0, 7); c.fill(); c.restore();

  // crests: small tapered brush flicks in loose families, kept off the shallows and the rose
  const placed = [];
  const crest = (x, y, w, h, al) => { c.fillStyle = `rgba(196,226,218,${al})`; c.beginPath(); c.moveTo(x - w, y + h * 0.35); c.quadraticCurveTo(x - w * 0.1, y - h * 1.5, x + w, y + h * 0.5); c.quadraticCurveTo(x, y - h * 0.55, x - w, y + h * 0.35); c.fill(); };
  for (let k = 0; k < 2600 && placed.length < 190; k++) {
    const x = (r() - 0.5) * 11.6, z = (r() - 0.5) * 10.2; if (F[at(x, z)] < 0.42 || Math.hypot(x - rx, z - rz) < 0.72 || placed.some((p) => Math.hypot(p[0] - x, (p[1] - z) * 1.5) < 0.36)) continue;
    placed.push([x, z]); const w = (0.06 + r() * 0.05) * px, al = 0.32 + r() * 0.3;
    crest(X(x), X(z), w, w * 0.42, al); if (r() < 0.6) crest(X(x) + w * 1.35, X(z) + w * 0.5, w * 0.62, w * 0.28, al * 0.8); if (r() < 0.35) crest(X(x) - w * 1.1, X(z) + w * 0.7, w * 0.5, w * 0.24, al * 0.7);
  }
  // soundings, as on a pilot's chart
  c.fillStyle = 'rgba(214,230,214,.5)'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `italic 600 ${Math.round(0.115 * px)}px Georgia,"Times New Roman",serif`;
  const marks = [];
  for (let k = 0; k < 900 && marks.length < 34; k++) {
    const x = (r() - 0.5) * 11, z = (r() - 0.5) * 9.8, d = F[at(x, z)]; if (d < 0.5 || Math.hypot(x - rx, z - rz) < 0.75 || placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < 0.17) || marks.some((p) => Math.hypot(p[0] - x, p[1] - z) < 0.75)) continue;
    marks.push([x, z]); c.fillText(String(Math.round(3 + d * 14 + r() * 5)), X(x), X(z));
  }
  const bump = paint(256, (u, v) => { const k = 128 + (fbm(n2, u * 64, v * 110, 3) - 0.5) * 170; return [k, k, k]; });
  return { map: tex(cv), bump: tex(bump.cv, { srgb: false }) };
}

// A rim section swept round the hexagon with mitred corners. prof: [apothem, y][]; span limits each leg to the
// stretch near its corners (for the fittings).
function sweep(prof, { span, uvLen = 5, grow = 0 } = {}) {
  const pos = [], nor = [], uv = [], n = prof.length, pn = [], dist = [0];
  for (let i = 0; i < n; i++) {
    const a = prof[Math.max(0, i - 1)], b = prof[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); pn.push([-(b[1] - a[1]) / l, (b[0] - a[0]) / l]);
    if (i) dist.push(dist[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  }
  const T = Math.tan(Math.PI / 6);
  for (let k = 0; k < 6; k++) {
    const m = ((60 * k + 30) * Math.PI) / 180, ox = Math.cos(m), oz = Math.sin(m); // outward normal of this side
    const pt = (i, s, end) => {
      const a = prof[i][0] + pn[i][0] * grow, y = prof[i][1] + pn[i][1] * grow, full = a * T, e = span ? full - span(i / (n - 1)) : 0, l = s * (end ? full : e);
      pos.push(ox * a - oz * l, y, oz * a + ox * l); nor.push(ox * pn[i][0], pn[i][1], oz * pn[i][0]); uv.push((l + k * 7.3) / uvLen, dist[i] * 1.9 + k * 0.07);
    };
    const strip = (s0, e0, s1, e1) => { for (let i = 0; i < n - 1; i++) { const A = () => pt(i, s0, e0), B = () => pt(i, s1, e1), C = () => pt(i + 1, s1, e1), D = () => pt(i + 1, s0, e0); A(); B(); C(); A(); C(); D(); } };
    if (span) { strip(-1, true, -1, false); strip(1, false, 1, true); } else strip(-1, true, 1, true);
  }
  return rawGeometry(pos, nor, uv);
}

export function makeSeaFrame() {
  const g = new THREE.Group(); g.name = 'sea';
  const s = seaTexture();
  const sea = new THREE.Mesh(new THREE.CircleGeometry(6, 6).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ map: s.map, bumpMap: s.bump, bumpScale: 0.5, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.6 }));
  sea.position.y = 0.11; sea.receiveShadow = true; g.add(sea);

  const arc = (cx, cy, rad, a0, a1, k) => Array.from({ length: k + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / k; return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]; });
  // inner wall, small inner round, flat, broad outer round, foot
  const prof = [[5.19, 0.1], ...arc(5.204, 0.17, 0.014, Math.PI, Math.PI / 2, 3), [5.27, 0.186], [5.33, 0.186], ...arc(5.362, 0.136, 0.05, Math.PI / 2, 0, 6), [5.411, 0.03], [5.398, 0]];
  const t = timber({ w: 1024, h: 256, strips: 1, seed: 88, dark: [52, 37, 28], light: [122, 92, 68], rings: 8, straight: true, rough: [0.38, 0.6] });
  const rim = new THREE.Mesh(sweep(prof), new THREE.MeshStandardMaterial({ map: t.map, bumpMap: t.surf, bumpScale: 0.4, roughnessMap: t.surf, roughness: 1, envMapIntensity: 0.8 }));
  rim.castShadow = rim.receiveShadow = true; g.add(rim);

  const parts = [sweep([[5.262, 0.1868], [5.284, 0.1868]]), sweep(prof.slice(1, -1), { grow: 0.0035, span: (v) => 0.3 - 0.11 * Math.abs(v * 2 - 1) })];
  const stud = new THREE.SphereGeometry(0.017, 10, 5, 0, 7, 0, Math.PI / 2).toNonIndexed(); stud.scale(1, 0.55, 1);
  for (let k = 0; k < 6; k++) for (const e of [-1, 1]) { const m = ((60 * k + 30) * Math.PI) / 180, a = 5.305, l = e * (a * Math.tan(Math.PI / 6) - 0.17); const q = stud.clone(); q.translate(Math.cos(m) * a - Math.sin(m) * l, 0.189, Math.sin(m) * a + Math.cos(m) * l); parts.push(q); }
  const brass = new THREE.Mesh(mergeGeometries(parts, false), new THREE.MeshStandardMaterial({ color: 0xa8854a, metalness: 0.85, roughness: 0.42, envMapIntensity: 1.5 }));
  brass.receiveShadow = true; g.add(brass);
  return g;
}

// ---------------------------------------------------------------- harbours
// Glyphs sit in a box from -50 to 50, in one fill colour (f) with cuts in the ground colour (b).
const poly = (c, p) => { c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
const GLYPH = {
  wood(c, f) { c.fillStyle = f; c.fillRect(-5, 30, 10, 18); [[-48, 19, 17], [-28, 27, 25], [-7, 35, 33]].forEach(([y, h, w]) => { c.beginPath(); c.moveTo(0, y); c.quadraticCurveTo(w * 0.45, y + h * 0.75, w, y + h + 4); c.quadraticCurveTo(0, y + h - 3, -w, y + h + 4); c.quadraticCurveTo(-w * 0.45, y + h * 0.75, 0, y); c.fill(); }); },
  brick(c, f) { c.fillStyle = f; [[-44, -36, 42], [3, -36, 41], [-44, -11, 18], [-21, -11, 42], [26, -11, 18], [-44, 14, 42], [3, 14, 41]].forEach(([x, y, w]) => { c.beginPath(); c.roundRect(x, y, w, 20, 3); c.fill(); }); },
  sheep(c, f, b) { c.fillStyle = f; [-20, -6, 12, 24].forEach((x) => c.fillRect(x - 3, 18, 6.5, 24)); [[-24, 0, 17], [-10, -15, 17], [10, -15, 17], [24, 0, 17], [10, 11, 17], [-10, 11, 17], [0, 0, 20]].forEach(([x, y, q]) => { c.beginPath(); c.arc(x, y, q, 0, 7); c.fill(); }); c.strokeStyle = b; c.lineWidth = 5; c.beginPath(); c.ellipse(-37, -8, 11, 15, 0.35, 0, 7); c.stroke(); c.fill(); },
  wheat(c, f) { c.fillStyle = c.strokeStyle = f; c.lineCap = 'round'; c.lineWidth = 5; c.beginPath(); c.moveTo(0, 48); c.lineTo(0, -20); c.stroke(); const grain = (x, y, a) => { c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(0, 12); c.quadraticCurveTo(-14, 0, 0, -16); c.quadraticCurveTo(14, 0, 0, 12); c.fill(); c.restore(); }; for (let k = 0; k < 3; k++) [-1, 1].forEach((s) => grain(s * 15, 20 - k * 21, s * 0.62)); grain(0, -36, 0); },
  ore(c, f, b) { c.fillStyle = f; poly(c, [[-46, 38], [-36, 2], [-20, -12], [-8, -42], [14, -34], [24, -6], [40, 8], [47, 38]]); c.fill(); c.strokeStyle = b; c.lineWidth = 5; c.lineJoin = 'round'; c.beginPath(); c.moveTo(-8, -42); c.lineTo(0, -10); c.lineTo(-14, 12); c.lineTo(-8, 38); c.moveTo(0, -10); c.lineTo(24, -6); c.moveTo(-14, 12); c.lineTo(-36, 2); c.stroke(); },
};
// Brush-lettered numerals in a 60 x 100 cell, so the ratio never depends on installed fonts.
function ratio(c, n, x, y, h, ink) {
  c.save(); c.translate(x, y); c.scale(h / 100, h / 100); c.strokeStyle = c.fillStyle = ink; c.lineWidth = 19; c.lineCap = 'butt'; c.lineJoin = 'round';
  c.save(); c.translate(-52, 0); c.beginPath();
  if (n === 2) { c.moveTo(-25, -18); c.bezierCurveTo(-25, -52, 25, -52, 23, -17); c.bezierCurveTo(21, 6, -14, 18, -22, 40.5); c.lineTo(30, 40.5); } else { c.moveTo(-25, -24); c.bezierCurveTo(-16, -50, 22, -46, 20, -22); c.bezierCurveTo(19, -6, 4, -3, -8, -3); c.moveTo(-8, -3); c.bezierCurveTo(8, -3, 25, 2, 24, 18); c.bezierCurveTo(22, 48, -22, 48, -28, 20); }
  c.stroke(); c.restore();
  [-16, 24].forEach((v) => { c.beginPath(); c.arc(2, v, 11, 0, 7); c.fill(); });
  c.translate(50, 0); c.beginPath(); c.moveTo(-19, -24); c.lineTo(3, -41); c.lineTo(3, 41); c.stroke(); c.fillRect(-20, 33, 46, 17); c.restore();
}
function markerTexture(type) {
  const S = 384, h = S / 2, [cv, c] = canvas(S), css = (v, k = 1) => '#' + shade(v, k).getHexString(), paper = '#f1e7cf', ink = '#22272b';
  c.fillStyle = paper; c.fillRect(0, 0, S, S);
  c.save(); c.beginPath(); c.arc(h, h, S * 0.455, 0, 7); c.clip();
  const wave = (y, up) => { c.beginPath(); c.moveTo(0, up ? 0 : S); c.lineTo(0, y); for (let k = 0; k < 6; k++) c.quadraticCurveTo(S * (k + 0.5) / 6, y + (k % 2 ? 13 : -13), (S * (k + 1)) / 6, y); c.lineTo(S, up ? 0 : S); c.closePath(); };
  if (type === 'any') {
    ratio(c, 3, h, S * 0.41, S * 0.42, ink);
    wave(S * 0.7, false); c.fillStyle = '#1f5263'; c.fill();
    ['wood', 'brick', 'sheep', 'wheat', 'ore'].forEach((k, i) => { c.fillStyle = css(COL[k], k === 'wood' || k === 'ore' ? 1.7 : 1.15); c.strokeStyle = paper; c.lineWidth = 4; c.beginPath(); c.arc(h + (i - 2) * 44, S * (0.805 - Math.abs(i - 2) * 0.008), 16, 0, 7); c.fill(); c.stroke(); });
  } else {
    const bg = css(COL[type], { sheep: 0.36, wheat: 0.5, ore: 0.55, brick: 0.75 }[type] || 0.8);
    wave(S * 0.575, true); c.fillStyle = bg; c.fill();
    c.save(); c.translate(h, S * 0.322); c.scale(1.8, 1.8); GLYPH[type](c, '#fbf3df', bg); c.restore();
    ratio(c, 2, h, S * 0.742, S * 0.26, ink);
  }
  c.restore();
  c.strokeStyle = type === 'any' ? '#1f5263' : css(COL[type], 0.7); c.lineWidth = 7; c.beginPath(); c.arc(h, h, S * 0.455, 0, 7); c.stroke();
  return tex(cv);
}

// Surface patch from a function of (u, v).
function patch(nu, nv, fn) {
  const p = [], ix = []; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) p.push(...fn(i / nu, j / nv));
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
const spar = (a, b, r0, r1 = r0, seg = 6) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r1, r0, d.length(), seg); g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1))); return g; };

// A double-ended, lapstrake fishing boat with one lugsail and a stern lantern. Bow at +x.
function addBoat(m, color, base) {
  const L = 0.68, beam = (t) => 0.108 * Math.pow(Math.max(0, Math.sin(Math.PI * clamp(0.02 + t * 0.96))), 0.62), sheer = (t) => 0.088 + 0.062 * Math.pow(Math.abs(t * 2 - 1), 2.3);
  const add = (g, c, mm) => { if (mm) g.applyMatrix4(mm); m.add(g, c, base); g.dispose(); };
  const tar = 0x4a3324, strakes = [[1, 0.97, 1, 0.72, color], [0.98, 0.9, 0.72, 0.42, shade(tar, 1.35)], [0.91, 0.72, 0.42, 0, tar]]; // beam top/bottom, height top/bottom
  [-1, 1].forEach((s) => strakes.forEach(([b0, b1, h0, h1, c]) => add(patch(14, 1, (t, v) => [(t - 0.5) * L * (1 - 0.08 * (1 - (h0 + (h1 - h0) * v))), sheer(t) * (h0 + (h1 - h0) * v), s * beam(t) * (b0 + (b1 - b0) * v)]), c)));
  [-1, 1].forEach((s) => add(patch(14, 1, (t, v) => [(t - 0.5) * L, sheer(t) + 0.004, s * (beam(t) + 0.006 - v * 0.02)]), 0xd9c39a)); // gunwale
  add(patch(12, 1, (t, v) => [(t - 0.5) * L * 0.9, 0.048, (v * 2 - 1) * beam(0.05 + t * 0.9) * 0.9]), 0x8a6640);
  [-0.16, 0.02, 0.18].forEach((x) => add(new THREE.BoxGeometry(0.036, 0.01, 0.17 * (1 - Math.abs(x) * 0.6)), 0xc09763, M4(x, 0.076, 0)));
  [-1, 1].forEach((s) => add(spar([s * 0.322, 0.0, 0], [s * 0.35, 0.19, 0], 0.011, 0.008, 5), 0x2f2119));
  // painted wake hugging the waterline
  add(patch(18, 1, (t, v) => { const a = t * Math.PI * 2, k = 1 + v * 0.06; return [Math.cos(a) * 0.335 * k, 0.004, Math.sin(a) * (0.09 + v * 0.014)]; }), 0xb9d8cf);
  const mast = [0.06, 0.05, 0];
  add(spar(mast, [0.045, 0.6, 0], 0.0095, 0.006), 0x3a281c);
  // sail: five sewn cloths, bellied, swung out a little from the keel line
  const sw = -0.42, cs = Math.cos(sw), sn = Math.sin(sw);
  const pt = (u, v) => { const x0 = -0.25 + 0.06 * v, x1 = 0.13 - 0.05 * v, x = x0 + (x1 - x0) * u, y = 0.155 + v * (0.3 + 0.1 * (1 - u)), b = Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.04)) * Math.sin(Math.PI * (0.12 + v * 0.76)) * 0.07; return [0.05 + x * cs - b * sn * -1, y, x * sn * -1 + b * cs]; };
  for (let k = 0; k < 5; k++) add(patch(2, 7, (u, v) => pt((k + u) / 5, v)), shade(color, k % 2 ? 0.86 : 1.06));
  const P = (u, v, e = 0) => { const q = pt(u, v); q[1] += e; return q; };
  add(spar(P(-0.04, 1, 0.004), P(1.04, 1, 0.004), 0.007, 0.007, 5), 0x3a281c); add(spar(P(-0.03, 0, -0.004), P(1.03, 0, -0.004), 0.006, 0.006, 5), 0x3a281c);
  add(patch(3, 1, (u, v) => [0.042 - u * 0.085, 0.588 - v * 0.03 * (1 - u) - u * 0.012, Math.sin(u * 5) * 0.008]), 0xc2452e);
  add(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 6), 0xffd68a, M4(-0.285, 0.172, 0)); add(new THREE.ConeGeometry(0.02, 0.016, 6), 0x2c2a29, M4(-0.285, 0.195, 0)); add(new THREE.CylinderGeometry(0.018, 0.018, 0.008, 6), 0x2c2a29, M4(-0.285, 0.155, 0));
}

export function makeHarbour(type, tangent = 0) {
  const g = new THREE.Group(); g.name = 'harbour-' + type;
  const color = COL[type] ?? COL.any, m = new Merger();
  const V = (x, y) => new THREE.Vector2(x, y);
  m.add(new THREE.LatheGeometry([V(0.355, 0), V(0.36, 0.012), V(0.36, 0.036), V(0.349, 0.05), V(0.334, 0.053), V(0.328, 0.046)], 48), 0x5b3f2a);
  m.add(new THREE.TorusGeometry(0.361, 0.011, 5, 40).rotateX(Math.PI / 2), 0xcdb68a, M4(0, 0.021, 0));
  addBoat(m, color, M4(Math.cos(tangent) * 0.78, 0, -Math.sin(tangent) * 0.78, 1, 0.86, 1, tangent));
  const body = m.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide, envMapIntensity: 0.7 }));
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.332, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: markerTexture(type), roughness: 0.6, envMapIntensity: 0.6 }));
  face.position.y = 0.049; face.receiveShadow = true;
  g.add(body, face); return g;
}

// ---------------------------------------------------------------- jetty
const pierMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.6 }));
export function makePier(length) {
  const m = new Merger(), r = rng(Math.round(length * 1e4) + 3), n = Math.max(1, Math.round(length / 0.042)), st = length / n, box = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < n; i++) m.add(box, shade(0x9a7a56, 0.78 + r() * 0.42), M4((i + 0.5) * st, 0.0245, (r() - 0.5) * 0.008, st * 0.8, 0.011, 0.094 + r() * 0.012, (r() - 0.5) * 0.06));
  [-0.032, 0.032].forEach((z) => m.add(box, 0x4b3626, M4(length / 2, 0.011, z, length, 0.016, 0.012)));
  const k = Math.max(1, Math.round(length / 0.3)), post = new THREE.CylinderGeometry(0.0105, 0.0125, 0.075, 7), cap = new THREE.CylinderGeometry(0.0115, 0.0115, 0.006, 7);
  for (let i = 0; i <= k; i++) { const x = clamp((i / k) * length, 0.02, length - 0.02); [-0.054, 0.054].forEach((z) => { m.add(post, 0x4b3626, M4(x, 0.034, z)); m.add(cap, 0xd8cba8, M4(x, 0.073, z)); }); }
  [box, post, cap].forEach((q) => q.dispose());
  return m.mesh(pierMat);
}

// ---------------------------------------------------------------- card piles
const cardShape = (w = 0.62, h = 0.88, r = 0.045) => { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5); return s; };
export function makeDeckPile(faceTexture, max) {
  const T = 0.0145, object = new THREE.Group(), r = rng(max * 131 + 7); object.name = 'pile';
  // one card: a slab a little thinner than its slot, so every edge catches its own line of shadow
  const slab = new THREE.ExtrudeGeometry(cardShape(), { depth: T * 0.8, bevelEnabled: false, curveSegments: 4 }); slab.rotateX(-Math.PI / 2); slab.deleteAttribute('uv');
  const slabY = Array.from({ length: slab.attributes.position.count }, (_, i) => slab.attributes.position.getY(i)); // lower edge darkened
  const verts = slabY.length, jit = Array.from({ length: max + 1 }, () => [(r() - 0.5) * 0.014, (r() - 0.5) * 0.014, (r() - 0.5) * 0.022]);
  const tintOf = () => { const k = 0.66 + r() * 0.36; return [k, k * 0.975, k * 0.92]; };
  const paintCard = (g, c) => { const a = new Float32Array(verts * 3); for (let i = 0; i < verts; i++) { const e = slabY[i] < T * 0.4 ? 0.42 : 1; a.set([c[0] * e, c[1] * e * 0.98, c[2] * e * 0.94], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const all = jit.slice(0, max).map((j, i) => paintCard(slab.clone(), tintOf()).applyMatrix4(M4(j[0], i * T, j[1], 1, 1, 1, j[2])));
  const mat = new THREE.MeshStandardMaterial({ color: 0xf0e6d0, vertexColors: true, roughness: 0.8 });
  const body = new THREE.Mesh(mergeGeometries(all, false), mat); all.forEach((q) => q.dispose());
  const top = new THREE.Group(), card = new THREE.Mesh(paintCard(slab, [1, 0.975, 0.92]), mat);
  const fg = new THREE.ShapeGeometry(cardShape(0.618, 0.878), 5), p = fg.attributes.position, u = fg.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / 0.62 + 0.5, p.getY(i) / 0.88 + 0.5);
  fg.rotateX(-Math.PI / 2);
  const face = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: faceTexture, roughness: 0.5, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })); face.position.y = T * 0.8 + 0.0012;
  [body, card].forEach((q) => { q.castShadow = q.receiveShadow = true; }); face.receiveShadow = true;
  top.add(card, face); object.add(body, top);
  const setCount = (n) => {
    n = clamp(n, 0, max); object.visible = n > 0.001; if (!object.visible) return;
    const k = Math.max(0, Math.ceil(n - 1e-6) - 1), f = n - k, a = jit[Math.max(0, k - 1)], b = jit[k], l = (i) => a[i] + (b[i] - a[i]) * f;
    body.visible = k > 0; body.geometry.setDrawRange(0, k * verts);
    top.position.set(l(0), k * T, l(1)); top.rotation.y = l(2); top.scale.y = Math.max(0.05, f);
  };
  setCount(max);
  return { object, setCount };
}
