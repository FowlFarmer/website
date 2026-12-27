import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { LIGHT_GLSL, createCloudLight, sunwardGLSL } from '../sky/cloudLight.js';

// The evening sky over Yosemite, in two parts. The high, far sky is a real evening's (build-yosemite.py's
// `sky`), and all but keeps still. Before it blow low banks of real cloud volume, worked out live, with
// light marched through them. That light is the real sky's own: from where its sun stands, in the colours
// its clouds have, so the two are one evening. The banks light only themselves: the mountains'
// light is baked, and nothing here falls on them.
//
// Marching light through cloud costs far too much to do for a whole screen each frame. But the
// viewpoint hardly moves, so the clouds are drawn into a panorama (bearing across, elevation up), a
// few rows a frame, and a new one is finished every PERIOD seconds. In between, the page slides
// the last two along with the wind and fades from one to the other, so it moves on every frame.
export const SKY_VIEW = { west: 62, east: 138, top: 32 }; // degrees
const PERIOD = 3.6;
// (A few rows every frame. Fewer, larger shares were tried: no quicker in all, and each one a hitch.)
const NOISE = 96;
const START = 2207; // the moment it opens on, in seconds: a good sky
// As through a wide lens: this much more sky each way than there'd be behind the mountains, so that its
// clouds are seen whole, from beneath, and not only edge on along the horizon.
const LENS = { middle: 107.5, across: 1.7, up: 2.35, lift: 1.4 };
// One sun for everything: the mountains', the ledge's, the real sky's, and these clouds': behind the viewer,
// to the right (bearing 257; build-yosemite.py's SUN, SUNSET). Here, as it stands through the lens.
const SUN = { azimuth: 234.7, elevation: 1.6 };
// The evening's cloud colours: warm white where lit, peach through more of it; and where no sun reaches,
// a soft lilac grey, bluer towards their tops.
const LIT = { bright: '1.00, 0.61, 0.32', deep: '0.96, 0.44, 0.27', none: '0.50, 0.39, 0.47', above: '0.56, 0.52, 0.64' };
// Metres a second: brisker than life, since a real sky seems to stand still.
// East and south: across the view from left to right, and a little away.
export const WIND = new THREE.Vector2(-12, 184);
// How many low clouds, how torn (0 puffy, 2 wispy), how dense: settled by the owner with FrameMeter.jsx's sliders.
const KINDS = [1.35, 2, 3.8];

const radians = THREE.MathUtils.degToRad;
const towards = ({ azimuth, elevation }) => new THREE.Vector3(
  Math.sin(radians(azimuth)) * Math.cos(radians(elevation)),
  Math.sin(radians(elevation)),
  -Math.cos(radians(azimuth)) * Math.cos(radians(elevation)),
);
const toSun = towards(SUN);

