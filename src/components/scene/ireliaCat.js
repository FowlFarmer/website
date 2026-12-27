import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import HEAD from './ireliaHead.json';
import { KITSUNE_LAYER } from './sceneConfig.js';

// Irelia, the cat, low-poly with a photo of her own face wrapped on her head, A-posing behind a block of the
// cliff on the quests page and poking up over its top. On wide screens it's one low down at the right, and she
// only comes up near the end of the page; on phones, where the page's cards cover that by then, the big one
// beside him, all along. Hovering her makes her pop up and spin on the spot, never leaving the A-pose; a click
// opens her photos (IreliaCollage.jsx).
// Her head and texture come from scripts/assets/build-irelia-cat.py.
const TEXTURE_URL = '/irelia/cat.webp';
const TALL = 0.725; // metres, to the top of her ears
// Where she stands, in his scene's own metres. `edge`: (z) the back of the top of the block she's behind, whose
// height is looked up from `over` down.
const SPOTS = {
  wide: { x: 5.5, z: -14.66, edge: -14.5, over: -5.75 },
  phone: { x: 4.78, z: -10.75, edge: -10.15, over: -1 },
};
const DOWN = 1.12; // the same, before she comes up
const HIDDEN = 0.33; // how much of her is below it, as a share of her height
const POP = 0.4; // how far she pops up, likewise
const SLOP = 0.22; // metres round her that count as her, as she's small
const FACING = -0.16; // radians round from straight out of the scene, towards the camera
const TILT = -0.17; // her head's, radians
const SPIN = 7.5; // radians a second, hovered
// A hop with a little overshoot: a spring's stiffness and damping.
const SPRING = { stiffness: 190, damping: 12 };

// Where her fur is in the texture (her face is to its left).
const FUR = { left: 0.68, right: 0.99 };

// Flat facets with the texture on them.
function facets(position, uv) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

// A furry tube through `rings` ([x, y, z, half its width, half its depth]), each square to the way it runs.
// `from`, `to`: the part of the fur it wears, up the texture.
function loft(rings, sides, from = 0, to = 1) {
  const points = rings.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const turned = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const position = [];
  const uv = [];
  const corner = (i, k) => {
    const [, , , wide, deep] = rings[i];
    const way = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
    turned.setFromUnitVectors(up, way);
    const angle = ((k + 0.5) / sides) * Math.PI * 2;
    return new THREE.Vector3(Math.sin(angle) * wide, 0, Math.cos(angle) * deep).applyQuaternion(turned).add(points[i]);
  };
  // Mirrored half way round, so the fur meets itself.
  const across = (k) => THREE.MathUtils.lerp(FUR.left, FUR.right, Math.abs(((k / sides) * 2) % 2 - 1));
  const along = (i) => THREE.MathUtils.lerp(from, to, i / (rings.length - 1));
  const add = (at, u, v) => { position.push(at.x, at.y, at.z); uv.push(u, v); };
  for (let i = 0; i + 1 < rings.length; i += 1) {
    for (let k = 0; k < sides; k += 1) {
      [[i, k], [i, k + 1], [i + 1, k + 1], [i, k], [i + 1, k + 1], [i + 1, k]].forEach(([a, b]) => add(corner(a, b), across(b), along(a)));
    }
  }
  for (let k = 0; k < sides; k += 1) {
    const last = rings.length - 1;
    [[0, null], [0, k + 1], [0, k], [last, null], [last, k], [last, k + 1]].forEach(([a, b]) => add(b === null ? points[a] : corner(a, b), across(b ?? k), along(a)));
  }
  return facets(position, uv);
}

const both = (make) => [-1, 1].map(make);
// She's a unit tall, stood up on her hind legs at the origin, facing +z.
const NECK = new THREE.Vector3(0, 0.62, 0.01);
const TAIL = new THREE.Vector3(0.03, 0.24, -0.09);
const HEAD_WIDE = 0.45;

const bodyParts = () => [
  loft([[0, 0.15, 0, 0.085, 0.075], [0, 0.22, 0, 0.128, 0.115], [0, 0.34, 0.005, 0.132, 0.12], [0, 0.48, 0, 0.112, 0.095], [0, 0.6, 0, 0.09, 0.075], [0, 0.68, 0, 0.06, 0.055]], 8, 0.02, 0.98),
  ...both((s) => loft([[s * 0.075, 0.23, 0, 0.062, 0.066], [s * 0.078, 0.11, 0, 0.046, 0.048], [s * 0.08, 0.03, 0, 0.04, 0.042]], 6, 0.15, 0.6)),
  ...both((s) => loft([[s * 0.082, 0, 0.03, 0.048, 0.08], [s * 0.081, 0.055, 0.02, 0.038, 0.055]], 6, 0.6, 0.7)), // feet
  // Her arms, out and down.
  ...both((s) => loft([[s * 0.05, 0.575, 0, 0.054, 0.054], [s * 0.15, 0.485, 0, 0.043, 0.045], [s * 0.262, 0.373, 0, 0.037, 0.039], [s * 0.29, 0.345, 0, 0.05, 0.05], [s * 0.33, 0.305, 0, 0.032, 0.034]], 6, 0.1, 0.9)),
];
const tailPart = () => loft([[0, 0, 0, 0.03, 0.03], [0.09, -0.03, -0.09, 0.03, 0.03], [0.2, 0.03, -0.13, 0.028, 0.028], [0.26, 0.15, -0.12, 0.025, 0.025], [0.24, 0.26, -0.1, 0.012, 0.012]], 6, 0.05, 0.95);

