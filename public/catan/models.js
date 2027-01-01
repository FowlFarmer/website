// Mesh builders: terrain dressing, plastic pieces, robber, dice, harbours. Everything is merged per tile
// (vertex-coloured) so the whole board is a few dozen draw calls.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from './textures.js';

export const TILE_H = 0.14;
export const HEX_R = 1;

class Merger {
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
const M4 = (x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const tint = (hexCol, r, amt = 0.12) => { const c = new THREE.Color(hexCol); c.offsetHSL((r() - 0.5) * amt * 0.4, (r() - 0.5) * amt, (r() - 0.5) * amt); return c; };

export const decoMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.82, metalness: 0 });
decoMaterial.userData.keep = true; // shared across games: never disposed

// Scatter points inside the hex, clear of the centre (the number token) and of each other.
function scatter(r, n, { inner = 0.36, outer = 0.78, gap = 0.2, tries = 300 } = {}) {
  const pts = [];
  for (let t = 0; t < tries && pts.length < n; t++) {
    const a = r() * Math.PI * 2, d = inner + Math.sqrt(r()) * (outer - inner);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    // stay inside the hexagon (pointy-top): |x| <= .866*outer and the slanted sides
    if (Math.abs(x) > 0.8 || Math.abs(z) * 0.5 + Math.abs(x) * 0.866 > 0.8) continue;
    if (pts.every((p) => Math.hypot(p.x - x, p.z - z) > gap)) pts.push({ x, z });
  }
  return pts;
}

const cone = (rad, h, seg = 7) => new THREE.ConeGeometry(rad, h, seg);
const cyl = (rt, rb, h, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg);
const sph = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);

