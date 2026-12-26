import * as THREE from 'three';
import { createLowCloud } from './lowCloud.js';
import { NOISE_GLSL, noiseUniform } from './noiseTile.js';
import { PANORAMA_GLSL, TATTERS_GLSL, createPanorama, into, skyPass } from './skyPanorama.js';

// The home sky's clouds: a thin broken sheet of them five kilometres up, with real thickness, lit
// from low on the right, torn by the wind and always changing. Where they lie is taken from a
// photographed sky (duskSky.js); their substance is noise in three dimensions.
// Each layer is drawn as skyPanorama.js explains. This is the middle one, over the low sheet that the
// mountain stands in (lowCloud.js) and under the high ice.
const NOISE = 96;
const PERIOD = 4.5;
const WIND = new THREE.Vector2(52, 10); // metres a second, brisker than life
const HIGH_WIND = new THREE.Vector2(84, -6); // of the ice above, on its own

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

const PLACE = `
  const float EARTH = 6371000.0, HEIGHT = 5000.0;
  // How far along a ray a height is reached, over a round Earth.
  float reachOf(vec3 d, float height) { float b = EARTH * d.y; return sqrt(b * b + 2.0 * EARTH * height + height * height) - b; }
  ${PANORAMA_GLSL}`;

const cloudShader = (steps) => `
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D noise;
  uniform sampler2D guide;
  uniform float time;
  uniform vec2 wind;
  varying vec2 vUv;
  ${PLACE}
  const vec3 SUN = vec3(0.852, 0.105, -0.512);
  const float THICK = 1150.0;

  // How much cloud the photographed sky has over a place: its dark banks, as broad masses, and a
  // little for its pale ones.
  float guideAt(vec2 ground) {
    vec3 d = normalize(vec3(ground.x, HEIGHT, ground.y));
    vec2 at = vec2(0.385 + atan(d.x, -d.z) * 0.40, clamp(0.022 + asin(d.y) * 1.02, 0.004, 0.995));
    vec3 broad = textureLod(guide, at, 3.6).rgb, close = textureLod(guide, at, 1.6).rgb;
    float a = dot(broad / max(1.0 - broad, 0.02), vec3(0.3, 0.5, 0.2)), b = dot(close / max(1.0 - close, 0.02), vec3(0.3, 0.5, 0.2));
    return smoothstep(1.13, 0.84, a) * 0.66 + smoothstep(1.04, 0.62, b) * 0.36 + 0.16 * smoothstep(1.05, 1.45, b);
  }
  // It goes with the wind like all the rest. So as never to run out, there are two of it, half a
  // cycle apart, each back at its start while the other shows: which is how banks slowly change.
  const float CYCLE = 320.0;
  float cover(vec2 ground) {
    float a = fract(time / CYCLE), b = fract(time / CYCLE + 0.5);
    return mix(guideAt(ground - wind * CYCLE * (b - 0.5)), guideAt(ground - wind * CYCLE * (a - 0.5)), 1.0 - abs(a * 2.0 - 1.0));
  }
  float cloud(vec3 p, float h, float much, bool fine) {
    vec3 q = vec3(p.x - wind.x * time, p.y * 1.4, p.z - wind.y * time);
    // The sheet breaks into rolls lying across the wind, then into tufts.
    // Besides blowing along, each size of it turns over at its own pace, the small ones fastest: the
    // noise is climbed through, so banks swell and dissolve and their edges boil.
    vec3 rise = vec3(0.0, time, 0.0);
    vec3 bend = q + (texture(noise, (q + rise * 14.0) / 21000.0).bab - 0.5) * 3000.0;
    float rolls = texture(noise, (bend + rise * 19.0) / vec3(12500.0, 14000.0, 23000.0)).b - 0.5;
    float tufts = (texture(noise, (bend - rise * 24.0) / vec3(3300.0, 5200.0, 5600.0) + 0.4).a - 0.5) * 1.5 + (texture(noise, bend / 6400.0 + 0.4).r - 0.52) * 0.22;
    float body = much * 1.15 - 0.13 + rolls * 1.25 + tufts * 0.75;
    // Flat-ish underneath, ragged on top.
    body -= 0.70 * smoothstep(0.25, 1.0, h) + 0.75 * (1.0 - smoothstep(0.0, 0.16, h));
    if (body < -0.34) return 0.0;
    if (fine) {
      // Torn at the edges by ever smaller eddies: as tall as they're wide, and longer away from us,
      // since seen from this far below, their length is mostly foreshortened away.
      vec3 e = q + vec3(time * 6.0, -time * 9.0, time * 3.0);
      float torn = (texture(noise, e / vec3(2500.0, 3100.0, 4600.0)).a - 0.5) * 0.85 + (texture(noise, e / vec3(920.0, 1200.0, 1900.0) + 0.2).b - 0.5) * 0.52 + (texture(noise, e / vec3(430.0, 600.0, 1000.0) + 0.6).a - 0.5) * 0.40;
      body += torn * (1.15 - 0.6 * smoothstep(0.0, 0.6, body));
    }
    // No skin and no plateau: it thickens all the way in, unevenly, so edges melt into the sky and
    // the middle keeps its folds.
    body = max(body, 0.0);
    float folds = texture(noise, (q + rise * 9.0) / vec3(3500.0, 3900.0, 7600.0) + 0.7).b * 1.5 + texture(noise, q / vec3(1450.0, 1900.0, 3500.0) + 0.1).a * 1.5 + texture(noise, q / vec3(560.0, 760.0, 1400.0) + 0.3).b * 0.9 - 1.38;
    return body * sqrt(body) * 1.5 * clamp(folds, 0.05, 1.7);
  }
  void main() {
    vec3 d = looking(vUv);
    float from = reachOf(d, HEIGHT), to = reachOf(d, HEIGHT + THICK), stride = (to - from) / float(${steps});
    float much = cover((d * from).xz);
    vec3 light = vec3(0.0);
    float through = 1.0;
// As in lowCloud.js: each square of four rays starts at four depths, and fourTimes() evens it out.
    vec2 odd = mod(floor(gl_FragCoord.xy), 2.0);
    float jitter = 0.125 + (odd.x < 0.5 ? odd.y * 0.75 : 0.5 - odd.y * 0.25);
    float toward = dot(d, SUN) * 0.5 + 0.5;
    // Rose where the sun gets through, gold nearer it; violet from the sky above, dusky from the land.
    vec3 sun = mix(vec3(1.20, 0.58, 0.66), vec3(3.10, 1.25, 0.70), pow(toward, 3.0));
    for (int i = 0; i < ${steps}; i++) {
      float along = float(i) + jitter, t = from + along * stride, h = along / float(${steps});
      vec3 p = d * t; p.y = HEIGHT + h * THICK;
      float thick = cloud(p, h, much, true);
      if (thick <= 0.002) continue;
      float before = 0.0, step = 210.0;
      vec3 s = p;
      for (int k = 0; k < 4; k++) { s += SUN * step; before += cloud(s, h + (s.y - p.y) / THICK, much, k < 1) * step; step *= 2.1; }
      before *= 0.0019;
      float lit = exp(-before) * 0.34 + exp(-before * 0.3) * 0.12;
      vec3 around = mix(vec3(0.092, 0.062, 0.135), vec3(0.130, 0.105, 0.245), h);
      float gone = exp(-thick * min(stride, 420.0) * 0.0029);
      light += through * (1.0 - gone) * (sun * lit * 0.62 + around);
      through *= gone;
      if (through < 0.015) { through = 0.0; break; }
    }
    gl_FragColor = vec4(light, 1.0 - through);
  }`;