// Her, unplaced: `pose` sets her for a moment. `hop`: 0 sitting, 1 up.
export function buildIrelia(picture) {
  picture.colorSpace = THREE.SRGBColorSpace;
  const cat = new THREE.Group();
  // Partly its own light: the photo is already shaded, and the low sun alone would black out half her face.
  const material = new THREE.MeshLambertMaterial({
    map: picture, color: new THREE.Color(0.62, 0.66, 0.74), emissive: new THREE.Color(0.34, 0.31, 0.31), emissiveMap: picture, side: THREE.DoubleSide, fog: false, toneMapped: false,
  });
  const part = (geometry, pivot = new THREE.Vector3()) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(pivot);
    cat.add(mesh);
    return mesh;
  };
  const body = part(mergeGeometries(bodyParts()));
  const tail = part(tailPart(), TAIL);
  // (Her chin is on her neck.)
  const head = part(facets(HEAD.position, HEAD.uv).translate(0, 0.37, 0.12).scale(HEAD_WIDE, HEAD_WIDE, HEAD_WIDE), NECK);
  // She holds the A-pose, and holds it hard: only her tail and the odd twitch of her head give her away.
  const pose = (time, hop = 0) => {
    body.scale.set(1 - hop * 0.05, 1 + Math.sin(time * 1.9) * 0.006 + hop * 0.05, 1);
    head.position.y = NECK.y + hop * 0.03;
    head.rotation.set(0, 0, TILT * (Math.sin(time * 0.37) > 0.9 ? -1 : 1));
    tail.rotation.set(0, Math.sin(time * 1.3) * 0.16, Math.sin(time * 1.3 + 1) * 0.1);
  };
  pose(0);
  return { cat, pose, dispose: () => { cat.traverse((object) => object.geometry?.dispose()); material.dispose(); picture.dispose(); } };
}

// `compile`: compiles an object for the buffer she's drawn into.
export async function createIreliaCat({ renderer, kitsune, compile, phone = false, still = false }) {
  const spot = phone ? SPOTS.phone : SPOTS.wide;
  const picture = await new THREE.TextureLoader().loadAsync(TEXTURE_URL);
  picture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
  const { cat, pose, dispose } = buildIrelia(picture);
  cat.name = 'Irelia';
  const rock = [];
  kitsune.root.traverse((object) => { if (object.isMesh && object.material.uniforms?.tailAt) rock.push(object); });
  const ray = new THREE.Raycaster();
  ray.layers.set(KITSUNE_LAYER);

  ray.set(new THREE.Vector3(spot.x, spot.over, spot.edge), new THREE.Vector3(0, -1, 0));
  const [ground] = ray.intersectObjects(rock, false);
  if (!ground) throw new Error('No rock for Irelia to hide behind.');
  const top = ground.point.y;
  cat.position.set(spot.x, top, spot.z);
  cat.scale.setScalar(TALL);

  let sunk = DOWN; // how much of her is below the block's top now
  let speed = 0;
  let turned = 0;
  let hovered = false;
  let warming = false;
  // `out`: whether she's to be up at all.
  const update = (seconds, time, out) => {
    const goal = !out ? DOWN : hovered ? HIDDEN - POP : HIDDEN;
    if (still) sunk = goal;
    else {
      // In small steps: a slow frame would throw the spring.
      for (let left = Math.min(seconds, 0.05); left > 0; left -= 0.008) {
        const step = Math.min(left, 0.008);
        speed += ((goal - sunk) * SPRING.stiffness - speed * SPRING.damping) * step;
        sunk += speed * step;
      }
      // Round and round, and on to the front again once left alone.
      const round = Math.PI * 2;
      if (hovered) turned = (turned + SPIN * Math.min(seconds, 0.05)) % round;
      else if (turned) turned = turned + SPIN * Math.min(seconds, 0.05) >= round ? 0 : turned + SPIN * Math.min(seconds, 0.05);
    }
    cat.visible = warming || sunk < DOWN - 0.02;
    if (!cat.visible) return;
    pose(still ? 0 : time, Math.max((HIDDEN - sunk) / POP, 0));
    cat.position.y = top - sunk * TALL;
    cat.rotation.y = FACING + turned;
  };

  // Whether a point on his view (-1 to 1 each way) is on her, or near enough, and not on rock before her.
  const at = new THREE.Vector2();
  const box = new THREE.Box3();
  const met = new THREE.Vector3();
  const hits = (x, y) => {
    if (!cat.visible) return false;
    ray.setFromCamera(at.set(x, y), kitsune.camera);
    // The same box whichever way she's spun, or she'd slip out from under the pointer.
    box.min.set(spot.x - TALL * 0.38 - SLOP, top - TALL * HIDDEN, spot.z - TALL * 0.3);
    box.max.set(spot.x + TALL * 0.38 + SLOP, top + TALL * (1 - HIDDEN + POP) + SLOP, spot.z + TALL * 0.3);
    if (!ray.ray.intersectBox(box, met)) return false;
    ray.far = met.distanceTo(ray.ray.origin);
    const hidden = ray.intersectObjects(rock, false).length > 0;
    ray.far = Infinity;
    return !hidden;
  };

  const group = new THREE.Group().add(cat);
  group.traverse((object) => object.layers.set(KITSUNE_LAYER));
  update(0, 0, false);
  cat.visible = true; // to compile
  renderer.initTexture(picture);
  await compile(group);
  cat.visible = false;
  kitsune.root.add(group);
  return {
    group, box, update, hits,
    setHovered: (on) => { hovered = on; },
    // Drawn even while she's down behind the rock, so that it's not first done as she comes up.
    setWarming: (on) => { warming = on; },
    dispose: () => { group.removeFromParent(); dispose(); },
  };
}
