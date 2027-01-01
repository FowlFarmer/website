import * as THREE from 'three';
import { createDuskClouds } from './duskClouds.js';
import { PHOTO_GLSL, photoTexture } from './duskPhoto.js';
import { LOW_CLOUD_GLSL, REACH } from './lowCloud.js';
import { NOISE_GLSL, noiseUniform } from './noiseTile.js';
import { PANORAMA_GLSL, TATTERS_GLSL } from './skyPanorama.js';

// The home scene's sky: a photographed evening's clouds, drifting (duskPhoto.js), sinking at the horizon
// into the haze of a dusk gradient (violet overhead to peach, brightest toward the sunset off to the right).

// The gradient alone, for anything that fades into the sky or reflects it: the terrain's haze
// (fujiTerrain.js) and the wet ground (lotSurface.js).
export const DUSK_GLSL = /* glsl */ `
  const vec3 SUNSET = vec3(0.86, 0.0, -0.51);
  vec3 duskGradient(vec3 dir) {
    float up = max(dir.y, 0.0);
    float toward = dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-5), SUNSET) * 0.5 + 0.5;
    vec3 high = vec3(0.050, 0.082, 0.235);
    vec3 middle = vec3(0.215, 0.165, 0.375);
    vec3 low = mix(vec3(0.46, 0.235, 0.36), vec3(0.74, 0.31, 0.33), toward);
    vec3 horizon = mix(vec3(0.62, 0.33, 0.33), vec3(1.25, 0.56, 0.30), toward * toward);
    vec3 color = mix(horizon, low, smoothstep(0.0, 0.13, up));
    color = mix(color, middle, smoothstep(0.07, 0.36, up));
    return mix(color, high, smoothstep(0.26, 0.74, up));
  }
  // The air between here and something: how much of its colour is left (blue goes first), and what
  // the air itself glows with, which is the sky it stands against. km: how far; y0, y1: heights
  // above the eye at each end, in km. The air thins with height, haze sooner than the rest.
  vec3 airLeft(float km, float y0, float y1) {
    float dy = abs(y1 - y0) < 0.01 ? 0.01 : y1 - y0;
    float air = (exp(-y0 / 7.5) - exp(-y1 / 7.5)) * 7.5 / dy, haze = (exp(-y0 / 0.62) - exp(-y1 / 0.62)) * 0.62 / dy;
    return exp(-km * (vec3(0.0048, 0.0090, 0.0175) * air + vec3(0.0135, 0.0150, 0.0175) * haze));
  }
  vec3 airGlow(vec3 dir) {
    vec3 behind = duskGradient(vec3(dir.x, max(dir.y, 0.0) * 0.6 + 0.012, dir.z));
    return behind * vec3(0.44, 0.50, 0.74) + vec3(0.004, 0.016, 0.078);
  }
  // The plain below the horizon, hazy far off and dark close by.
  vec3 duskLand(vec3 dir) {
    return mix(vec3(0.150, 0.098, 0.165), vec3(0.026, 0.024, 0.042), 1.0 - smoothstep(-0.16, -0.006, dir.y));
  }
`;

// The sky's film grain, which also hides the steps between its shades.
const GRAIN_GLSL = `
  float grain(vec2 at, float seconds) {
    vec3 q = fract(vec3((at + fract(seconds) * 61.0).xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return (fract((q.x + q.y) * q.z) - 0.5) / 128.0;
  }`;

export function createDuskSky(cloudMap, { small = false } = {}) {
  const clouds = createDuskClouds({ small });
  const shared = clouds.low.uniforms;
  const uniforms = {
    uPhoto: { value: photoTexture(cloudMap) },
    uNoise: noiseUniform(),
    uSummit: { value: clouds.low.summit },
    ...shared,
    uTime: { value: 0 },
    uUnproject: { value: new THREE.Matrix4() },
    uTurn: { value: new THREE.Matrix4() },
  };
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform mat4 uUnproject;
      uniform mat4 uTurn;
      varying vec3 vRay;
      void main() {
        vec4 far = uUnproject * vec4(position.xy, 1.0, 1.0);
        vRay = mat3(uTurn) * (far.xyz / far.w);
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uSummit;
      varying vec3 vRay;
      ${DUSK_GLSL}
      ${GRAIN_GLSL}
      ${PANORAMA_GLSL}
      ${NOISE_GLSL}
      ${TATTERS_GLSL}
      ${PHOTO_GLSL}
      ${LOW_CLOUD_GLSL}
      void main() {
        vec3 dir = normalize(vRay);
        // Nothing up there to work out for what lies below the horizon.
        if (dir.y < -0.007) {
          gl_FragColor = vec4(duskLand(dir), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }
        vec3 color = photoSky(dir, uTime);
        // The horizon's haze, over the clouds' feet; below it, dark land.
        color = mix(color, duskGradient(vec3(dir.x, 0.012, dir.z)), 0.80 * exp(-max(dir.y, 0.0) * 24.0));
        color = mix(color, duskLand(dir), 1.0 - smoothstep(-0.007, 0.001, dir.y));
        // The mountain's own cloud, no higher than it, about it and upwind of it: elsewhere, it's the photograph's.
        vec2 ahead = normalize(uSummit), level = normalize(dir.xz);
        float aside = dot(level, vec2(-ahead.y, ahead.x));
        float about = (1.0 - smoothstep(0.085, 0.150, dir.y)) * smoothstep(0.80, 0.90, dot(level, ahead)) * (1.0 - smoothstep(0.22, 0.35, aside));
        if (about > 0.0) {
          vec4 low = lowCloud(dir, 1000.0) * about;
          color = color * (1.0 - low.a) + low.rgb;
        }
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += grain(gl_FragCoord.xy, uTime);
      }`,
    depthWrite: false,
  }));
  mesh.frustumCulled = false;
  // After the mountain, and at the back of the depth buffer: none of it is drawn behind there.
  mesh.renderOrder = -15;
  const seeClouds = () => {
    // All the sky the mountain's own cloud can be in, whatever the view: were it only what's on the screen, a
    // quick look round would find some missing, and it'd be drawn again in a rush, for all to see.
    const { x, y } = clouds.low.summit;
    const bearing = Math.atan2(x, -y);
    clouds.see(THREE.MathUtils.radToDeg(bearing + Math.atan(REACH.west)), THREE.MathUtils.radToDeg(bearing + Math.atan(REACH.east)), 10);
  };
  mesh.onBeforeRender = (renderer, scene, camera) => {
    uniforms.uUnproject.value.copy(camera.projectionMatrixInverse);
    uniforms.uTurn.value.copy(camera.matrixWorld);
    seeClouds();
  };
  return {
    mesh,
    // The low cloud is drawn over the mountain too (fujiTerrain.js), with these, and gathers round it.
    low: clouds.low,
    // Once the mountain's placed (fujiTerrain.js): its cloud's drawn only where it can be.
    prepare: (renderer, stopped) => {
      seeClouds();
      return clouds.prepare(renderer, stopped);
    },
    update: (renderer, seconds) => { uniforms.uTime.value = seconds; clouds.update(renderer, seconds); },
    dispose: clouds.dispose,
  };
}
