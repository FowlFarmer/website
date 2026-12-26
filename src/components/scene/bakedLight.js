import * as THREE from 'three';

// Light baked in Blender (scripts/blender/bake_lawson_dusk.py), a colour a vertex, in place of
// three.js lights: the store's lamps, their bounce, the dusk sky and every soft shadow, at no cost a
// frame. Stored as sqrt(x / (1 + x)) in the `_light` attribute (pack-lawson-dusk.mjs). The
// environment map still gives reflections, dimmed where no sky reaches (`reflect`);
// `deepen` gives a lit sign's print more contrast; `tubes` lets the lamps behind it show, uneven; `rim`, the
// colour of a light behind, catching the edges of what stands before it.
const REFLECTIONS = THREE.ShaderChunk.lights_fragment_maps
  .replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '');

const UNPACK = `
  vec3 stored = _light.rgb * _light.rgb;
  vBaked = stored / max(1.0 - stored, 0.004);`;

export function useBakedLight(material, { reflect = 1, deepen = false, tubes = false, rim = null } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uReflect = { value: reflect };
    shader.uniforms.uRim = { value: new THREE.Vector3(...(rim ?? [0, 0, 0])) };
    shader.vertexShader = `attribute vec4 _light;\nvarying vec3 vBaked;\nvarying vec3 vStand;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${UNPACK}\n  vStand = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = `varying vec3 vBaked;\nvarying vec3 vStand;\nuniform float uReflect;\nuniform vec3 uRim;\n${shader.fragmentShader}`
      .replace('#include <lights_fragment_maps>', `${REFLECTIONS}
        radiance *= uReflect;
        irradiance += vBaked * PI;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${deepen ? 'totalEmissiveRadiance *= totalEmissiveRadiance;' : ''}
        ${tubes ? 'vec2 sign = (vStand.xy - vec2(0.02, 6.468)) / 0.6725; float bay = sign.x < -1.8 ? fract((-3.25 - sign.x) / 1.8) : fract((sign.x + 0.4) / 1.8); if (sign.x > -3.25 && sign.x < -0.4) bay = 0.5; float side = smoothstep(0.0, 0.24, min(bay, 1.0 - bay)), rise = smoothstep(3.50, 3.72, sign.y) * (1.0 - smoothstep(4.06, 4.32, sign.y)); totalEmissiveRadiance *= mix(0.52, 1.0, side) * mix(0.50, 1.12, rise) * (0.95 + 0.07 * sin(sign.x * 0.9 + 1.0));' : ''}
        ${rim ? 'float turned = 1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0); turned = smoothstep(0.35, 1.0, turned); totalEmissiveRadiance += uRim * (0.03 + 0.6 * diffuseColor.rgb) * turned;' : ''}`);
  };
  material.customProgramCacheKey = () => `baked-light${deepen ? '-deep' : ''}${tubes ? '-tubes' : ''}${rim ? '-rim' : ''}`;
  return material;
}

// A matte surface needs nothing but its colour in that light: no reflections, far fewer steps a
// pixel. `glow` is light it gives off; `lift`, light that comes through it from behind; `fine`,
// for wires.
export function matteBakedMaterial({ name, color, map, side }, { glow = [0, 0, 0], lift = 0, fine = false } = {}) {
  const material = new THREE.MeshBasicMaterial({ name, color, map, side });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = { value: new THREE.Vector3(...glow) };
    shader.uniforms.uLift = { value: lift };
    shader.vertexShader = `attribute vec4 _light;\nvarying vec3 vBaked;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${UNPACK}`);
    shader.fragmentShader = `varying vec3 vBaked;\nuniform vec3 uGlow;\nuniform float uLift;\n${shader.fragmentShader}`
      .replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', 'vec3 outgoingLight = reflectedLight.indirectDiffuse * (vBaked + uLift) + uGlow;');
  };
  if (fine) {
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = (shader) => {
      compile(shader);
      // Never thinner than a pixel, or it breaks into dashes; see-through instead, to look as thin.
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed += normalize(normal) * max(length((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition) * 0.00034 / length(modelMatrix[0].xyz) - 0.010, 0.0);`);
    };
    material.transparent = true;
    material.opacity = 0.62;
  }
  material.customProgramCacheKey = () => `baked-light-matte${fine ? '-fine' : ''}`;
  return material;
}

// The same light for a mesh that ships without it: its colours from a file, a vertex each, or an
// even dusk if they don't match the mesh.
export function addLightAttribute(geometry, bytes) {
  const count = geometry.getAttribute('position').count;
  const matches = bytes?.byteLength === count * 4;
  if (!matches) console.warn('Baked light does not match its mesh; using an even one.');
  const values = matches ? new Uint8Array(bytes) : new Uint8Array(count * 4).fill(120);
  geometry.setAttribute('_light', new THREE.BufferAttribute(values, 4, true));
}