export function terrainDeco(kind, seed) {
  const r = rng(seed * 977 + 13); const mg = new Merger(); const y0 = TILE_H;
  if (kind === 'wood') {
    scatter(r, 11, { gap: 0.25 }).forEach(({ x, z }) => {
      const s = 0.75 + r() * 0.5; const g = [0x3f8a44, 0x4a9a48, 0x357a3c, 0x58924a][Math.floor(r() * 4)];
      mg.add(cyl(0.22 * s, 0.22 * s, 0.004, 14), 0x1f4d26, M4(x, y0 + 0.002, z)); // grounding shadow
      mg.add(cyl(0.026 * s, 0.04 * s, 0.17 * s, 6), 0x5a3a20, M4(x, y0 + 0.085 * s, z));
      [[0.21, 0.2, 0.13, 0.82], [0.17, 0.19, 0.26, 0.94], [0.13, 0.18, 0.38, 1.04], [0.085, 0.17, 0.49, 1.16]].forEach(([rad, h, yy, lum], i) => {
        const col = tint(g, r, 0.1); col.multiplyScalar(lum);
        mg.add(cone(rad * s, h * s, 8), col, M4(x + (r() - 0.5) * 0.015, y0 + yy * s + 0.08 * s, z + (r() - 0.5) * 0.015, 1, 1, 1, r() * 3, (r() - 0.5) * 0.07, (r() - 0.5) * 0.07));
      });
    });
  } else if (kind === 'sheep') {
    scatter(r, 5, { gap: 0.3, inner: 0.42, outer: 0.7 }).forEach(({ x, z }, i) => {
      const ry = r() * 6.28;
      if (i < 3) { // sheep
        mg.add(cyl(0.16, 0.16, 0.004, 12), 0x4a8a30, M4(x, y0 + 0.002, z, 1.2, 1, 0.8, ry));
        const M = (px, py, pz, sx = 1, sy = 1, sz = 1) => { const mm = M4(0, 0, 0, 1, 1, 1, ry).multiply(M4(px, py, pz, sx, sy, sz)); mm.premultiply(M4(x, y0, z)); return mm; };
        mg.add(sph(0.085, 9, 7), 0xf3efe3, M(0, 0.12, 0, 1.35, 1, 1));
        mg.add(sph(0.06, 8, 6), 0xf8f5ea, M(0.07, 0.15, 0.02)); mg.add(sph(0.055, 8, 6), 0xf8f5ea, M(-0.07, 0.15, -0.02));
        mg.add(sph(0.05, 8, 6), 0x2c2620, M(0.15, 0.135, 0, 1.15, 1, 0.9));
        [[0.07, 0.05], [0.07, -0.05], [-0.07, 0.05], [-0.07, -0.05]].forEach(([lx, lz]) => mg.add(cyl(0.013, 0.013, 0.07, 5), 0x2c2620, M(lx, 0.035, lz)));
      } else { // bush
        mg.add(sph(0.11, 7, 5), tint(0x4d8a36, r), M4(x, y0 + 0.06, z, 1.2, 0.75, 1.2));
      }
    });
    for (let i = 0; i < 3; i++) { const p = scatter(r, 1, { inner: 0.5, outer: 0.72 })[0]; if (p) mg.add(sph(0.2, 8, 5), tint(0x7dbf45, r, 0.1), M4(p.x, y0 - 0.02, p.z, 1, 0.22, 1)); }
  } else if (kind === 'wheat') {
    const stalks = [];
    for (let row = 0; row < 7; row++) {
      const z = -0.62 + row * 0.205 + (r() - 0.5) * 0.02;
      for (let i = 0; i < 26; i++) {
        const x = -0.75 + i * 0.06 + (r() - 0.5) * 0.02 + (row % 2) * 0.03;
        if (Math.abs(x) > 0.8 - Math.abs(z) * 0.577 || Math.hypot(x, z) < 0.36) continue;
        stalks.push({ x, z });
      }
    }
    stalks.forEach(({ x, z }) => {
      const s = 0.8 + r() * 0.5; const lean = (r() - 0.5) * 0.14;
      const c = tint(0xd9ad38, r, 0.2); const c2 = new THREE.Color(c).multiplyScalar(1.15);
      mg.add(cyl(0.006, 0.009, 0.17 * s, 4), 0xb38f2a, M4(x, y0 + 0.085 * s, z, 1, 1, 1, 0, lean, lean * 0.5));
      mg.add(sph(0.02, 5, 4), c, M4(x + lean * 0.09, y0 + 0.185 * s, z, 0.9, 3.0, 0.9, 0, lean, lean * 0.5));
      mg.add(sph(0.014, 4, 3), c2, M4(x + lean * 0.12, y0 + 0.245 * s, z, 0.8, 1.8, 0.8, 0, lean, lean * 0.5));
    });
    [[0.62, 0.42, 0.4], [-0.6, -0.45, 1.1]].forEach(([x, z, a]) => { if (Math.hypot(x, z) < 0.85) mg.add(cyl(0.065, 0.065, 0.13, 10), 0xc99a2c, M4(x * 0.85, y0 + 0.07, z * 0.85, 1, 1, 1, a, 0, Math.PI / 2)); });
  } else if (kind === 'brick') {
    [[-0.42, -0.34, 0.3], [0.44, -0.18, 0.26], [0.02, 0.52, 0.3]].forEach(([x, z, rad], i) => {
      [1, 0.82, 0.62].forEach((k, lvl) => mg.add(cyl(rad * k, rad * k * 1.08, 0.055, 8), tint([0x8e4a34, 0x9c5438, 0xa45d3c][lvl], r, 0.1), M4(x, y0 + 0.0275 + lvl * 0.055, z, 1, 1, 1, i)));
    });
    // stacked bricks
    [[0.5, 0.38, 0], [-0.52, 0.32, 0.5]].forEach(([x, z, a], k) => {
      for (let row = 0; row < 3; row++) for (let i = 0; i < 3 - row; i++) {
        const mm = M4(0, 0, 0, 1, 1, 1, a).multiply(M4((i - (2 - row) / 2) * 0.13, y0 + 0.028 + row * 0.052, 0)); mm.premultiply(M4(x, 0, z));
        mg.add(box(0.12, 0.05, 0.065), tint(0xc2512e, r, 0.2), mm);
      }
    });
    mg.add(cyl(0.05, 0.065, 0.22, 7), 0x6e3a28, M4(-0.02, y0 + 0.11, -0.62)); mg.add(cyl(0.07, 0.05, 0.04, 7), 0x4a2a1c, M4(-0.02, y0 + 0.24, -0.62));
  } else if (kind === 'ore') {
    const peaks = [[-0.42, -0.28, 0.3, 0.62], [0.38, -0.4, 0.26, 0.5], [0.52, 0.22, 0.28, 0.56], [-0.3, 0.42, 0.26, 0.46], [0.02, -0.62, 0.2, 0.36], [-0.62, 0.1, 0.2, 0.34]];
    peaks.forEach(([x, z, rad, h], i) => {
      const tiltx = (r() - 0.5) * 0.2, tiltz = (r() - 0.5) * 0.2;
      mg.add(cone(rad, h, 6), tint(i % 2 ? 0x7b8492 : 0x6a7482, r, 0.16), M4(x, y0 + h / 2 - 0.01, z, 1, 1, 1, r() * 3, tiltx, tiltz));
      const f = 0.36; mg.add(cone(rad * f, h * f, 6), 0xf4f7fb, M4(x, y0 + h * (1 - f / 2) - 0.01, z, 1, 1, 1, 0, tiltx, tiltz));
    });
    [[0.2, 0.55], [-0.5, -0.5], [0.62, -0.05]].forEach(([x, z]) => mg.add(new THREE.DodecahedronGeometry(0.06, 0), 0x868e9a, M4(x, y0 + 0.04, z, 1, 0.8, 1, r() * 3)));
  } else { // desert
    [[-0.42, -0.3, 0.32], [0.45, 0.2, 0.36], [0.1, 0.55, 0.3], [0.3, -0.55, 0.26]].forEach(([x, z, k]) => mg.add(sph(k, 9, 5), tint(0xe6c684, r, 0.08), M4(x, y0 - 0.03, z, 1.2, 0.25, 0.9, r() * 3)));
    [[-0.5, 0.34, 1], [0.55, -0.35, 0.8]].forEach(([x, z, s]) => {
      mg.add(cyl(0.035 * s, 0.04 * s, 0.24 * s, 6), 0x3f8a4a, M4(x, y0 + 0.12 * s, z));
      mg.add(cyl(0.025 * s, 0.025 * s, 0.09 * s, 6), 0x3f8a4a, M4(x + 0.055 * s, y0 + 0.13 * s, z, 1, 1, 1, 0, 0, 0));
      mg.add(cyl(0.025 * s, 0.025 * s, 0.09 * s, 6), 0x3f8a4a, M4(x - 0.055 * s, y0 + 0.16 * s, z));
    });
    [[0.5, 0.5], [-0.2, -0.6], [-0.62, -0.08]].forEach(([x, z]) => mg.add(new THREE.DodecahedronGeometry(0.06, 0), 0xa38d66, M4(x, y0 + 0.03, z, 1, 0.7, 1, r() * 3)));
  }
  return mg.mesh(decoMaterial);
}

