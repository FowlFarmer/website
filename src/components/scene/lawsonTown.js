import * as THREE from 'three';
import layout from './lawsonTown.json';
import { CLOTH_GLSL, createCrows, createSmoke, GUST_GLSL, windTime } from './wind.js';

// The town behind the shop: houses and scanned trees path-traced under the dusk sky, once, from
// where the camera stands (scripts/blender/render_town.py), then stood up here at their real
// distances. The camera only ever sways a little, so far off they pass for solid; what's near is modelled
// (solidThings.js). In one draw, unlit.
// In the store's metres: x across, `y` the distance back, as in the Blender scripts.
const EYE = { x: -3.6013, y: -49.9978, z: 3.0157 };

// What stands where: which tree, x, y, height, and whether it's turned about. In clumps, with
// gaps; the mountain's slope is left clear on the right.
const TREES = [
  // A wood's edge closing off the horizon.
  ['firA', -47, 214, 15], ['pineC', -53, 210, 14, true], ['pineA', -60, 216, 16], ['firB', -66, 212, 13], ['firC', -103, 214, 14], ['pineB', -110, 210, 16, true], ['firA', -117, 216, 15, true],
  ['pineA', -172, 214, 16], ['firA', -181, 210, 15], ['pineC', -190, 216, 14], ['firB', -247, 212, 15], ['pineB', -256, 214, 16], ['firA', -264, 210, 14, true],
  // Among the houses.
  ['bare', -33, 104, 9], ['bare', -44, 106, 10, true], ['pineB', -75, 104, 14], ['firA', -80, 108, 15.5], ['pineA', -86, 105, 13, true], ['bare', -127, 104, 10], ['firA', -148, 106, 14], ['pineC', -154, 104, 13],
  ['pineA', -52, 58, 13.2], ['pineC', -55.6, 60, 11.4, true], ['firB', -49, 61, 9.6], ['bare', -30.6, 56, 8.2, true], ['bare', -40, 57, 7.4], ['firA', -87, 58, 13], ['pineB', -82.5, 56, 11.5, true], ['firC', -113, 57, 12], ['pineA', -117.5, 59, 13.4, true],
  // In the gardens, before them.
  ['bare', -63.4, 31, 7.2], ['leafy', -66.6, 33, 5.2, true], ['bare', -39.4, 32, 6.4, true], ['leafy', -36, 30, 4.4], ['bare', -26.8, 34, 7.6], ['bare', -15.6, 35, 6.6, true],
  ['bare', -86, 32, 7, true], ['bare', -111, 31, 6.8], ['leafy', -116, 33, 5.6, true],
];
// A hedge gone ragged along the back of the lot, in what's left of it: the leafy tree's crown,
// its trunk sunk out of sight (the last number, how deep).
const HEDGE = [[-13, -24.5], [-52.6, -57.5], [-83.5, -90], [-104, -109], [-121, -129]];
HEDGE.forEach(([from, to], run) => {
  for (let x = from, i = run * 5; x > to; x -= 0.8 + ((i * 13) % 7) * 0.13, i += 1) {
    const tall = 4.2 + ((i * 29) % 11) * 0.14 + Math.sin(x * 0.31) * 0.5;
    TREES.push(['leafy', x, 17 + ((i * 5) % 4) * 1.1, tall, (i * 7) % 5 < 2, tall * 0.5]);
  }
});

