import * as THREE from 'three';
import { PANORAMA_GLSL, createPanorama, skyPass } from './skyPanorama.js';

// The low cloud: a broken sheet at the height of Fuji's fifth station, the layer that so often lies
// across the mountain's middle. A sheet, so it isn't only there: it runs on toward us at the same
// height and over our heads, where it's nearer, larger and quicker, and thins to a line far off.
// The mountain stands up through it, and hides whatever of it lies behind.
//
// Kilometres throughout, from the eye: x right, y up, -z ahead.
const LOW_WIND = new THREE.Vector2(0.042, 0.012); // kilometres a second
const FOOT = 0.77; // 1,700 m above the sea, from our 935
const THICK = 0.78; // the tallest reach 2,500 m
const MIDDLE = FOOT + THICK * 0.35; // where most of it is: what the sliding between panoramas goes by

// Where it may be, either side of the mountain, as tangents.
export const REACH = { west: -0.62, east: 0.28 };

const marchShader = (steps) => `
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D noise;
  uniform float time;
  uniform vec2 wind;
  uniform vec2 summit;
  varying vec2 vUv;
  ${PANORAMA_GLSL}
  const vec3 SUN = vec3(0.852, 0.105, -0.512);
  const float FOOT = ${FOOT.toFixed(3)}, THICK = ${THICK.toFixed(3)};
  // (PATCH: which is passing as the page opens.)
  const float WEST = ${REACH.west.toFixed(3)}, EAST = ${REACH.east.toFixed(3)}, PATCH = 0.55;

  // How much of it there is over a place, before its shape: in wide banks that come and go; most
  // round the mountain, whose slopes lift the damp air into cloud; and parted, by luck, before it.
  float cover(vec2 g, float t) {
    vec2 q = g - wind * time;
    float banks = texture(noise, vec3(q / 27.0, time / 900.0).xzy).b - 0.5;
    float rolls = texture(noise, vec3(q / vec2(9.0, 6.5), 0.4 + time / 420.0).xzy).a - 0.5;
    vec2 ahead = normalize(summit), right = vec2(-ahead.y, ahead.x);
    float along = dot(g, ahead), x = dot(g, right), beside = abs(x);
    // Lifted all along the mountain's near side, and for some way to its left, upwind.
    float r = length(vec2(x - clamp(x, -8.0, 0.0), along - length(summit)));
    float lifted = exp(-pow((r - 6.0) / 3.4, 2.0));
    float parted = exp(-pow(beside / (0.9 + 0.10 * along), 2.0)) * smoothstep(0.0, 1.5, along) * smoothstep(13.5, 9.5, along);
    // It comes by in patches, no two alike, with clear spells between them that leave the mountain nearly bare.
    float line = dot(q, right) / 8.5;
    float gap = smoothstep(-0.10, 0.62, sin(6.2832 * (line + PATCH) + 1.1 * sin(line * 2.3 + 0.7)));
    // The wind carries it all to the right: it gathers out of nothing well to the mountain's left and thins
    // to nothing on its right, each place always as far along as the last, so there's never a jump back.
    float aside = x / max(along, 0.5);
    float gathered = smoothstep(WEST + 0.06, WEST + 0.26, aside) * (1.0 - smoothstep(0.02, 0.23, aside));
    float beyond = 1.0 - smoothstep(WEST, WEST + 0.06, aside) + smoothstep(0.22, EAST, aside);
    return banks * 3.2 + rolls * 3.8 - 1.30 + 0.92 * lifted - 0.95 * parted - 1.9 * (1.0 - gathered) - 2.5 * beyond - 1.7 * gap;
  }
  float cloud(vec3 p, float much, float stride, bool fine) {
    float h = (p.y - FOOT) / THICK;
    vec3 q = vec3(p.x - wind.x * time, p.y, p.z - wind.y * time);
    float lumps = texture(noise, (q + vec3(0.0, time * 0.0045, 0.0)) / vec3(3.6, 2.6, 3.0)).b - 0.5;
    // Nothing smaller than the march's own step, or it would show as a comb.
    float body = min(much, 0.75) + lumps * 2.1 * smoothstep(1.7, 0.5, stride);
    // Level beneath, heaped above: tallest where there's most of it.
    body -= 0.95 * smoothstep(0.18, 1.0, h / clamp(0.40 + much * 0.8, 0.28, 1.0)) + 0.9 * (1.0 - smoothstep(0.0, 0.22, h));
    if (body < -0.45) return 0.0;
    if (fine) body += (texture(noise, (q - vec3(0.0, time * 0.0060, 0.0)) / vec3(1.25, 0.8, 1.05) + 0.3).a - 0.5) * 0.95 * smoothstep(0.50, 0.14, stride)
      + (texture(noise, (q + vec3(0.0, time * 0.0075, 0.0)) / vec3(0.46, 0.30, 0.40) + 0.6).b - 0.5) * 0.55 * smoothstep(0.18, 0.06, stride);
    body = max(body, 0.0);
    return body * 0.75;
  }
  void main() {
    vec3 d = looking(vUv);
    // Nor anything to work out where cover() never lets it gather.
    vec2 ahead = normalize(summit);
    float along = dot(d.xz, ahead), aside = dot(d.xz, vec2(-ahead.y, ahead.x));
    if (d.y < 0.014 || along <= 0.0 || aside < WEST * along || aside > EAST * along) { gl_FragColor = vec4(0.0); return; }
    float from = FOOT / d.y, stride = THICK / d.y / float(${steps});
    vec3 light = vec3(0.0);
    float through = 1.0;
    // Each square of four rays starts at four depths, or the steps would show as terraces;
    // fourTimes() then evens exactly that square out.
    vec2 odd = mod(floor(gl_FragCoord.xy), 2.0);
    float jitter = 0.125 + (odd.x < 0.5 ? odd.y * 0.75 : 0.5 - odd.y * 0.25);
    float toward = dot(d, SUN) * 0.5 + 0.5;
    vec3 sun = mix(vec3(1.05, 0.50, 0.56), vec3(2.70, 1.08, 0.62), pow(toward, 3.0));
    for (int i = 0; i < ${steps}; i++) {
      float t = from + (float(i) + jitter) * stride;
      vec3 p = d * t;
      float much = cover(p.xz, t);
      if (much < -1.15) continue;
      float thick = cloud(p, much, stride, true);
      if (thick < 0.003) continue;
      float before = 0.0, step = 0.11;
      vec3 s = p;
      for (int k = 0; k < 3; k++) { s += SUN * step; before += cloud(s, much, stride, false) * step; step *= 2.2; }
      float h = clamp((p.y - FOOT) / THICK, 0.0, 1.0);
      // Lit through from the right where it's thin, and from above by the violet sky; its belly is
      // dimmest, and takes a little warmth off the town.
      float lit = exp(-before * 5.0) * 0.62 + exp(-before * 1.1) * 0.12;
      vec3 around = mix(vec3(0.082, 0.054, 0.112), vec3(0.185, 0.145, 0.300), h);
      float gone = exp(-thick * min(stride, 0.9) * 11.0);
      light += through * (1.0 - gone) * (sun * lit + around);
      through *= gone;
      if (through < 0.015) { through = 0.0; break; }
    }
    gl_FragColor = vec4(light, 1.0 - through);
  }`;