// ---------------------------------------------------------------- tiles
export function hexShape(R) {
  const s = new THREE.Shape();
  for (let k = 0; k < 6; k++) { const a = ((30 + 60 * k) * Math.PI) / 180; const x = Math.cos(a) * R, y = Math.sin(a) * R; k ? s.lineTo(x, y) : s.moveTo(x, y); }
  s.closePath(); return s;
}
export function tileGeometry(R = HEX_R * 0.985, depth = TILE_H) {
  const g = new THREE.ExtrudeGeometry(hexShape(R - 0.02), { depth: depth - 0.03, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 2, curveSegments: 1 });
  g.rotateX(Math.PI / 2); g.translate(0, depth - 0.015, 0);
  return g;
}

// ---------------------------------------------------------------- plastic pieces
const plastic = new Map();
export function plasticMat(color) {
  if (!plastic.has(color)) plastic.set(color, Object.assign(new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.3, envMapIntensity: 0.45 }), { userData: { keep: true } }));
  return plastic.get(color);
}

const gable = (w, h, d, bevel = 0.012) => { // triangular prism along x, apex up
  const s = new THREE.Shape(); s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2 });
  g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2); return g;
};

// A piece is walls in the player's colour under a darker roof of the same hue, with dark door and window
// insets, so its silhouette and its parts read at a glance. One merged mesh per material.
const shade = (color, k) => new THREE.Color(color).multiplyScalar(k).getHex();
const insetMat = new THREE.MeshStandardMaterial({ color: 0x2b1d16, roughness: 0.6 });
insetMat.userData.keep = true;
function pieceFrom(color, build) {
  const walls = new Merger(), roof = new Merger(), inset = new Merger();
  build({ walls, roof, inset });
  const mk = (mg, mat) => { const geo = mergeGeometries(mg.parts, false); geo.deleteAttribute('color'); const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m; };
  const inner = new THREE.Group();
  inner.add(mk(walls, plasticMat(color)), mk(roof, plasticMat(shade(color, 0.72))));
  if (inset.parts.length) inner.add(mk(inset, insetMat));
  inner.scale.setScalar(1.32);
  const g = new THREE.Group(); g.add(inner); return g;
}
const win = (mg, x, y, z, w = 0.05, h = 0.06, rot = 0) => mg.add(new THREE.BoxGeometry(w, h, 0.02), 0, M4(x, y, z, 1, 1, 1, rot));