// `solid`: the names of what's there as a real shape instead (solidThings.js).
export function createLawsonTown(atlas, solid = new Set()) {
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  // x from, x to, foot, top, distance back, where in the atlas, turned about, brightness.
  const stand = ({ y, window: [x0, x1, y0, y1], rect }) => {
    const off = y - EYE.y;
    return { x0: EYE.x + x0 * off, x1: EYE.x + x1 * off, z0: EYE.z + y0 * off, z1: EYE.z + y1 * off, y, rect, shade: 1 };
  };
  const cards = Object.entries(layout.layers).map(([name, layer]) => ({ ...stand(layer), name }));
  // The two drinks machines' fronts, a finger's breadth before the machines themselves.
  cards.push({ x0: -12.635, x1: -10.485, z0: 0.05, z1: 1.865, y: -4.80, rect: layout.machines, shade: 1 });
  TREES.forEach(([kind, x, y, tall, turned, sunk = 0], i) => {
    const { left, metres, rect } = layout.trees[kind];
    const size = tall / metres[1];
    const from = turned ? -left - metres[0] : left;
    cards.push({ x0: x + from * size, x1: x + (from + metres[0]) * size, z0: -sunk, z1: tall - sunk, y, rect, turned, sway: tall * 0.022, shade: (0.86 + ((i * 7) % 5) * 0.09) * (kind === 'leafy' ? 0.24 : 0.42) });
  });
  // What stands on the tarmac and along the road (scripts/blender/render_forecourt.py); the poles at
  // the back are among the houses.
    const near = [];
  Object.entries(layout.forecourt).filter(([name]) => !solid.has(name) && !solid.has(name.split('-')[0])).forEach(([name, card]) => (name.startsWith('back pole') ? cards : near).push(stand(card)));
  const group = new THREE.Group();
  // The town's behind the shop's glass, before anything else see-through; the rest in front of it.
  group.add(createCards(cards, atlas, 'Town', -1), createCards(near, atlas, 'Forecourt', 2), createWires());
  if (layout.flues?.length) group.add(createSmoke(layout.flues));
  group.add(createCrows());
  return group;
}

// The power line's wires, each from where one pole holds it to where the next does, hanging as it
// would. Never drawn thinner than a line that holds together on screen.
function createWires() {
  const eye = new THREE.Vector3(EYE.x, EYE.z, -EYE.y);
  const position = [];
  const sway = [];
  const strand = (at, r, steps, thinnest = 0.00024) => {
    let last = null;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const point = at(t);
      const away = point.clone().sub(eye);
      const far = away.length();
      if (far > 60 && thinnest < 0.0002) { last = null; continue; }
      const side = at(t + 0.4 / steps).sub(at(t - 0.4 / steps)).cross(away).setLength(THREE.MathUtils.clamp(r, far * thinnest, far * 0.00050));
      const edge = [point.clone().add(side), point.clone().sub(side)];
      if (last) [last[0], last[1], edge[0], edge[0], last[1], edge[1]].forEach((v, k) => { const s = [0, 0, 1, 1, 0, 1][k] ? t : (i - 1) / steps; position.push(v.x, v.y, v.z); sway.push(4 * s * (1 - s)); });
      last = edge;
    }
  };
  layout.wires.forEach(({ ends: [from, to], sag, r, lashed }) => {
    const start = new THREE.Vector3(from[0], from[2], -from[1]);
    const end = new THREE.Vector3(to[0], to[2], -to[1]);
    const at = (t) => { const p = start.clone().lerp(end, t); p.y -= sag * 4 * t * (1 - t); return p; };
    if (!lashed) { strand(at, r, 48); return; }
    // A steel wire, the cable under it, and the spiral that holds the one to the other.
    const under = (t, drop, across = 0) => { const p = at(t); p.y -= drop; p.x += across; return p; };
    strand(at, 0.004, 48);
    strand((t) => under(t, 0.055), r, 48);
    const turns = start.distanceTo(end) / 0.95;
    strand((t) => under(t, 0.030 + Math.cos(t * turns * Math.PI * 2) * 0.034, Math.sin(t * turns * Math.PI * 2) * 0.034), 0.0014, Math.round(turns * 14), 0.00013);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1));
  const material = new THREE.MeshBasicMaterial({ name: 'Wires', color: 0x17131f, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = windTime;
    shader.vertexShader = `attribute float aSway;\n${GUST_GLSL}\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      float blow = gust(position.x, 0.0);
      transformed += aSway * vec3(0.10 * blow, 0.05 * blow * sin(uWind * 2.1 + position.y * 1.7 + position.z * 0.3) + 0.03 * blow, 0.12 * blow);`);
  };
  const wires = new THREE.Mesh(geometry, material);
  wires.frustumCulled = false;
  return wires;
}

