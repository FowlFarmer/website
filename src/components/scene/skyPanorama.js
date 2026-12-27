import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// Clouds worked out properly cost far too much for a whole screen every frame, but the viewpoint
// hardly moves. So each layer of them is drawn into a panorama (bearing across, height up), a
// slice at a time (SLICES: a graphics chip fetches and stores the whole picture for each, however few
// rows are drawn, so slivers every frame cost far more than the clouds do), and a new one is finished every `period` seconds. In between, the page slides the
// last two along with that layer's wind and fades from one to the other.
const SLICES = 24;
export const VIEW = { west: -64, east: 34, top: 52 }; // degrees from straight ahead, and up

// The last tatters of a cloud's edge, finer than its panorama can hold, -0.5 to 0.5 or so. Their size is
// by how they look from here, as big up as across: laid out on the ground, so far off and so aslant,
// they'd all flatten into level streaks. They go with the wind for a while, and as they'd begin to
// stretch, others have faded in for them. `p`: the place; sizes in radians. Needs noise().
export const TATTERS_GLSL = `
  float tattersOnce(vec3 p, vec3 sizes, float seed) {
    vec2 q = vec2(atan(p.x, -p.z), atan(p.y, length(p.xz))) + seed * vec2(1.7, 2.3);
    q += (vec2(noise(q / (sizes.x * 2.2)), noise(q / (sizes.x * 2.2) + 40.0)) - 0.5) * sizes.x * 1.1;
    return (noise(q / sizes.x) - 0.5) + (noise(q / sizes.y + 9.0) - 0.5) * 0.62 + (noise(q / sizes.z + 3.0) - 0.5) * 0.36;
  }
  float tatters(vec3 p, vec3 wind, float time, vec3 sizes) {
    float turn = time / 18.0, a = fract(turn), b = fract(turn + 0.5), much = 1.0 - abs(a * 2.0 - 1.0);
    float one = tattersOnce(p - wind * (a - 0.5) * 18.0, sizes, mod(floor(turn), 61.0)), two = tattersOnce(p - wind * (b - 0.5) * 18.0, sizes, mod(floor(turn + 0.5), 61.0) + 0.5);
    return (one * much + two * (1.0 - much)) / sqrt(much * much + (1.0 - much) * (1.0 - much));
  }`;

export const PANORAMA_GLSL = `
  vec2 spot(vec3 d) {
    float bearing = degrees(atan(d.x, -d.z)), up = degrees(asin(clamp(d.y, -1.0, 1.0)));
    return vec2((bearing - ${VIEW.west.toFixed(1)}) / ${(VIEW.east - VIEW.west).toFixed(1)}, clamp(pow(max(up, 0.0) / ${VIEW.top.toFixed(1)}, 0.7), 0.0006, 0.9994));
  }
  // The other way: where a point of the panorama looks.
  vec3 looking(vec2 at) {
    float bearing = radians(mix(${VIEW.west.toFixed(1)}, ${VIEW.east.toFixed(1)}, at.x)), up = radians(pow(at.y, 1.0 / 0.7) * ${VIEW.top.toFixed(1)});
    return vec3(sin(bearing) * cos(up), sin(up), -cos(bearing) * cos(up));
  }
  // Four, exactly a point apart: whatever alternates from point to point cancels.
  vec4 fourTimes(sampler2D sky, vec2 at, vec2 texel) {
    vec2 o = 0.5 * texel, u = vec2(o.x, -o.y);
    return (texture2D(sky, at - o) + texture2D(sky, at + o) + texture2D(sky, at - u) + texture2D(sky, at + u)) * 0.25;
  }`;

const vertexShader = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const skyPass = (fragmentShader, uniforms) => new FullScreenQuad(new THREE.ShaderMaterial({
  vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
}));

export function into(renderer, draw) {
  const { autoClear } = renderer;
  const target = renderer.getRenderTarget();
  renderer.autoClear = false;
  draw();
  renderer.setRenderTarget(target);
  renderer.autoClear = autoClear;
}