// For the sky's shader and the mountain's. `lowCloud(direction, far)`, premultiplied: what of the
// sheet is seen that way before something \`far\` kilometres off. Needs duskSky.js's air,
// noiseTile.js's noise and TATTERS_GLSL before it.
export const LOW_CLOUD_GLSL = `
  uniform sampler2D uLowBefore;
  uniform sampler2D uLowAfter;
  uniform vec3 uLowBlend;
  uniform vec4 uLowTexel;
  uniform float uLowTime;
  uniform float uLowShow;
  vec4 lowCloud(vec3 d, float far) {
    float foot = ${FOOT.toFixed(3)} / max(d.y, 0.001), head = ${(FOOT + THICK).toFixed(3)} / max(d.y, 0.001);
    if (d.y < 0.015 || far <= foot) return vec4(0.0);
    vec2 wind = vec2(${LOW_WIND.x.toFixed(4)}, ${LOW_WIND.y.toFixed(4)});
    vec3 p = d * foot;
    // Bent a little more each moment, so it goes on changing between one panorama and the next.
    vec2 w = (p.xz - wind * mod(uLowTime, 9000.0)) / 0.75;
    p.xz += (vec2(noise(w + vec2(uLowTime * 0.05, 5.0)), noise(w + vec2(29.0, -uLowTime * 0.045))) - 0.5) * 0.10;
    // Slid by how far off its middle is, not its foot: else it runs ahead and is drawn back at each panorama.
    vec3 slid = vec3(wind.x, 0.0, wind.y) * ${(FOOT / MIDDLE).toFixed(4)};
    vec2 a = spot(normalize(p - slid * uLowBlend.x)), b = spot(normalize(p - slid * uLowBlend.y));
    vec4 cloud = mix(fourTimes(uLowBefore, a, uLowTexel.xy), fourTimes(uLowAfter, b, uLowTexel.zw), uLowBlend.z);
    float whole = clamp(cloud.a, 0.0, 0.999);
    if (whole < 0.002) return vec4(0.0);
    // Its edges' last tatters.
    float fray = tatters(p, vec3(wind.x, 0.0, wind.y), uLowTime, vec3(0.0058, 0.0026, 0.0012)) * smoothstep(0.035, 0.12, d.y);
    float torn = clamp(whole + fray * 1.7 * whole * (1.0 - whole), 0.0, 0.999);
    // Something standing in the sheet hides the part beyond it, and so is only partly hidden itself.
    float reached = clamp((far - foot) / (head - foot), 0.0, 1.0);
    float seen = 1.0 - pow(1.0 - torn, reached);
    vec3 left = airLeft(foot, 0.0, ${FOOT.toFixed(3)});
    return vec4((cloud.rgb / max(cloud.a, 0.002)) * (1.0 + fray * 0.16) * left + airGlow(d) * (1.0 - left), 1.0) * seen * uLowShow;
  }`;

// `block`: the noise. `summit`: Fuji's, from the eye, in kilometres (x, z); set once it's placed.
export function createLowCloud({ block, small }) {
  const summit = { value: new THREE.Vector2(0, -20) };
  const march = skyPass(marchShader(small ? 20 : 40), { noise: { value: block }, time: { value: 0 }, wind: { value: LOW_WIND }, summit });
  const panorama = createPanorama({ march, width: small ? 1024 : 2048, period: 5, delay: 2.5 });
  const { before, after, blend, texel } = panorama.uniforms;
  return {
    ...panorama,
    march,
    summit: summit.value,
    uniforms: { uLowBefore: before, uLowAfter: after, uLowBlend: blend, uLowTexel: texel, uLowTime: { value: 0 }, uLowShow: { value: 0 } },
  };
}