const vertexShader = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// One slice of a repeating block of noise. Red: billows (Perlin swollen by Worley cells). Green,
// blue: Worley cells, coarse and fine. Alpha: plain soft noise.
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
  void main() {
    vec3 p = vec3(vUv, slice);
    float soft = 0.0, much = 1.0, period = 4.0;
    for (int i = 0; i < 5; i++) { soft += gradient(p, period) * much; much *= 0.55; period *= 2.0; }
    soft = clamp(soft * 0.75 + 0.5, 0.0, 1.0);
    float a = worley(p, 4.0) * 0.625 + worley(p, 8.0) * 0.25 + worley(p, 16.0) * 0.125;
    float b = worley(p, 8.0) * 0.625 + worley(p, 16.0) * 0.25 + worley(p, 32.0) * 0.125;
    float plain = 0.0; much = 0.5; period = 5.0;
    for (int i = 0; i < 4; i++) { plain += gradient(p + 0.37, period) * much; much *= 0.5; period *= 2.0; }
    gl_FragColor = vec4(clamp((soft - (a - 1.0)) / (2.0 - a), 0.0, 1.0), a, b, clamp(plain * 0.9 + 0.5, 0.0, 1.0));
  }`;

const SKY = `
  #define PI 3.14159265
  uniform vec3 toSun;
  uniform sampler2D sunset;
  // Where in the real sky a direction in the page's view is.
  vec2 sunsetSpot(float bearing, float up) { return clamp(vec2((90.0 + (bearing - 107.5) * 2.0) / 164.0, (up + 1.0) / 25.0), 0.001, 0.999); }
  const float EARTH = 6371000.0;
  // From a direction in the page's view to the one that's looked in through the wide lens.
  vec3 widened(float bearing, float up) {
    bearing = radians(${LENS.middle.toFixed(1)} + (bearing - ${LENS.middle.toFixed(1)}) * ${LENS.across.toFixed(2)});
    up = radians(${LENS.lift.toFixed(2)} + max(up, 0.0) * ${LENS.up.toFixed(2)});
    return vec3(sin(bearing) * cos(up), sin(up), -cos(bearing) * cos(up));
  }
  vec3 ray(vec2 at) {
    return widened(mix(${SKY_VIEW.west.toFixed(1)}, ${SKY_VIEW.east.toFixed(1)}, at.x), (0.35 + 0.65 * at.y) * at.y * ${SKY_VIEW.top.toFixed(1)});
  }
  // How far along a ray the height is reached, over a round Earth.
  float reach(vec3 d, float height) {
    float b = EARTH * d.y;
    return sqrt(b * b + 2.0 * EARTH * height + height * height) - b;
  }`;

// Where the banks are. Wants `noise`, `time` and soft().
const WEATHER = `
  // How much of the ground is under them (x), and how tall they stand (y).
  vec2 weather(vec2 ground) {
    vec2 q = ground + (vec2(soft(vec3(ground / 52000.0, 0.21)), soft(vec3(ground / 52000.0, 0.71))) - 0.5) * 16000.0;
    float slow = time * 0.00045;
    float wide = soft(vec3(q / 88000.0, 0.13 + slow)), near = soft(vec3(q / 31000.0, 0.47 + slow * 2.0));
    float much = (wide - 0.5) * 1.9 + (near - 0.5) * 1.80 + 0.235 + (kinds.x - 1.0) * 0.27;
    if (kinds.x < 0.01) much = 0.0;
    return vec2(clamp(much, 0.0, 1.0), clamp((soft(vec3(q / 42000.0, 0.83 + slow)) - 0.40) * 3.2, 0.0, 1.0));
  }`;

// Of the thickest cloud, a metre; and how far towards the sun each step looks for itself.
const DENSITY = '(0.0058 * kinds.z)';
const NEAR = 420;

// The banks' substance, for whatever needs to ask where cloud is (sky/cloudLight.js too).
const FIELD = `
  // Straight ahead of the viewer, and across.
  const vec2 ONWARD = vec2(0.95372, 0.30071), ASIDE = vec2(-0.30071, 0.95372);
  uniform sampler3D noise;
  uniform float time;
  uniform vec2 wind;
  uniform vec3 toSun;
  uniform vec3 kinds; // how many (x), how torn (y: 0 puffy, 2 wispy) and how dense (z)
  const float EARTH = 6371000.0;
  float soft(vec3 p) { return texture(noise, p).a; }
  float remap(float v, float low, float high) { return clamp((v - low) / (high - low), 0.0, 1.0); }
  // The banks: heaps of cloud, flat beneath and billowing above, some low and torn, some towering.
  const float LOW = 1500.0, HIGH = 4300.0;
  ${WEATHER}
  // They're vapour, not things: thin at every edge, thickening by degrees, so that light and sky come
  // through all but their hearts.
  // The last: how far apart it's being asked. Sizes of noise too small to be caught by that are left out,
  // or they'd come through as shimmer.
  float banks(vec3 p, float height, bool fine, float stride) {
    vec2 ground = p.xz - wind * time;
    vec2 kind = weather(ground);
    kind.x -= 0.24 * (1.0 - smoothstep(2500.0, 7500.0, length(p.xz)));
    if (kind.x < 0.02) return 0.0;
    float h = (height - LOW) / (HIGH - LOW);
    float puffy = clamp(1.0 - kinds.y, 0.0, 1.0), wispy = clamp(kinds.y - 1.0, 0.0, 1.0);
    float tall = mix(0.16, 0.72, kind.y * kind.x) * (1.0 + 0.7 * puffy - 0.45 * wispy);
    float up = h / tall;
    if (up <= 0.0 || up >= 1.15) return 0.0;
    float shape = smoothstep(0.0, 0.22, up) * (1.0 - smoothstep(0.30, 1.15, up));
    vec3 q = vec3(ground.x - h * 900.0, (height - time * 6.0) * 1.35, ground.y - h * 500.0);
    // One long run of sizes, from kilometres to tens of metres, each half as strong as the last: no
    // size stands out, so none looks drawn.
    float heaps = texture(noise, q / 15000.0).r * 0.62 + texture(noise, q / 6100.0 + 0.3).r * 0.38;
    float body = kind.x * 0.92 + shape * 0.62 + heaps * 0.95 - 1.58;
    if (body <= -0.42) return 0.0;
    vec3 e = q + (vec3(soft(q / 5200.0), soft(q / 5200.0 + 0.37), soft(q / 5200.0 + 0.71)) - 0.5) * 1500.0 - vec3(0.0, time * 4.0, 0.0);
    // Longer away from us than they're wide or tall: seen from so far beneath, their length is mostly
    // foreshortened away, and round ones would flatten into level streaks.
    e = vec3(dot(e.xz, ASIDE), e.y * 0.78, dot(e.xz, ONWARD) / 1.9);
    float torn = (texture(noise, e / 3000.0).g - 0.55) * 0.62 + (soft(e / 2300.0) - 0.5) * 0.52;
    if (fine) torn += (soft(e / 1000.0 + 0.2) - 0.5) * 0.36 * (1.0 - smoothstep(260.0, 620.0, stride)) + (soft(e / 430.0 + 0.6) - 0.5) * 0.23 * (1.0 - smoothstep(110.0, 270.0, stride)) + (soft(e / 185.0) - 0.5) * 0.14 * (1.0 - smoothstep(48.0, 120.0, stride));
    body += torn * mix(1.25, 0.80, clamp(up, 0.0, 1.0)) * (1.0 - 0.60 * puffy + 0.85 * wispy);
    body = clamp(body / (0.74 - 0.30 * puffy + 0.20 * wispy), 0.0, 1.0);
    return body * body * (2.2 - 1.2 * body);
  }
  float banks(vec3 p, float height, bool fine) { return banks(p, height, fine, 0.0); }`;

const cloudShader = `
  precision highp float;
  precision highp sampler3D;
  varying vec2 vUv;
  ${FIELD}
  ${SKY.replace('uniform vec3 toSun;', '').replace(/const float EARTH[^;]*;/, '')}
  ${LIGHT_GLSL}
  ${sunwardGLSL({ near: NEAR, dense: DENSITY })}
  uniform bool direct; // every step finding the sun for itself: slow, and what the block's judged by
  float lobe(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.25 / PI; }
  // Sunlight through so much cloud, bounced within it once, twice, and many times: each bounce goes
  // further, fainter, and less in any one direction.
  float glow(float deep, float c) {
    float sum = 0.0, much = 1.0, thin = 1.0, sharp = 1.0;
    for (int i = 0; i < 4; i++) {
      sum += much * exp(-deep * thin) * mix(lobe(c, 0.72 * sharp), lobe(c, -0.24 * sharp), 0.42);
      much *= 0.50; thin *= 0.24; sharp *= 0.55;
    }
    return sum;
  }
  #define DENSE ${DENSITY}

  // How much cloud lies between a place and the sun: looked at closely for the first of it, for crisp
  // creases, and from there on as the block has it.
  const float NEAR = ${NEAR.toFixed(1)};
  float shadow(vec3 p, float height) {
    float deep = (banks(p + toSun * NEAR * 0.17, height, true) * 0.34 + banks(p + toSun * NEAR * 0.67, height, false) * 0.66) * NEAR * DENSE;
    if (!direct) return deep + cloudToSun(p.xz, clamp((height - LOW) / (HIGH - LOW), 0.0, 1.0), wind);
    return deep + sunward(p, height);
  }

  void main() {
    vec3 d = ray(vUv);
    float c = dot(d, toSun);
    float bearing = mix(${SKY_VIEW.west.toFixed(1)}, ${SKY_VIEW.east.toFixed(1)}, vUv.x);
    // The real sky's own glow low down that way, blurred: what the air lays over the furthest.
    vec3 haze = pow(textureLod(sunset, sunsetSpot(bearing, 1.5), 6.0).rgb, vec3(2.2));
    vec3 light = vec3(0.0);
    float through = 1.0;
    // Each square of four rays starts at four depths, which blown() evens out exactly.
    vec2 odd = mod(floor(gl_FragCoord.xy), 2.0);
    float jitter = 0.125 + (odd.x < 0.5 ? odd.y * 0.75 : 0.5 - odd.y * 0.25);
    // The air between: it takes blue from far clouds, and lays its own glow over them.
    const vec3 AIR = vec3(0.55, 0.75, 1.10) / 62000.0;

    // Through the banks, in short steps where there's cloud and long ones where there's not.
    float from = reach(d, LOW), to = min(reach(d, HIGH), 170000.0);
    float small = clamp((to - from) / 170.0, 40.0, 420.0), t = from + jitter * small, empty = 9.0;
    for (int i = 0; i < 240; i++) {
      if (t > to || through < 0.012) break;
      vec3 p = d * t;
      float height = p.y + dot(p.xz, p.xz) / (2.0 * EARTH);
      float thick = banks(p, height, true, small);
      if (thick > 0.002) {
        empty = 0.0;
        float take = thick * DENSE, gone = exp(-take * small);
        float h = clamp((height - LOW) / (HIGH - LOW), 0.0, 1.0);
        float deep = shadow(p, height);
        vec3 sun = mix(vec3(${LIT.bright}), vec3(${LIT.deep}), smoothstep(0.2, 4.0, deep)) * glow(deep * 1.7, c) * 9.0;
        // Where no sun comes, the sky's own light: a little more of it above, less at heart.
        vec3 around = mix(vec3(${LIT.none}), vec3(${LIT.above}), smoothstep(0.05, 0.6, h)) * mix(1.0, 0.72, smoothstep(0.0, 0.6, thick));
        vec3 air = exp(-AIR * t);
        light += through * (1.0 - gone) * ((sun + around) * air + haze * (1.0 - air));
        through *= gone;
        t += small;
      } else {
        empty += 1.0;
        t += small * (empty > 3.0 ? 2.0 : 1.0);
      }
    }
    // The furthest sink into the horizon.
    float clear = smoothstep(0.026, 0.085, d.y);
    gl_FragColor = vec4(light * clear, (1.0 - through) * clear);
  }`;

// For the backdrop's own shader: `evening(bearing, up)`, in degrees, is the sky's finished colour.
export const EVENING = `
  uniform sampler2D before;
  uniform sampler2D after;
  uniform vec3 blend; // seconds since each was drawn, and how far from one to the other
  uniform vec2 wind;
  uniform highp sampler3D noise;
  uniform float clock;
  ${SKY}
  // Where in the panorama a direction through the wide lens is.
  vec2 spot(vec3 d) {
    float bearing = (degrees(atan(d.x, -d.z)) - ${LENS.middle.toFixed(1)}) / ${LENS.across.toFixed(2)} + ${LENS.middle.toFixed(1)};
    float up = (degrees(asin(d.y)) - ${LENS.lift.toFixed(2)}) / ${LENS.up.toFixed(2)};
    return vec2((bearing - ${SKY_VIEW.west.toFixed(1)}) / ${(SKY_VIEW.east - SKY_VIEW.west).toFixed(1)}, clamp((sqrt(0.1225 + 2.6 * max(up, 0.0) / ${SKY_VIEW.top.toFixed(1)}) - 0.35) / 1.3, 0.0005, 0.9995));
  }
  uniform vec2 texel; // a point of the panorama's size
  vec4 blown(sampler2D sky, vec3 p, float seconds) {
    // Four, exactly a point apart: whatever alternates from point to point cancels.
    vec2 at = spot(normalize(p - vec3(wind.x, 0.0, wind.y) * seconds)), o = 0.5 * texel, u = vec2(o.x, -o.y);
    return (texture2D(sky, at - o) + texture2D(sky, at + o) + texture2D(sky, at - u) + texture2D(sky, at + u)) * 0.25;
  }
  // The brightest roll off, but keep their colour, as the real sky's do.
  vec3 finish(vec3 v) {
    float most = max(max(v.r, v.g), max(v.b, 1e-4));
    return v / pow(1.0 + most * most * most, 1.0 / 3.0);
  }
  vec3 evening(vec3 d) {
    float bearing = degrees(atan(d.x, -d.z)), up = degrees(asin(clamp(d.y, -1.0, 1.0)));
    // The high, far sky all but keeps still, stealing a few degrees to and fro over ten minutes: a real one (build-yosemite.py's SUNSET).
    vec3 far = texture2D(sunset, sunsetSpot(bearing - sin(clock * 0.0105) * 2.6, up)).rgb;
    // Before it, the low clouds, live.
    vec3 w = widened(bearing, up);
    vec3 p = w * min(reach(w, 2400.0), 140000.0);
    vec4 near = mix(blown(before, p, blend.x), blown(after, p, blend.y), blend.z);
    // Mixed as light, not as screen colours, or gold thinning out over blue goes green.
    vec3 lit = finish(near.rgb / max(near.a, 0.02));
    return pow(mix(pow(far, vec3(2.2)), lit, near.a), vec3(1.0 / 2.2));
  }`;

// `size`: the panorama's width in pixels.
export function createYosemiteClouds({ size = 2560, sunset, direct = false } = {}) {
  // Finished screen colours, like the terrain's.
  sunset.colorSpace = THREE.NoColorSpace;
  const width = size, height = Math.round(size * 0.41);
  const block = new THREE.WebGL3DRenderTarget(NOISE, NOISE, NOISE, { depthBuffer: false });
  Object.assign(block.texture, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping });
  const skies = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false }));
  const material = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  const slice = new FullScreenQuad(material(noiseShader, { slice: { value: 0 } }));
  // One moment for all three: the panorama being drawn's.
  const moment = { value: 0 };
  const kinds = { value: new THREE.Vector3(...KINDS) };
  let changed = false, redrawnAt = 0;
  const substance = { kinds, noise: { value: block.texture }, time: moment, wind: { value: WIND }, toSun: { value: toSun } };
  const light = createCloudLight({ field: FIELD, uniforms: substance, near: NEAR, dense: DENSITY, overhead: false });
  const march = new FullScreenQuad(material(cloudShader, { ...substance, ...light.uniforms, lightAge: { value: 0 }, direct: { value: direct }, sunset: { value: sunset } }));
  const uniforms = {
    sunset: { value: sunset },
    texel: { value: new THREE.Vector2(1 / width, 1 / height) },
    before: { value: skies[0].texture },
    after: { value: skies[1].texture },
    blend: { value: new THREE.Vector3() },
    wind: { value: WIND },
    noise: { value: block.texture },
    clock: { value: START },
    lightAge: { value: 0 }, // seconds since the light was last worked out
    toSun: { value: toSun },
  };

  let made = 0; // slices of noise
  let row = 0; // of the panorama being drawn
  let last = null;
  const drawnAt = [0, 0, 0]; // the moment each panorama shows: before, after, next
  let turned = 0;

  const into = (renderer, draw) => {
    const target = renderer.getRenderTarget(), autoClear = renderer.autoClear;
    renderer.autoClear = false;
    draw();
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
  };
  const makeNoise = (renderer, count) => into(renderer, () => {
    for (let i = 0; i < count && made < NOISE; i += 1, made += 1) {
      slice.material.uniforms.slice.value = (made + 0.5) / NOISE;
      renderer.setRenderTarget(block, made);
      slice.render(renderer);
    }
  });
  let lit = false; // whether the light's been worked out for the one being drawn
  const lightUp = (renderer, count) => {
    moment.value = drawnAt[2];
    lit = light.draw(renderer, count);
  };
  const drawRows = (renderer, count) => into(renderer, () => {
    const next = skies[2];
    const rows = Math.min(count, height - row);
    next.scissorTest = true;
    next.scissor.set(0, row, width, rows);
    renderer.setRenderTarget(next);
    march.render(renderer);
    row += rows;
  });
  const turn = (time) => {
    skies.push(skies.shift());
    drawnAt[0] = drawnAt[1];
    drawnAt[1] = drawnAt[2];
    drawnAt[2] = time + PERIOD;
    uniforms.before.value = skies[0].texture;
    uniforms.after.value = skies[1].texture;
    row = 0;
    lit = false;
    light.begin();
    turned = time;
  };

  const pause = () => new Promise((resolve) => { window.setTimeout(resolve, 4); });
  // Its own clock, so the clouds stand still while nobody's looking.
  let clock = START;

  return {
    uniforms,
    // The light in it (sky/cloudLight.js).
    light,
    age: () => clock - moment.value,
    // How many, how torn, how dense, instead of KINDS (FrameMeter.jsx's sliders).
    setKinds: (count, shape, density) => {
      if (kinds.value.x === count && kinds.value.y === shape && kinds.value.z === density) return;
      kinds.value.set(count, shape, density);
      changed = true;
    },
    // The first sky and the one after it, a share at a time so the page stays responsive: arriving, there's
    // none to draw till the next is due. `stopped` cuts it short.
    prepare: async (renderer, stopped = () => false) => {
      // Compiled as they'll be drawn: into a target, not the screen.
      const programs = new THREE.Scene();
      const plane = new THREE.PlaneGeometry(2, 2);
      [slice, march, ...light.passes].forEach((quad) => programs.add(new THREE.Mesh(plane, quad.material)));
      const target = renderer.getRenderTarget();
      renderer.setRenderTarget(skies[0]);
      const compiled = renderer.compileAsync(programs, new THREE.PerspectiveCamera());
      renderer.setRenderTarget(target);
      await compiled;
      plane.dispose();
      skies.forEach((sky) => renderer.initRenderTarget(sky));
      while (made < NOISE && !stopped()) { makeNoise(renderer, 8); await pause(); }
      const whole = async () => {
        while (!lit && !stopped()) { lightUp(renderer, 5); await pause(); }
        while (row < height && !stopped()) { drawRows(renderer, Math.ceil(height / 24)); await pause(); }
      };
      for (const at of [START - PERIOD, START]) {
        drawnAt[2] = at;
        await whole();
        if (stopped()) return;
        turn(at);
      }
      await whole();
      if (stopped()) return;
      uniforms.blend.value.set(PERIOD, 0, 0);
    },
    // All at once, for a still.
    settle: (renderer, time) => {
      makeNoise(renderer, NOISE);
      uniforms.clock.value = time;
      for (let i = 0; i < 2; i += 1) { drawnAt[2] = time; lightUp(renderer, light.slices); drawRows(renderer, height); turn(time); }
      uniforms.blend.value.set(0, 0, 1);
    },
    // Once a frame, once prepared: `time` in seconds (stopped, the clouds stop).
    update: (renderer, time) => {
      const step = last === null ? 0 : Math.min(Math.max(time - last, 0), 0.1);
      last = time;
      if (!step) return;
      clock += step;
      uniforms.clock.value = clock;
      if (changed && time - redrawnAt > 0.12) {
        // Someone's trying them out: a new sky at once.
        changed = false;
        redrawnAt = time;
        light.begin();
        row = 0;
        for (let i = 0; i < 2; i += 1) { drawnAt[2] = clock; lightUp(renderer, light.slices); drawRows(renderer, height); turn(clock); }
      }
      uniforms.lightAge.value = clock - moment.value;
      // The light first, in the first tenth of the time, then the clouds by it.
      if (!lit) lightUp(renderer, Math.ceil(light.slices * step / (PERIOD * 0.10)));
      else if (row < height) drawRows(renderer, Math.ceil(height * step / (PERIOD * 0.82)));
      if (row >= height && clock - turned >= PERIOD) turn(clock);
      const mix = Math.min(1, Math.max(0, (clock - turned) / PERIOD));
      uniforms.blend.value.set(clock - drawnAt[0], clock - drawnAt[1], mix * mix * (3 - 2 * mix));
    },
    dispose: () => {
      block.dispose();
      light.dispose();
      skies.forEach((sky) => sky.dispose());
      [slice, march].forEach((quad) => { quad.material.dispose(); quad.dispose(); });
    },
  };
}
