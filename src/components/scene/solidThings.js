import * as THREE from 'three';
import { matteBakedMaterial, useBakedLight } from './bakedLight.js';

// The cars and whatever else stands near enough to be seen round: real shapes, from
// scripts/blender/render_forecourt.py (`solid:`) by way of scripts/assets/pack-solid.mjs. Each corner holds
// its surface's own colour and the soft light baked onto it; what changes as the view sways, the shine and
// the sky in it, is worked out here. A mesh to each kind of surface, named `<thing> <kind>`.
const own = (material, geometry) => {
  geometry.setAttribute('color', geometry.getAttribute('_own'));
  material.vertexColors = true;
  // Its colour's stored as a screen's: undone.
  const { onBeforeCompile, customProgramCacheKey } = material;
  material.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n  vColor.rgb = pow(vColor.rgb, vec3(2.2));');
  };
  material.customProgramCacheKey = () => `own-${customProgramCacheKey.call(material)}`;
  return material;
};
// The shop's lit windows, seen in what's polished: where a reflected ray meets its front, in the store's metres.
const GLOW = { value: new THREE.Vector4() }; // the shop's place in the world: x, z of its front, floor, a metre
const mirrorShop = (material, clear) => {
  const { onBeforeCompile, customProgramCacheKey } = material;
  material.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(material, shader, renderer);
    shader.uniforms.uShop = GLOW;
    shader.fragmentShader = `uniform vec4 uShop;
      vec3 shopIn(vec3 at, vec3 way) {
        if (way.z > -0.02) return vec3(0.0);
        float far = (uShop.y - at.z) / way.z;
        vec3 p = (at + way * far - vec3(uShop.x, uShop.z, uShop.y)) / uShop.w;
        float inside = smoothstep(9.4, 8.7, abs(p.x)) * smoothstep(0.3, 0.6, p.y) * smoothstep(3.4, 3.1, p.y);
        float post = smoothstep(0.03, 0.09, abs(fract(p.x / 1.8) - 0.5) * 1.8);
        float sign = smoothstep(9.6, 9.2, abs(p.x)) * smoothstep(3.45, 3.6, p.y) * smoothstep(4.4, 4.2, p.y);
        return step(0.0, far) * (vec3(1.5, 1.12, 0.66) * inside * post + vec3(1.5, 1.7, 2.0) * sign);
      }
      ${shader.fragmentShader}`.replace('#include <opaque_fragment>', `{
        vec3 look = normalize(vStand - cameraPosition);
        vec3 out_ = inverseTransformDirection(normal, viewMatrix);
        vec3 back = reflect(look, out_);
        float edge = 0.04 + 0.96 * pow(1.0 - clamp(-dot(look, out_), 0.0, 1.0), 5.0);
        vec3 shine = shopIn(vStand, back) * edge * ${clear.toFixed(2)};
        // Lamps' covers, lower than any window, are clear.
        diffuseColor.a *= mix(0.12, 1.0, smoothstep(0.95, 1.03, (vStand.y - uShop.z) / uShop.w));
        outgoingLight += shine;
        diffuseColor.a = max(diffuseColor.a, min(1.0, dot(shine, vec3(0.6))));
      }
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `shop-${clear}-${customProgramCacheKey.call(material)}`;
  return material;
};
const KINDS = {
  matte: (geometry) => own(matteBakedMaterial({ name: 'matte', color: new THREE.Color(1, 1, 1), map: null, side: THREE.FrontSide }), geometry),
  plate: (geometry) => own(matteBakedMaterial({ name: 'matte', color: new THREE.Color(1, 1, 1), map: null, side: THREE.FrontSide }), geometry),
  // Clear over colour: the colour dull, the clear over it a mirror at a slant.
  paint: (geometry) => mirrorShop(own(useBakedLight(new THREE.MeshPhysicalMaterial({ roughness: 0.36, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.05 }), { reflect: 1.5 }), geometry), 1),
  chrome: (geometry) => own(useBakedLight(new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 1 }), { reflect: 1.7 }), geometry),
  glass: () => mirrorShop(useBakedLight(new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.72, depthWrite: false, envMapIntensity: 1.8 }), { reflect: 1 }), 1),
};

// Those whose surfaces are pictures (scripts/assets/pack-models.mjs): the light they give off, already worked
// out. What moves with the view is added: the shine on paint, and glass.
const standing = (material) => {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec3 vStand;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vStand = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `varying vec3 vStand;\n${shader.fragmentShader}`;
  };
  material.customProgramCacheKey = () => 'standing';
  return material;
};
const LIGHT = 2; // the pictures hold half of it
const PICTURED = {
  plain: (map) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(LIGHT, LIGHT, LIGHT) }),
  sheer: (map) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(LIGHT, LIGHT, LIGHT), transparent: true, depthWrite: false, alphaTest: 0.02, side: THREE.DoubleSide, forceSinglePass: true }),
  paint: (map) => mirrorShop(standing(new THREE.MeshPhysicalMaterial({ color: 0x000000, emissiveMap: map, emissive: new THREE.Color(LIGHT, LIGHT, LIGHT), roughness: 1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 })), 1),
  glass: () => mirrorShop(standing(new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.72, depthWrite: false, envMapIntensity: 1.8 })), 1),
};

// `metre`, `origin`: the store's measure and place, in the page's own.
export function createSolidThings(assets, metre, origin, anisotropy = 4) {
  GLOW.value.set(origin.x, origin.z + 5.05 * metre, origin.y, metre);
  const names = new Set();
  const group = new THREE.Group();
  assets.forEach((asset) => asset && group.add(asset.scene));
  group.traverse((object) => {
    if (!object.isMesh) return;
    // By its name: the materials it came with are all alike, and packed as one.
    const name = object.parent?.name && /[ _]/.test(object.parent.name) ? object.parent.name : object.name;
    const [thing, kind] = name.split(/[ _]/);
    const { geometry } = object;
    const named = [object.userData.name, object.parent?.userData.name].find((name) => name?.includes('|'));
    if (named) {
      const [thing, kind] = named.split('|');
      const { map } = object.material;
      if (map) map.anisotropy = anisotropy;
      object.material.dispose();
      object.material = PICTURED[kind](map);
      object.material.name = `Thing ${kind}`;
      if (kind === 'glass' || kind === 'sheer') object.renderOrder = 3;
      names.add(thing);
      return;
    }
    if (geometry.getAttribute('_light') === undefined) return;
    object.material.dispose();
    object.material = (KINDS[kind] ?? KINDS.matte)(geometry);
    object.material.name = `Solid ${kind}`;
    if (kind === 'glass') object.renderOrder = 3;
    names.add(thing);
  });
  return { group, names };
}
