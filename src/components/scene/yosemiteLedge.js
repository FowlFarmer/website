import * as THREE from 'three';

// The rock of the ledge he sits on. Its evening light is path-traced beforehand, bounces, his shadow
// and all (scripts/assets/build-ledge.py), so here it's only looked up. What can't be baked is laid on
// top: the glow of his tails on the rock about him, which follows them as they sway.
export const TAIL_LIGHTS = 6;

const vertexShader = `
  varying vec2 vUv;
  varying vec3 vPlace;
  void main() {
    vUv = uv;
    vec4 place = modelMatrix * vec4(position, 1.0);
    vPlace = place.xyz;
    gl_Position = projectionMatrix * viewMatrix * place;
  }`;

const fragmentShader = `
  uniform sampler2D lit;
  uniform sampler2D facing;
  uniform vec3 tailAt[${TAIL_LIGHTS}];
  uniform vec3 tailColor[${TAIL_LIGHTS}];
  varying vec2 vUv;
  varying vec3 vPlace;
  void main() {
    vec3 color = texture2D(lit, vUv, -0.5).rgb;
    // Out of the sun it's plum, as the mountains are (yosemiteBackdrop.js), not brown.
    float tone = dot(color, vec3(0.3, 0.6, 0.1));
    float shade = 1.0 - smoothstep(0.045, 0.16, tone);
    color = mix(color, color * 0.35 + tone * vec3(1.16, 0.86, 1.22) * 0.72, shade);
    vec3 normal = normalize(texture2D(facing, vUv).xyz * 2.0 - 1.0);
    vec3 toEye = normalize(cameraPosition - vPlace);
    // The rock's own grain, without the light that's baked into it: how much brighter this spot is
    // than those about it.
    float here = dot(color, vec3(0.3, 0.6, 0.1)), about = dot(texture2D(lit, vUv, 4.0).rgb, vec3(0.3, 0.6, 0.1));
    float grain = clamp(here / max(about, 0.02), 0.35, 1.9);
    // The slab he's on keeps it from the rock below.
    float above = smoothstep(-2.3, -1.25, vPlace.y);
    vec3 glow = vec3(0.0);
    for (int i = 0; i < ${TAIL_LIGHTS}; i++) {
      vec3 way = tailAt[i] - vPlace;
      float far = length(way);
      way /= far;
      float near = 1.0 - smoothstep(1.2, 4.2, far);
      // A long soft source: it wraps a little round the rock, and sheens off it at a low angle.
      float falls = max(dot(normal, way) * 0.95 + 0.05, 0.0) / (0.35 + far * far) * near;
      float sheen = pow(max(dot(normal, normalize(way + toEye)), 0.0), 18.0) * 0.55 / (0.35 + far * far) * near;
      glow += tailColor[i] * (falls * grain + sheen);
    }
    // Kept under the tails' bloom.
    gl_FragColor = vec4(min(color + glow * above, vec3(0.86)), 1.0);
    #include <colorspace_fragment>
  }`;

export function createYosemiteLedge({ lit, facing, anisotropy = 1 }) {
  lit.colorSpace = THREE.SRGBColorSpace;
  facing.colorSpace = THREE.NoColorSpace;
  [lit, facing].forEach((texture) => { texture.anisotropy = Math.min(anisotropy, 8); });
  return new THREE.ShaderMaterial({
    uniforms: {
      lit: { value: lit },
      facing: { value: facing },
      tailAt: { value: Array.from({ length: TAIL_LIGHTS }, () => new THREE.Vector3(0, -1000, 0)) },
      tailColor: { value: Array.from({ length: TAIL_LIGHTS }, () => new THREE.Vector3()) },
    },
    vertexShader,
    fragmentShader,
    toneMapped: false,
  });
}