// The washing: real cloth, each piece a net of corners with its own colour and the light on it, how far it
// hangs below its line, and its own time (render_town.py, pack-lawson-town.mjs). It stands in the picture of
// the houses it hangs from.
function washing(name, y, add) {
  const held = layout.washing?.[name];
  if (!held) return;
  const bytes = Uint8Array.from(atob(held.data), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const { columns, rows } = layout.washing;
  const each = (columns + 1) * (rows + 1);
  const linear = (v) => { const c = v / 255; return 2 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); };
  for (let first = 0; first < bytes.length / 10; first += each) {
    const corners = Array.from({ length: each }, (_, i) => {
      const at = (first + i) * 10;
      return { x: view.getInt16(at, true) / 200, z: view.getInt16(at + 2, true) / 200, color: [linear(bytes[at + 4]), linear(bytes[at + 5]), linear(bytes[at + 6]), bytes[at + 7] / 255], hang: bytes[at + 8] / 255 * 1.4, own: bytes[at + 9] / 255 };
    });
    const faces = [];
    for (let r = 0; r < rows; r += 1) for (let c = 0; c < columns; c += 1) { const n = r * (columns + 1) + c; faces.push(n, n + 1, n + columns + 1, n + 1, n + columns + 2, n + columns + 1); }
    add(corners.map((c) => ({ ...c, y })), faces);
  }
}

// Pictures stood up in one draw, the furthest first.
function createCards(cards, atlas, name, renderOrder) {
  const [width, height] = layout.size;
  cards.sort((a, b) => b.y - a.y);
  const position = [];
  const uv = [];
  const color = [];
  const index = [];
  const wave = []; // cloth or picture, metres it hangs, its own time, metres its top sways
  cards.forEach(({ name: layer, x0, x1, z0, z1, y, rect, turned, shade, sway = 0 }, i) => {
    const first = position.length / 3;
    position.push(x0, z0, -y, x1, z0, -y, x1, z1, -y, x0, z1, -y);
    const [u0, u1] = [rect[0] + 0.5, rect[0] + rect[2] - 0.5].map((v) => v / width);
    const [v0, v1] = [rect[1] + rect[3] - 0.5, rect[1] + 0.5].map((v) => 1 - v / height);
    const [a, b] = turned ? [u1, u0] : [u0, u1];
    uv.push(a, v0, b, v0, b, v1, a, v1);
    // The atlas holds half the light (pack-lawson-town.mjs).
    for (let corner = 0; corner < 4; corner += 1) color.push(shade * 2, shade * 2, shade * 2, 1);
    for (let corner = 0; corner < 4; corner += 1) wave.push(0, 0, (i * 0.37) % 1, corner > 1 ? sway : 0);
    index.push(...[0, 1, 2, 0, 2, 3].map((corner) => first + corner));
    if (layer) washing(layer, y, (corners, faces) => {
      const from = position.length / 3;
      corners.forEach((c) => { position.push(c.x, c.z, -y); uv.push(0, 0); color.push(...c.color); wave.push(1, c.hang, c.own, 0); });
      index.push(...faces.map((n) => from + n));
    });
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
  geometry.setAttribute('aWave', new THREE.Float32BufferAttribute(wave, 4));
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({
    name, map: atlas, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.012, side: THREE.DoubleSide, forceSinglePass: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = windTime;
    shader.vertexShader = `attribute vec4 aWave;\nvarying vec4 vWave;\nvarying vec2 vStood;\n${GUST_GLSL}\n${CLOTH_GLSL}\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      vWave = aWave; vStood = position.xy;
      if (aWave.x > 0.5) {
        vec3 to = blown(position.x, aWave.y, aWave.z);
        transformed.xy += to.xy;
        vColor.rgb *= 1.0 + 0.22 * to.z;
      } else transformed.x += aWave.w * (gust(position.x, 0.0) + 0.35 * sin(uWind * 1.3 + aWave.z * 6.3));`);
    // A tree's twigs, stirred each on its own over the sway of the whole.
    shader.fragmentShader = `uniform float uWind;\nvarying vec4 vWave;\nvarying vec2 vStood;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `
      if (vWave.x < 0.5) {
        vec2 stir = vec2(sin(uWind * 2.6 + vStood.y * 1.9 + vStood.x * 0.8 + vWave.z * 6.3) + 0.6 * sin(uWind * 5.7 - vStood.x * 3.1 + vStood.y * 2.3), 0.5 * sin(uWind * 3.4 + vStood.x * 2.7));
        diffuseColor *= texture2D(map, vMapUv + stir * min(vWave.w * 10.0, 1.0) * 2.6 / vec2(${width.toFixed(1)}, ${height.toFixed(1)}));
      }`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = renderOrder;
  mesh.frustumCulled = false;
  return mesh;
}
