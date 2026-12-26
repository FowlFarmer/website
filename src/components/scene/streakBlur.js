import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// The flight between the two skies (journey.js): Yosemite to Japan in a moment, skimming the cloud tops.
// What's on screen is drawn out sideways, longer and longer, till nothing's left but streaks going by: fine
// and slow along the horizon, thick and fast close above and below. Among them one sky's streaks give way to
// the other's (fadeLayer.js, in these same lanes), which draw in again as it brakes, and become it.
// `flown`: how far it has gone, in screens; the clouds go by the other way.
export const STREAK_GLSL = `
  uniform float flown;
  const float HORIZON = 0.46;
  float grain(vec2 p) {
    vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  // Lanes across the screen, packed towards the horizon.
  float laneOf(float y) {
    float off = y - HORIZON;
    return sign(off) * log(1.0 + 9.0 * abs(off));
  }
  // One lane's streaks at x, 0 to 1. Its speed is its own, so none is sheared as it goes.
  float lane(float n, float x, float many, float longer) {
    float off = (exp(abs(n + 0.5) / many) - 1.0) / 9.0;
    float along = (x + flown * (0.25 + 1.7 * off) * (0.8 + 0.4 * grain(vec2(n, 5.0)))) / longer + 40.0 * grain(vec2(n, many));
    float cell = floor(along), at = along - cell;
    return mix(grain(vec2(cell, n)), grain(vec2(cell + 1.0, n)), at * at * (3.0 - 2.0 * at));
  }
  float lanes(vec2 p, float many, float longer) {
    float v = laneOf(p.y) * many, n = floor(v), at = v - n;
    return mix(lane(n, p.x, many, longer), lane(n + 1.0, p.x, many, longer), at * at * (3.0 - 2.0 * at));
  }`;

const TAPS = 12;
const REACH = 0.8; // of the screen's width, how far a pixel's drawn out at the most
// Each pass fills the gaps the next one leaves.
const SPANS = [1 / (TAPS * TAPS), 1 / TAPS, 1];
// Narrower across, where it's all blur; finer up and down, where the streaks' edges are.
const ACROSS = 0.25;
const DOWN = 0.5;

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export function createStreakBlur(renderer) {
  const size = new THREE.Vector2();
  let drawn = null; // the screen as it was drawn
  const buffers = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }));
  const make = (uniforms, fragmentShader) => new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader: STREAK_GLSL + fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const smear = make({ tFrom: { value: null }, reach: { value: 0 }, flown: { value: 0 } }, `
    uniform sampler2D tFrom;
    uniform float reach;
    varying vec2 vUv;
    void main() {
      // The nearer ones run longer.
      float far = reach * (0.4 + 0.8 * abs(vUv.y - HORIZON) + 0.4 * grain(vec2(floor(laneOf(vUv.y) * 40.0), 3.0)));
      vec3 sum = vec3(0.0);
      for (int i = 0; i < ${TAPS}; i++) {
        float x = vUv.x + far * ((float(i) + 0.5) / ${TAPS}.0 - 0.5);
        // Off the side of the screen, the picture turns back.
        sum += texture2D(tFrom, vec2(1.0 - abs(1.0 - abs(x)), vUv.y)).rgb;
      }
      gl_FragColor = vec4(sum / ${TAPS}.0, 1.0);
    }`);
  const finish = make({ tDrawn: { value: null }, tSmeared: { value: null }, amount: { value: 0 }, flown: { value: 0 } }, `
    uniform sampler2D tDrawn, tSmeared;
    uniform float amount;
    varying vec2 vUv;
    void main() {
      float y = vUv.y;
      float broad = lanes(vUv, 5.0, 0.9);
      float middle = lanes(vUv, 21.0, 0.7);
      float fine = lanes(vUv, 70.0, 0.5);
      float all = amount * amount;
      // Each takes its colour from a little above or below, so that neighbours differ.
      float from = y + all * (0.16 * (broad - 0.5) + 0.12 * (middle - 0.5) + 0.05 * (fine - 0.5));
      vec3 streaks = texture2D(tSmeared, vec2(vUv.x, 1.0 - abs(1.0 - abs(from)))).rgb;
      float light = 0.34 * (broad - 0.5) + 0.36 * (middle - 0.5) + 0.26 * (fine - 0.5);
      streaks *= 1.0 + all * light;
      // The odd one catches the sun.
      streaks *= 1.0 + all * 0.28 * smoothstep(0.62, 1.0, middle * 0.6 + fine * 0.4);
      vec3 sharp = texture2D(tDrawn, vUv).rgb;
      gl_FragColor = vec4(mix(sharp, streaks, smoothstep(0.0, 0.3, amount)), 1.0);
    }`);
  const quad = new FullScreenQuad(smear);
  const pass = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    quad.render(renderer);
  };
  const fit = () => {
    renderer.getDrawingBufferSize(size);
    if (drawn && drawn.image.width === size.x && drawn.image.height === size.y) return;
    drawn?.dispose();
    drawn = new THREE.FramebufferTexture(size.x, size.y);
    drawn.minFilter = THREE.LinearFilter;
    drawn.magFilter = THREE.LinearFilter;
    buffers.forEach((buffer) => buffer.setSize(Math.max(1, Math.round(size.x * ACROSS)), Math.max(1, Math.round(size.y * DOWN))));
  };
  return {
    // Over the whole canvas, once all else is drawn. `amount`: 0 (none) to 1 (nothing but streaks).
    render: (amount, flown) => {
      fit();
      renderer.copyFramebufferToTexture(drawn);
      let from = drawn;
      SPANS.forEach((span, i) => {
        smear.uniforms.tFrom.value = from;
        smear.uniforms.reach.value = REACH * 2 * amount * amount * span;
        pass(smear, buffers[i % 2]);
        from = buffers[i % 2].texture;
      });
      Object.assign(finish.uniforms.tDrawn, { value: drawn });
      Object.assign(finish.uniforms.tSmeared, { value: from });
      finish.uniforms.amount.value = amount;
      finish.uniforms.flown.value = flown;
      pass(finish, null);
    },
    dispose: () => {
      drawn?.dispose();
      buffers.forEach((buffer) => buffer.dispose());
      smear.dispose();
      finish.dispose();
      quad.dispose();
    },
  };
}