// For the sky's own shader: `cloudsAt(direction)`, premultiplied.
export const CLOUDS_GLSL = `
  uniform sampler2D uBefore;
  uniform sampler2D uAfter;
  uniform vec4 uTexel;
  uniform float uShow; // 0 until there are any, then in
  uniform vec3 uBlend; // seconds since each was drawn, and how far from one to the other
  ${PLACE}
  ${NOISE_GLSL}
  ${TATTERS_GLSL}
  float grit(vec2 p) { return noise(p) - 0.5; }
  // Ice, far above the rest and blown its own way: only just there, combed into threads. Worked out
  // as it's seen, since the panoramas slide with the lower wind.
  float iceAt(vec3 d) {
    if (d.y < 0.05) return 0.0;
    vec2 g = d.xz * reachOf(d, 9500.0) - vec2(${HIGH_WIND.x.toFixed(1)}, ${HIGH_WIND.y.toFixed(1)}) * mod(uTime, 8000.0);
    g = vec2(g.x * 0.94 + g.y * 0.34, g.y * 0.94 - g.x * 0.34);
    float where = smoothstep(0.40, 0.72, noise(g / 14000.0 + 50.0)) * smoothstep(0.05, 0.20, d.y);
    if (where < 0.01) return 0.0;
    g.y += grit(g / 9000.0 + uTime * 0.004) * 5200.0 + grit(g / 3100.0 - uTime * 0.007) * 1300.0;
    float threads = noise(g / vec2(7400.0, 1900.0)) * 0.42 + noise(g / vec2(2900.0, 620.0) + 7.0) * 0.32 + noise(g / vec2(1150.0, 230.0) + 31.0) * 0.26;
    return smoothstep(0.46, 0.78, threads) * where;
  }
  vec4 cloudsAt(vec3 d) {
    vec3 p = normalize(vec3(d.x, max(d.y, 0.004), d.z)); p *= reachOf(p, HEIGHT);
    vec3 wind = vec3(${WIND.x.toFixed(1)}, 0.0, ${WIND.y.toFixed(1)});
    // And bent, a little more each moment, between one panorama and the next.
    vec2 w = (p.xz - wind.xz * mod(uTime, 4000.0)) / 2300.0;
    vec2 bow = vec2(noise(w + vec2(uTime * 0.031, 3.0)) - noise(w * 1.3 + vec2(41.0, uTime * 0.027)), noise(w + vec2(17.0, -uTime * 0.029)) - noise(w * 1.3 + vec2(-uTime * 0.033, 73.0)));
    p.xz += bow * 240.0 * smoothstep(0.05, 0.22, d.y);
    vec2 a = spot(normalize(p - wind * uBlend.x)), b = spot(normalize(p - wind * uBlend.y));
    vec4 cloud = mix(fourTimes(uBefore, a, uTexel.xy), fourTimes(uAfter, b, uTexel.zw), uBlend.z);
    // Its edges frayed.
    float whole = clamp(cloud.a, 0.0, 1.0), torn = whole, fray = 0.0;
    if (whole > 0.01) {
    fray = tatters(p, wind, uTime, vec3(0.0150, 0.0068, 0.0031)) * smoothstep(0.06, 0.25, d.y);
    torn = clamp(whole + fray * 1.95 * whole * (1.0 - whole), 0.0, 1.0);
    }
    vec4 low = vec4(cloud.rgb * torn / max(whole, 0.001) * (1.0 + fray * 0.24), torn) * uShow;
    float ice = iceAt(d) * 0.30, toward = dot(d, normalize(SUNSET)) * 0.5 + 0.5;
    return low + (1.0 - low.a) * ice * vec4(mix(vec3(0.62, 0.40, 0.56), vec3(1.30, 0.66, 0.48), toward * toward), 1.0);
  }`;