// `march`: a skyPass whose shader draws the layer at its `time` uniform. `delay`: how far into its
// period it starts, so that two layers don't change over together.
export function createPanorama({ march, width, period, delay = 0 }) {
  const height = Math.round(width * 0.42);
  const skies = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false }));
  const uniforms = {
    before: { value: skies[0].texture },
    after: { value: skies[1].texture },
    blend: { value: new THREE.Vector3() }, // seconds since each was drawn, and how far from one to the other
    texel: { value: new THREE.Vector4() }, // a point's size in each
  };
  let row = 0; // of the one being drawn
  let slices = 0; // drawn, ever
  let clock = 0;
  let turned = 0;
  let span = period - delay;
  // The part of it on the screen, as shares of its width and height: from, to, up to. The rest isn't
  // worked out. `area`: the one being drawn's; `covered`: what the one shown holds.
  const ALL = [0, 1, 1];
  let wanted = ALL;
  let area = ALL;
  let covered = ALL;
  let hurry = 0; // how many are still to be drawn quickly, the view having opened onto what's missing
  const drawnAt = [0, 0, 0]; // the moment each shows: before, after, next

  const done = () => row / Math.ceil(skies[2].height * area[2]);
  const drawRows = (renderer, share) => into(renderer, () => {
    const { width: across, height: tall } = skies[2];
    const [from, to, up] = area;
    const need = Math.ceil(tall * up);
    const rows = Math.min(Math.ceil(need * share), need - row);
    march.material.uniforms.time.value = drawnAt[2];
    skies[2].scissorTest = true;
    skies[2].scissor.set(Math.floor(across * from), row, Math.ceil(across * (to - from)), rows);
    renderer.setRenderTarget(skies[2]);
    march.render(renderer);
    row += rows;
    slices += 1;
    if (row >= need) row = tall;
  });
  const measure = () => {
    const [before, after] = [uniforms.before, uniforms.after].map(({ value }) => skies.find((sky) => sky.texture === value));
    uniforms.texel.value.set(1 / before.width, 1 / before.height, 1 / after.width, 1 / after.height);
  };
  const turn = (at, next) => {
    skies.push(skies.shift());
    drawnAt.shift();
    drawnAt.push(at + next);
    uniforms.before.value = skies[0].texture;
    uniforms.after.value = skies[1].texture;
    measure();
    row = 0;
    covered = area;
    area = wanted;
    if (hurry) hurry -= 1;
    turned = at;
    span = next;
  };

  const aim = (at) => {
    const mix = Math.min(1, Math.max(0, (at - turned) / span));
    uniforms.blend.value.set(at - drawnAt[0], at - drawnAt[1], mix * mix * (3 - 2 * mix));
  };

  return {
    uniforms,
    get slices() { return slices; },
    // The first and the one after it, a share at a time so the page stays responsive: with both there, the page
    // opens with nothing to catch up on. Only what `see` has asked for, so tell it first.
    prepare: async (renderer, pause, stopped) => {
      skies.forEach((sky) => renderer.initRenderTarget(sky));
      const whole = async () => {
        while (row < height && !stopped()) {
          drawRows(renderer, 1 / 6);
          await pause();
        }
      };
      area = wanted;
      await whole();
      if (stopped()) return;
      turn(0, period - delay);
      await whole();
      if (stopped()) return;
      // Only the one to start with: shown until the next is done.
      uniforms.before.value = skies[1].texture;
      measure();
    },
    // Which part of the sky the view takes in: bearings from and to, and how high, in degrees.
    see: (west, east, top) => {
      const x = (bearing) => THREE.MathUtils.clamp((bearing - VIEW.west) / (VIEW.east - VIEW.west), 0, 1);
      const [from, to, up] = [x(west), x(east), Math.min(1, Math.max(0, top / VIEW.top) ** 0.7)];
      // In steps, so the view's swaying changes nothing.
      const step = 1 / 32;
      wanted = [Math.floor(from / step) * step, Math.ceil(to / step) * step, Math.min(1, Math.ceil(up / step) * step)];
      if (!hurry && (wanted[0] < Math.min(covered[0], area[0]) || wanted[1] > Math.max(covered[1], area[1]) || wanted[2] > Math.max(covered[2], area[2]))) {
        area = wanted;
        row = 0;
        hurry = 2;
      }
    },
    update: (renderer, step, busy = false) => {
      clock += step;
      const quick = hurry ? 0.5 : span;
      // As much as should be done by now, a slice at a time, but for a frame with something else to draw.
      const due = (clock - turned) / (quick * 0.9);
      if (row < skies[2].height && done() < due && !(busy && done() + 1.5 / SLICES > due)) drawRows(renderer, hurry ? 0.5 : 1 / SLICES);
      if (row >= skies[2].height && clock - turned >= quick) turn(clock, hurry > 1 ? 0.5 : period);
      aim(clock);
    },
    // All of the next one at once, for timing it.
    whole: (renderer) => { row = 0; drawRows(renderer, 1); },
    dispose: () => {
      skies.forEach((sky) => sky.dispose());
      march.material.dispose();
      march.dispose();
    },
  };
}
