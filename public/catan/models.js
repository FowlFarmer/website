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
    scatter(r, 11, { gap: 0.24 }).forEach(({ x, z }) => {
      const s = 0.75 + r() * 0.5; const g = [0x3f8a44, 0x4a9a48, 0x357a3c, 0x58924a][Math.floor(r() * 4)];
      mg.add(cyl(0.028 * s, 0.04 * s, 0.14 * s, 6), 0x5a3a20, M4(x, y0 + 0.07 * s, z));
      [[0.2, 0.24, 0.12], [0.16, 0.22, 0.27], [0.11, 0.2, 0.4]].forEach(([rad, h, yy], i) => mg.add(cone(rad * s, h * s, 7), tint(g, r, 0.18 + i * 0.02), M4(x, y0 + yy * s + 0.09 * s, z, 1, 1, 1, r() * 3)));
    });
  } else if (kind === 'sheep') {
    scatter(r, 5, { gap: 0.3, inner: 0.42, outer: 0.7 }).forEach(({ x, z }, i) => {
      const ry = r() * 6.28;
      if (i < 3) { // sheep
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
    const rows = 5; const stalks = [];
    for (let row = 0; row < rows; row++) {
      const z = -0.56 + row * 0.27 + (r() - 0.5) * 0.03;
      for (let i = 0; i < 17; i++) {
        const x = -0.72 + i * 0.09 + (r() - 0.5) * 0.02;
        if (Math.abs(x) > 0.8 - Math.abs(z) * 0.577 * 1.0 || Math.hypot(x, z) < 0.36) continue;
        stalks.push({ x, z });
      }
    }
    stalks.forEach(({ x, z }) => {
      const s = 0.85 + r() * 0.35; const lean = (r() - 0.5) * 0.3;
      const c = tint(0xd9ad38, r, 0.22);
      mg.add(cyl(0.008, 0.01, 0.17 * s, 4), 0xb8932c, M4(x, y0 + 0.085 * s, z, 1, 1, 1, 0, lean, lean * 0.6));
      mg.add(sph(0.026, 5, 4), c, M4(x + lean * 0.09, y0 + 0.19 * s, z, 0.9, 2.6, 0.9, 0, lean, lean * 0.6));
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

const gable = (w, h, d) => { // triangular prism along x, apex up
  const s = new THREE.Shape(); s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 });
  g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2); return g;
};

export function makeSettlement(color) {
  const mg = new Merger(); const c = color;
  mg.add(new RoundedBoxGeometry(0.36, 0.22, 0.26, 2, 0.025), c, M4(0, 0.11, 0));
  mg.add(gable(0.41, 0.19, 0.3), c, M4(0, 0.22, 0));
  const geo = mergeGeometries(mg.parts.map((p) => { const q = p; return q; }), false);
  const m = new THREE.Mesh(geo, plasticMat(color)); m.castShadow = m.receiveShadow = true; m.scale.setScalar(1.32);
  geo.deleteAttribute('color');
  const g = new THREE.Group(); g.add(m); return g;
}

export function makeCity(color) {
  const mg = new Merger();
  mg.add(new RoundedBoxGeometry(0.52, 0.24, 0.3, 2, 0.025), color, M4(-0.04, 0.12, 0));
  mg.add(gable(0.56, 0.17, 0.34), color, M4(-0.04, 0.24, 0));
  mg.add(new RoundedBoxGeometry(0.26, 0.4, 0.28, 2, 0.025), color, M4(0.2, 0.2, 0));
  mg.add(gable(0.3, 0.16, 0.32), color, M4(0.2, 0.4, 0, 1, 1, 1, 0));
  const geo = mergeGeometries(mg.parts, false); geo.deleteAttribute('color');
  const m = new THREE.Mesh(geo, plasticMat(color)); m.castShadow = m.receiveShadow = true; m.scale.setScalar(1.3);
  const g = new THREE.Group(); g.add(m); return g;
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
  // boat: pointed hull, mast, triangular sail in the harbour's colour
  const boat = new THREE.Group();
  const hs = new THREE.Shape(); hs.moveTo(0.34, 0); hs.quadraticCurveTo(0.2, 0.13, -0.05, 0.13); hs.lineTo(-0.27, 0.1); hs.lineTo(-0.3, 0); hs.lineTo(-0.27, -0.1); hs.lineTo(-0.05, -0.13); hs.quadraticCurveTo(0.2, -0.13, 0.34, 0);
  const hg = new THREE.ExtrudeGeometry(hs, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 }); hg.rotateX(-Math.PI / 2);
  const hull = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: 0x6b3f20, roughness: 0.6 })); hull.castShadow = hull.receiveShadow = true; boat.add(hull);
  const deck = new THREE.Mesh(new THREE.ShapeGeometry(hs).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb98a55, roughness: 0.8 })); deck.position.y = 0.107; boat.add(deck);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.52, 6), new THREE.MeshStandardMaterial({ color: 0x4d2f18, roughness: 0.7 })); mast.position.set(0.0, 0.36, 0); mast.castShadow = true; boat.add(mast);
  const ss = new THREE.Shape(); ss.moveTo(0.02, 0); ss.lineTo(0.02, 0.44); ss.lineTo(0.27, 0.06); ss.closePath();
  const sail = new THREE.Mesh(new THREE.ShapeGeometry(ss), new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide })); sail.position.set(0, 0.16, 0.0); sail.castShadow = true; boat.add(sail);
  const ss2 = new THREE.Shape(); ss2.moveTo(-0.02, 0.04); ss2.lineTo(-0.02, 0.36); ss2.lineTo(-0.2, 0.06); ss2.closePath();
  const sail2 = new THREE.Mesh(new THREE.ShapeGeometry(ss2), new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide })); sail2.position.set(0, 0.16, 0); sail2.castShadow = true; boat.add(sail2);
  boat.position.set(Math.cos(tangent) * 0.74, 0.0, -Math.sin(tangent) * 0.74); boat.rotation.y = tangent;
  g.add(boat);
  return g;
}