export function createDuskClouds(guide, { small = false } = {}) {
  const block = new THREE.WebGL3DRenderTarget(NOISE, NOISE, NOISE, { depthBuffer: false });
  Object.assign(block.texture, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping });
  const slice = skyPass(noiseShader, { slice: { value: 0 } });
  const march = skyPass(cloudShader(small ? 16 : 24), { noise: { value: block.texture }, guide: { value: guide }, time: { value: 0 }, wind: { value: WIND } });
  const middle = createPanorama({ march, width: small ? 1152 : 2304, period: PERIOD });
  const low = createLowCloud({ block: block.texture, small });
  const show = { value: 0 };
  low.uniforms.uLowShow = show;
  const { before, after, blend, texel } = middle.uniforms;
  const uniforms = { uBefore: before, uAfter: after, uBlend: blend, uTexel: texel, uNoise: noiseUniform(), uShow: show };
  let ready = false;
  let last = null;
  const pause = () => new Promise((resolve) => { window.setTimeout(resolve, 4); });

  return {
    uniforms,
    low,
    // The noise and each layer's first panorama, a share at a time so the page stays responsive.
    prepare: async (renderer, stopped = () => false) => {
      // Compiled as they'll be drawn: into a target, not the screen.
      const programs = new THREE.Scene();
      const plane = new THREE.PlaneGeometry(2, 2);
      [slice, march, low.march].forEach((quad) => programs.add(new THREE.Mesh(plane, quad.material)));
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
      await middle.prepare(renderer, pause, stopped);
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
      middle.update(renderer, step);
      low.update(renderer, step);
    },
    dispose: () => {
      block.dispose();
      middle.dispose();
      low.dispose();
      slice.material.dispose();
      slice.dispose();
    },
  };
}