export function makeSettlement(color) {
  return pieceFrom(color, ({ walls, roof, inset }) => {
    walls.add(new RoundedBoxGeometry(0.34, 0.2, 0.25, 3, 0.02), color, M4(0, 0.1, 0));
    roof.add(gable(0.4, 0.17, 0.33, 0.014), color, M4(0, 0.2, 0));
    roof.add(new RoundedBoxGeometry(0.06, 0.12, 0.06, 2, 0.01), color, M4(0.1, 0.3, 0.05)); // chimney
    inset.add(new THREE.BoxGeometry(0.07, 0.12, 0.02), 0, M4(-0.06, 0.06, 0.125));              // door
    win(inset, 0.09, 0.12, 0.125); win(inset, -0.172, 0.12, 0, 0.05, 0.06, Math.PI / 2); win(inset, 0.172, 0.12, 0, 0.05, 0.06, Math.PI / 2);
  });
}

export function makeCity(color) {
  return pieceFrom(color, ({ walls, roof, inset }) => {
    walls.add(new RoundedBoxGeometry(0.5, 0.22, 0.3, 3, 0.02), color, M4(-0.06, 0.11, 0));
    roof.add(gable(0.56, 0.16, 0.38, 0.014), color, M4(-0.06, 0.22, 0));
    walls.add(new RoundedBoxGeometry(0.26, 0.44, 0.26, 3, 0.02), color, M4(0.2, 0.22, 0));  // tower
    roof.add(new THREE.ConeGeometry(0.22, 0.2, 4), color, M4(0.2, 0.54, 0, 1, 1, 1, Math.PI / 4)); // pyramid cap
    roof.add(new RoundedBoxGeometry(0.06, 0.1, 0.06, 2, 0.01), color, M4(-0.22, 0.34, -0.06));
    inset.add(new THREE.BoxGeometry(0.07, 0.12, 0.02), 0, M4(-0.14, 0.06, 0.155));
    win(inset, 0.0, 0.13, 0.155); win(inset, -0.27, 0.13, 0.155);
    win(inset, 0.2, 0.33, 0.135, 0.06, 0.08); win(inset, 0.2, 0.2, 0.135, 0.05, 0.06); win(inset, 0.335, 0.3, 0, 0.06, 0.08, Math.PI / 2);
  });
}

export function makeRoad(color, len = 0.66) {
  const geo = new RoundedBoxGeometry(len, 0.1, 0.18, 3, 0.04);
  const m = new THREE.Mesh(geo, plasticMat(color)); m.castShadow = m.receiveShadow = true; m.position.y = 0.05;
  const g = new THREE.Group(); g.add(m); return g;
}

export function makeRobber() {
  const pts = [[0, 0], [0.17, 0], [0.18, 0.02], [0.15, 0.05], [0.11, 0.1], [0.085, 0.2], [0.075, 0.3], [0.095, 0.37], [0.1, 0.43], [0.085, 0.49], [0.04, 0.52], [0, 0.525]].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, 24);
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x1d1d22, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12, metalness: 0.1 });
  const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true;
  const g = new THREE.Group(); g.add(m); return g;
}

export function makeToken(tex) {
  const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
  const side = new THREE.MeshStandardMaterial({ color: 0xcdb98a, roughness: 0.7 });
  const geo = new THREE.CylinderGeometry(0.31, 0.325, 0.05, 44);
  const m = new THREE.Mesh(geo, [side, top, side]); m.castShadow = m.receiveShadow = true; m.rotation.y = Math.PI / 2; // digits upright for the default camera
  const g = new THREE.Group(); g.add(m); m.position.y = 0.025; return g;
}

