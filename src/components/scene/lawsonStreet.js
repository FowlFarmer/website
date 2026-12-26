import * as THREE from 'three';
import { prepareMaterials } from './modelPrep.js';
import { addLightAttribute, matteBakedMaterial, useBakedLight } from './bakedLight.js';
import { createLawsonTown } from './lawsonTown.js';
import { createSolidThings } from './solidThings.js';
import { windTime } from './wind.js';
import { REFLECTED_LAYER, createLotSurface } from './lotSurface.js';

// The Lawson, the street around it, its car park and the rider, all lit by the light baked into
// them (scripts/blender/bake_lawson_dusk.py). The model is in metres; the shop alone is this box of it.
const SHOP = new THREE.Box3(new THREE.Vector3(-9.574, 0, -5.2), new THREE.Vector3(9.49, 4.6, 6.89));
// The shop's width in the store group's own units, from before the model had a street, so the
// scene's saved poses keep their scale.
const SHOP_WIDTH = 0.98618;

// What each material gives off, in the dusk's exposure, by the start of its name.
const GLOWS = [
  ['Lightbox opal white', [2.5, 2.42, 2.2]],
  ['LAWSON cyan', [0.0, 0.125, 0.60]],
  ['Machine light', [2.6, 2.9, 3.3]],
];
// What shines: the rest is matte, or behind glass, and skips reflections altogether.
const SHINES = /^(Brushed|Bronze|Concrete roof|Warm porcelain|Lightbox|LAWSON|Golden|Entrance|Machine (white|red|dark)|Pole steel)/;
// Too small, or too hidden, to be missed in the wet ground.
const UNMIRRORED = /^(Tile joints|Black neoprene|Can |Small product|Roof waterproof|Fine magenta|Kerb|Wire)/;

function dressStore(root, anisotropy) {
  prepareMaterials(root, anisotropy);
  root.traverse((object) => {
    if (!object.isMesh) return;
    const { material } = object;
    const { name } = material;
    if (/^(Blue tinted|Frosted)/.test(name)) {
      // Alpha-blended glass: transmission would draw the whole store again every frame.
      const frosted = name.startsWith('Frosted');
      material.transmission = 0;
      material.transparent = true;
      material.depthWrite = false;
      material.roughness = frosted ? 0.6 : 0.05;
      material.color.set(frosted ? 0x9a9488 : 0x05070a);
      material.opacity = frosted ? 0.86 : 0.06;
      material.envMapIntensity = frosted ? 0.4 : 1.1;
      if (frosted) material.emissive.setRGB(0.40, 0.36, 0.30);
      object.renderOrder = 1;
      return;
    }
    if (!UNMIRRORED.test(name)) object.layers.enable(REFLECTED_LAYER);
    if (!object.geometry.getAttribute('_light')) addLightAttribute(object.geometry, null);
    const glow = GLOWS.find(([start]) => name.startsWith(start));
    if (!SHINES.test(name)) {
      if (name.startsWith('Kerb')) material.color.multiply(new THREE.Color(0.62, 0.57, 0.52));
      // Posters and banners let some of the shop's light through.
      const lift = /^(Printed|Photo reference)/.test(name) ? 0.15 : 0;
      object.material = matteBakedMaterial(material, { glow: glow?.[1], lift, fine: name === 'Wire' });
      material.dispose();
      return;
    }
    // Concrete is dull, however bright the sign beside it.
    if (name.startsWith('Concrete roof')) material.color.multiply(new THREE.Color(0.40, 0.33, 0.28));
    material.emissive?.setRGB(0, 0, 0);
    material.emissiveIntensity = 1;
    if (glow) material.emissive.setRGB(...glow[1]);
    if (name.startsWith('LAWSON reference')) {
      material.emissiveMap = material.map;
      material.emissive.setRGB(2.5, 2.42, 2.25);
    }
    // Lit from behind, the signs barely show the light that falls on them.
    if (/^(LAWSON|Lightbox)/.test(name)) material.color.multiplyScalar(0.03);
    useBakedLight(material, { reflect: name.startsWith('LAWSON') ? 0.3 : 1, deepen: name.startsWith('LAWSON reference'), tubes: /^(LAWSON|Lightbox)/.test(name) });
  });
}

