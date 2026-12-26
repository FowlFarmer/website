import * as THREE from 'three';

// One wind for all it moves on the ground: it comes in gusts that travel across from the left, so the
// washing on one house lifts a moment before the next one's, then the trees, then the shop's banners.
export const windTime = { value: 0 }; // seconds; stopped where motion's unwelcome
export const GUST_GLSL = `
  uniform float uWind;
  float gust(float x, float late) { // 0 to 1, at x metres across
    float t = uWind - late, a = t * 0.62 - x * 0.055, b = t * 0.23 - x * 0.021;
    float swell = 0.5 + 0.5 * sin(a + 1.3 * sin(b));
    return clamp(0.18 + 0.82 * swell * (0.55 + 0.45 * sin(b * 1.7 + 2.0)), 0.0, 1.0);
  }`;
// How cloth hung by its top hangs in it: `down` metres below where it's held. Along the wind, up, and how
// much its folds are turned to the light.
export const CLOTH_GLSL = `
  vec3 blown(float x, float down, float own) {
    float g = gust(x, own * 0.7);
    float swing = 0.62 * g * g + 0.20 * (0.25 + g) * sin(uWind * (1.5 + own) + own * 40.0);
    float ripple = (0.15 + g) * sin(uWind * (5.0 + own * 2.0) + x * 6.0 - down * 5.5 + own * 60.0);
    return vec3(down * (swing + 0.09 * ripple), down * (0.45 * swing * swing + 0.05 * ripple), ripple * min(down * 1.6, 1.0));
  }`;

const spot = ([x, y, z]) => new THREE.Vector3(x, z, -y);

// A stove's smoke, from each flue: thin, leaning with the wind, gone within a few metres.
export function createSmoke(flues) {
  const position = []; const uv = []; const own = []; const index = [];
  flues.forEach(([, ...at], i) => {
    const { x, y, z } = spot(at);
    [[-0.5, 0], [5.5, 0], [5.5, 4.6], [-0.5, 4.6]].forEach(([u, v]) => { position.push(x + u, y + v - 0.1, z + 0.5); uv.push(u, v); own.push(i * 7.3, x); });
    index.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('aOwn', new THREE.Float32BufferAttribute(own, 2));
  geometry.setIndex(index);
  const smoke = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    name: 'Smoke', uniforms: { uWind: windTime }, transparent: true, depthWrite: false,
    vertexShader: `attribute vec2 aOwn; varying vec2 vAt; varying vec2 vOwn;
      void main() { vAt = uv; vOwn = aOwn; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `${GUST_GLSL}
      varying vec2 vAt; varying vec2 vOwn;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float up = max(vAt.y, 0.0), t = uWind + vOwn.x * 9.0;
        float lean = up * (0.35 + 0.55 * gust(vOwn.y, up * 0.7)) + 0.10 * up * sin(t * 0.9 - up * 1.6);
        float wide = 0.07 + 0.16 * up;
        float across = (vAt.x - lean) / wide;
        vec2 q = vec2(vAt.x - lean, up - t * 0.85) * 2.2 + vOwn.x;
        float curl = noise(q) * 0.6 + noise(q * 2.3 + 5.0) * 0.4;
        float a = exp(-across * across * 1.3) * smoothstep(0.18, 0.72, curl) * smoothstep(0.0, 0.15, up) * pow(max(1.0 - up / 4.4, 0.0), 1.6) * 0.62;
        gl_FragColor = vec4(vec3(0.27, 0.20, 0.28), a);
        #include <colorspace_fragment>
      }`,
  }));
  smoke.renderOrder = -0.5;
  smoke.frustumCulled = false;
  return smoke;
}

// A few crows on their way home to the hills, as every evening; then the sky's empty for a while.
export function createCrows() {
  const position = []; const bird = []; const index = [];
  const BIRDS = [[0, 0, 0], [-3.4, 1.3, 0.31], [-6.2, -0.8, 0.77], [-9.6, 2.2, 0.12], [-15.5, 0.4, 0.55], [-17.9, 1.9, 0.9]];
  // body: beak, back, tail; wings: root fore and aft, wrist, tip. The first number's across, the third how far out on a wing.
  const SHAPE = [[0.26, 0, 0], [0.02, 0.05, 0], [-0.30, 0.0, 0], [0.02, -0.05, 0], [0.12, 0.02, 0.02], [-0.10, 0.02, 0.02], [0.13, 0.02, 0.28], [-0.09, 0.02, 0.26], [-0.04, 0.02, 0.56]];
  BIRDS.forEach(([x, y, own], i) => {
    [1, -1].forEach((side, k) => {
      SHAPE.forEach(([a, b, out]) => { position.push(a, b, out * side); bird.push(x, y, own); });
      const n = (i * 2 + k) * SHAPE.length;
      index.push(...[0, 1, 2, 0, 2, 3, 4, 5, 7, 4, 7, 6, 6, 7, 8].map((v) => n + v));
    });
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aBird', new THREE.Float32BufferAttribute(bird, 3));
  geometry.setIndex(index);
  const crows = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    name: 'Crows', uniforms: { uWind: windTime }, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    vertexShader: `uniform float uWind; attribute vec3 aBird;
      void main() {
        float own = aBird.z, t = mod(uWind + 34.0, 64.0), glide = smoothstep(0.55, 0.8, sin(uWind * 0.55 + own * 17.0));
        float beat = sin(uWind * (17.0 + own * 3.0) + own * 40.0) * (1.0 - glide) + 0.22 * glide;
        float out_ = abs(position.z), lift = out_ * beat * (0.75 + out_ * 0.6);
        vec3 at = vec3(position.x, position.y + lift, position.z * sqrt(max(1.0 - beat * beat * 0.5, 0.1)));
        at.y -= 0.04 * beat;
        // Seen a little from under and to one side.
        at = vec3(at.x + at.z * 0.72, at.y + at.z * 0.10, at.z);
        vec3 way = vec3(-78.0 + t * 5.2, 14.5 + t * 0.10, -34.0);
        way += vec3(aBird.x + 0.8 * sin(uWind * 0.35 + own * 20.0), aBird.y + 0.6 * sin(uWind * 0.5 + own * 11.0), aBird.y * 2.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(way + at * 1.05, 1.0);
      }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.045, 0.03, 0.05, 0.92);\n#include <colorspace_fragment>\n}',
  }));
  crows.renderOrder = -0.4;
  crows.frustumCulled = false;
  return crows;
}
