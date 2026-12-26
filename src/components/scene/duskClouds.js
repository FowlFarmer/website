import * as THREE from 'three';
import { createLowCloud } from './lowCloud.js';
import { into, skyPass } from './skyPanorama.js';

// The cloud that lies about the mountain (lowCloud.js), and the block of noise it's made of. Those above are a
// photograph (duskPhoto.js).
const NOISE = 96;

// One slice of a repeating block of noise. Red, green: Worley cells, coarse and fine. Blue: soft
// noise. Alpha: soft noise again, elsewhere.
const noiseShader = `
  precision highp float;
  uniform float slice;
  varying vec2 vUv;
  vec3 hash(vec3 p, float period) {
    uvec3 q = uvec3(ivec3(mod(p, period))) * uvec3(1597334673u, 3812015801u, 2798796415u);
    uint n = q.x ^ q.y ^ q.z;
    return vec3(uvec3(n * 1597334673u, n * 3812015801u, n * 2798796415u)) / 4294967295.0;
  }
  float worley(vec3 p, float period) {
    p *= period;
    vec3 cell = floor(p), at = p - cell;
    float near = 1.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 o = vec3(x, y, z);
      vec3 d = o + hash(cell + o, period) - at;
      near = min(near, dot(d, d));
    }
    return 1.0 - sqrt(near);
  }
  float gradient(vec3 p, float period) {
    p *= period;
    vec3 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    #define G(o) dot(hash(i + o, period) * 2.0 - 1.0, f - o)
    return mix(mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y),
               mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z);
  }
  float soft(vec3 p) {
    float sum = 0.0, much = 0.55, period = 4.0;
    for (int i = 0; i < 5; i++) { sum += gradient(p, period) * much; much *= 0.55; period *= 2.0; }
    return clamp(sum + 0.5, 0.0, 1.0);
  }
  void main() {
    vec3 p = vec3(vUv, slice);
    gl_FragColor = vec4(worley(p, 5.0) * 0.6 + worley(p, 10.0) * 0.27 + worley(p, 20.0) * 0.13, worley(p, 9.0) * 0.6 + worley(p, 18.0) * 0.27 + worley(p, 36.0) * 0.13, soft(p), soft(p + 0.37));
  }`;

export function createDuskClouds({ small = false } = {}) {
  const block = new THREE.WebGL3DRenderTarget(NOISE, NOISE, NOISE, { depthBuffer: false });
  Object.assign(block.texture, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping });
  const slice = skyPass(noiseShader, { slice: { value: 0 } });
  const low = createLowCloud({ block: block.texture, small });
  const show = { value: 0 };
  low.uniforms.uLowShow = show;
  let ready = false;
  let last = null;
  const pause = () => new Promise((resolve) => { window.setTimeout(resolve, 4); });

  return {
    low,
    // The noise and each layer's first panorama, a share at a time so the page stays responsive.
    prepare: async (renderer, stopped = () => false) => {
      // Compiled as they'll be drawn: into a target, not the screen.
      const programs = new THREE.Scene();
      const plane = new THREE.PlaneGeometry(2, 2);
      [slice, low.march].forEach((quad) => programs.add(new THREE.Mesh(plane, quad.material)));
      const target = renderer.getRenderTarget();
      renderer.setRenderTarget(block);
      const compiled = renderer.compileAsync(programs, new THREE.PerspectiveCamera());
      renderer.setRenderTarget(target);
      await compiled;
      plane.dispose();
      for (let made = 0; made < NOISE && !stopped();) {
        into(renderer, () => {
          for (let i = 0; i < 16 && made < NOISE; i += 1, made += 1) {
            slice.material.uniforms.slice.value = (made + 0.5) / NOISE;
            renderer.setRenderTarget(block, made);
            slice.render(renderer);
          }
        });
        await pause();
      }
      await low.prepare(renderer, pause, stopped);
      if (stopped()) return;
      ready = true;
      // In time for the page's opening, there from the start; late, they fade in.
      if (last === null) show.value = 1;
    },
    // Once a frame: `time` in seconds (stopped, so do the clouds: each keeps its own clock).
    update: (renderer, time) => {
      const step = last === null ? 0 : Math.min(Math.max(time - last, 0), 0.1);
      last = time;
      low.uniforms.uLowTime.value = time;
      if (!ready) return;
      // Nothing's moving (reduced motion): no fade either.
      if (!step) { show.value = 1; return; }
      show.value = Math.min(1, show.value + step / 2.5);
      low.update(renderer, step);
    },
    see: low.see,
    dispose: () => {
      block.dispose();
      low.dispose();
      slice.material.dispose();
      slice.dispose();
    },
  };
}