// The bloom a lens puts round the lamps, drawn as a soft light over each: x, y, z, half its length,
// how far it spreads (metres), colour. Cheaper than a bloom pass over the whole screen.
const HALOS = [
  [0, 3.9, 6.4, 9.3, 3.4, [0.034, 0.048, 0.074]],
  [0, 2.0, 6.2, 8.4, 4.6, [0.030, 0.024, 0.017]],
  [-11.55, 1.4, 5.2, 0.9, 1.7, [0.050, 0.056, 0.066]],
];
function createHalos() {
  const group = new THREE.Group();
  HALOS.forEach(([x, y, z, half, spread, color]) => {
    const size = new THREE.Vector2(half + spread, spread);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 2, size.y * 2), new THREE.ShaderMaterial({
      uniforms: { uSize: { value: size }, uHalf: { value: half }, uColor: { value: new THREE.Color(...color) } },
      vertexShader: `uniform vec2 uSize; varying vec2 vAt;
        void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec2 uSize; uniform float uHalf; uniform vec3 uColor; varying vec2 vAt;
        void main() {
          float away = length(vec2(max(abs(vAt.x) - uHalf, 0.0), vAt.y)) / uSize.y;
          float glow = pow(max(1.0 - away, 0.0), 2.6);
          gl_FragColor = vec4(uColor * glow, 1.0);
          #include <colorspace_fragment>
          gl_FragColor.rgb *= glow;
          gl_FragColor.a = dot(gl_FragColor.rgb, vec3(1.0 / 3.0)); // what it hides, where it's kept as a picture
        }`,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }));
    halo.position.set(x, y, z);
    halo.renderOrder = 5;
    group.add(halo);
  });
  return group;
}

export function createLawsonStreet({ renderer, storeAsset, solidAsset, thingsAsset, riderAsset, riderLight, maps, anisotropy, reflections }) {
  const street = storeAsset.scene;
  const size = SHOP.getSize(new THREE.Vector3());
  const center = SHOP.getCenter(new THREE.Vector3());
  const metre = SHOP_WIDTH / size.x;
  const origin = new THREE.Vector3(-center.x * metre, 0, -center.z * metre);
  street.scale.setScalar(metre);
  street.position.copy(origin);
  dressStore(street, anisotropy);

  const lot = createLotSurface({ renderer, maps, metre, origin, reflections, anisotropy });
  const store = new THREE.Group();
  const halos = createHalos();
  halos.scale.setScalar(metre);
  halos.position.copy(origin);
  const solid = createSolidThings([solidAsset, thingsAsset], metre, origin, anisotropy);
  solid.group.traverse((object) => object.layers.enable(REFLECTED_LAYER));
  solid.group.scale.setScalar(metre);
  solid.group.position.copy(origin);
  const town = createLawsonTown(maps.town, solid.names);
  town.traverse((object) => object.layers.enable(REFLECTED_LAYER));
  town.scale.setScalar(metre);
  town.position.copy(origin);
  store.add(street, lot.mesh, halos, town, solid.group);
  // The shop's own bounds, in the store group's frame: what the page frames, and what's clicked.
  const shopBounds = SHOP.clone();
  shopBounds.min.multiplyScalar(metre).add(origin);
  shopBounds.max.multiplyScalar(metre).add(origin);

  const rider = riderAsset.scene;
  prepareMaterials(rider, anisotropy);
  rider.traverse((object) => {
    if (!object.isMesh) return;
    addLightAttribute(object.geometry, riderLight);
    useBakedLight(object.material, { reflect: 0.8, rim: [1.5, 1.05, 0.62] });
  });
  rider.traverse((object) => object.layers.enable(REFLECTED_LAYER));
  // How many CSS pixels up the screen the ground reaches at its lowest far edge, less a few: `camera` as aimed.
  const EDGE = [-180, 80].map((x) => new THREE.Vector3(x, 0, -55).multiplyScalar(metre).add(origin));
  const spot = new THREE.Vector3();
  const horizon = (camera, height) => {
    const rows = EDGE.map((at) => store.localToWorld(spot.copy(at)).project(camera).y);
    return Math.max(0, Math.floor((Math.min(...rows) * 0.5 + 0.5) * height) - 4);
  };
  return { store, rider, shopBounds, horizon, drawReflection: lot.drawReflection, setTime: (seconds) => { lot.setTime(seconds); windTime.value = seconds; }, dispose: lot.dispose };
}
