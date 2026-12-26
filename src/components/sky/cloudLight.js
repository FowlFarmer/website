import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// The light in a sky, worked out once and asked by everything in it. A block of points stands over the
// land, through the whole depth of its clouds; each holds how much cloud lies between it and the sun.
// Otherwise every step along every ray through the clouds has to go looking for the sun by itself, which
// is most of what clouds cost, and can't afford to look far. From the same clouds comes a map of how
// thick they stand over each spot of ground, for the shade on the land and the rays in the air. So sky,
// air and ground can never disagree.
//
// It's finest about the viewer, coarser far off, and is drawn a slice at a time.
export const LIGHT = { across: 192, tall: 24, reach: 95000, bend: 0.6 };
const { across, tall, reach, bend } = LIGHT;

// Wants a sampler3D `sunBlock`, a sampler2D `shadeMap`, and `lightAge`: seconds since they were drawn.
export const LIGHT_GLSL = `
  uniform sampler3D sunBlock;
  uniform sampler2D shadeMap;
  uniform float lightAge;
  vec2 lightSpot(vec2 ground) {
    vec2 far = ground / ${reach.toFixed(1)};
    return 0.5 + 0.5 * sign(far) * pow(min(abs(far), 1.0), vec2(${bend.toFixed(2)}));
  }
  // How much cloud is between a place and the sun, once the first \`near\` metres of it are left out.
  // \`h\`: its height through the clouds' whole depth, 0 to 1.
  float cloudToSun(vec2 ground, float h, vec2 wind) {
    return texture(sunBlock, vec3(lightSpot(ground - wind * lightAge), h)).r;
  }
  // How much stands over a spot of ground, 0 to about 1.
  float cloudOver(vec2 ground, vec2 wind) { return texture2D(shadeMap, lightSpot(ground - wind * lightAge)).r; }`;

// `sunward(place, height)`: how much cloud there is from `near` metres off, on to the sun: far enough to
// see past whole banks, in steps that lengthen.
const glsl = (value) => (typeof value === 'number' ? value.toFixed(5) : value);
export const sunwardGLSL = ({ near, dense }) => `
  float sunward(vec3 from, float height) {
    float deep = 0.0, t = ${near.toFixed(1)}, stride = 170.0;
    for (int k = 0; k < 15; k++) {
      float at = t + stride * 0.5, up = height + toSun.y * at + at * at / 12742000.0;
      if (up > HIGH) break;
      vec3 s = from + toSun * at;
      deep += banks(s, up, k < 3) * stride;
      t += stride;
      stride *= 1.34;
    }
    return deep * ${glsl(dense)};
  }`;

const vertexShader = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// `field`: the clouds' GLSL, with `float banks(vec3 place, float height, bool fine)`, LOW and HIGH; it's
// asked for a place about the viewer at the uniform `time`. `overhead`: whether the map of shade is wanted. `uniforms`: what that needs. `near`: how many
// metres towards the sun are left out, for whoever asks to look at closely. `dense`: a metre of the
// thickest, as a number or as GLSL.
export function createCloudLight({ field, uniforms, near, dense, overhead = true }) {
  const block = new THREE.WebGL3DRenderTarget(across, across, tall, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false });
  Object.assign(block.texture, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const shade = new THREE.WebGLRenderTarget(384, 384, { type: THREE.HalfFloatType, depthBuffer: false });
  const pass = (body, more, given = '') => new FullScreenQuad(new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: `
      precision highp float;
      precision highp sampler3D;
      varying vec2 vUv;
      uniform float slice;
      ${field}
      ${given}
      vec2 groundAt(vec2 spot) { vec2 s = spot * 2.0 - 1.0; return sign(s) * pow(abs(s), vec2(${(1 / bend).toFixed(5)})) * ${reach.toFixed(1)}; }
      void main() { ${body} }`,
    uniforms: { ...uniforms, ...more }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
  }));
  const sunward = pass(`
    float height = mix(LOW, HIGH, slice);
    vec2 ground = groundAt(vUv);
    gl_FragColor = vec4(min(sunward(vec3(ground.x, height, ground.y), height), 60.0), 0.0, 0.0, 1.0);`, { slice: { value: 0 } }, sunwardGLSL({ near, dense }));
  const over = pass(`
    vec2 ground = groundAt(vUv);
    float sum = 0.0;
    for (int k = 0; k < 14; k++) {
      float height = mix(LOW, HIGH, (float(k) + 0.5) / 14.0);
      sum += banks(vec3(ground.x, height, ground.y), height, false);
    }
    gl_FragColor = vec4(1.0 - exp(-sum * (HIGH - LOW) / 14.0 * ${glsl(dense)} * 0.45), 0.0, 0.0, 1.0);`, {});
  const result = { sunBlock: { value: block.texture }, shadeMap: { value: shade.texture }, lightAge: { value: 0 } };
  const slices = tall + (overhead ? 1 : 0);
  let made = 0;
  return {
    uniforms: result,
    passes: overhead ? [sunward, over] : [sunward],
    target: block,
    slices,
    // Starts afresh for the moment in \`time\`.
    begin: () => { made = 0; },
    // Draws some more of it. True once it's whole.
    draw: (renderer, count) => {
      const target = renderer.getRenderTarget(), { autoClear } = renderer;
      renderer.autoClear = false;
      for (let i = 0; i < count && made < slices; i += 1, made += 1) {
        if (made < tall) {
          sunward.material.uniforms.slice.value = (made + 0.5) / tall;
          renderer.setRenderTarget(block, made);
          sunward.render(renderer);
        } else {
          renderer.setRenderTarget(shade);
          over.render(renderer);
        }
      }
      renderer.setRenderTarget(target);
      renderer.autoClear = autoClear;
      return made >= slices;
    },
    dispose: () => {
      block.dispose();
      shade.dispose();
      [sunward, over].forEach((quad) => { quad.material.dispose(); quad.dispose(); });
    },
  };
}