// ---------------------------------------------------------------- dice
export const DICE_FACES = [3, 4, 1, 6, 2, 5]; // +x -x +y -y +z -z
export const DICE_NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((a) => new THREE.Vector3(...a));
export function diceFaceTexture(n) {
  const S = 128; const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  c.fillStyle = '#f4ecd8'; c.fillRect(0, 0, S, S);
  const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[n];
  c.fillStyle = n === 1 ? '#c0281f' : '#241a14';
  P.forEach(([x, y]) => { c.beginPath(); c.arc(S / 2 + x * 32, S / 2 + y * 32, n === 1 ? 15 : 11, 0, 7); c.fill(); });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function makeDie() {
  const geo = new RoundedBoxGeometry(0.42, 0.42, 0.42, 4, 0.06);
  const mats = DICE_FACES.map((n) => new THREE.MeshPhysicalMaterial({ map: diceFaceTexture(n), roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 }));
  const m = new THREE.Mesh(geo, mats); m.castShadow = m.receiveShadow = true; return m;
}

// ---------------------------------------------------------------- harbour: ratio disc (always upright to the camera) + moored boat
export function makeHarbour(tex, color, tangent = 0) {
  const g = new THREE.Group();
  const card = new THREE.MeshStandardMaterial({ color: 0xcdb98a, roughness: 0.7 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.06, 44), [card, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }), card]);
  disc.castShadow = disc.receiveShadow = true; disc.position.y = 0.03; disc.rotation.y = Math.PI / 2; g.add(disc);

  // boat: a lofted hull (pointed bow and stern, sheer line rising at both ends), deck, mast, billowed sail, pennant
  const boat = new THREE.Group();
  const L = 0.74, secs = 14, ring = 10;
  const pos = [], idx = [];
  for (let i = 0; i <= secs; i++) {
    const t = i / secs, x = (t - 0.5) * L;
    const beam = 0.15 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, 0.04 + t * 0.92))), 0.7);
    const sheer = 0.09 + 0.09 * Math.pow(Math.abs(t - 0.45) * 2, 2.2) * (t > 0.45 ? 1.15 : 0.8); // top edge height
    for (let j = 0; j <= ring; j++) {
      const a = (j / ring) * Math.PI; // 0..pi: port rim -> keel -> starboard rim
      const y = sheer - Math.sin(a) * (0.1 + 0.03 * (1 - Math.abs(t - 0.5) * 2));
      pos.push(x, Math.max(0.0, y), -Math.cos(a) * beam);
    }
  }
  for (let i = 0; i < secs; i++) for (let j = 0; j < ring; j++) { const a = i * (ring + 1) + j, b = a + ring + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hg.setIndex(idx); hg.computeVertexNormals();
  const hull = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: 0x7a4722, roughness: 0.55, side: THREE.DoubleSide })); hull.castShadow = hull.receiveShadow = true; boat.add(hull);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 6, 24), new THREE.MeshStandardMaterial({ color: 0x4a2a14, roughness: 0.6 })); rim.scale.set(3.2, 1, 0.92); rim.rotation.x = Math.PI / 2; rim.position.y = 0.105; boat.add(rim);
  const deck = new THREE.Mesh(new THREE.CircleGeometry(0.1, 20), new THREE.MeshStandardMaterial({ color: 0xc89a62, roughness: 0.8 })); deck.scale.set(3.1, 0.9, 1); deck.rotation.x = -Math.PI / 2; deck.position.y = 0.098; boat.add(deck);
  const wood = new THREE.MeshStandardMaterial({ color: 0x4d2f18, roughness: 0.7 });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.013, 0.62, 6), wood); mast.position.set(0.0, 0.4, 0); mast.castShadow = true; boat.add(mast);
  const sailGeo = new THREE.PlaneGeometry(0.36, 0.46, 8, 8); const sp = sailGeo.attributes.position;
  for (let k = 0; k < sp.count; k++) { const u = (sp.getX(k) + 0.18) / 0.36, v = (sp.getY(k) + 0.23) / 0.46; sp.setZ(k, Math.sin(u * Math.PI) * 0.07 * (1 - v * 0.5)); sp.setX(k, sp.getX(k) * (1 - v * 0.62)); }
  sailGeo.computeVertexNormals();
  const sail = new THREE.Mesh(sailGeo, new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide })); sail.position.set(0.19, 0.4, 0); sail.rotation.y = 0; sail.castShadow = true; boat.add(sail);
  const flag = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 3), new THREE.MeshStandardMaterial({ color: 0xc92f27, roughness: 0.7 })); flag.rotation.z = Math.PI / 2; flag.position.set(-0.07, 0.7, 0); boat.add(flag);
  boat.position.set(Math.cos(tangent) * 0.8, 0.0, -Math.sin(tangent) * 0.8); boat.rotation.y = tangent;
  g.add(boat);
  return g;
}
