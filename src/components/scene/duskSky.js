import * as THREE from 'three';
import { CLOUDS_GLSL, createDuskClouds } from './duskClouds.js';
import { LOW_CLOUD_GLSL } from './lowCloud.js';

// The home scene's sky: a dusk gradient (violet overhead to peach at the horizon, brightest toward
// the sunset off to the right) behind clouds with real depth (duskClouds.js), which lie where they
// did in a Poly Haven panorama. That's kept as how much brighter or darker each point is than the
// sky around it (scripts/assets/bake-dusk-sky.mjs).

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

export function createDuskSky(cloudMap, { small = false } = {}) {
  cloudMap.wrapS = THREE.MirroredRepeatWrapping;
  cloudMap.colorSpace = THREE.NoColorSpace;
  const clouds = createDuskClouds(cloudMap, { small });
  const shared = clouds.low.uniforms;
  const uniforms = {
    ...clouds.uniforms,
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
      varying vec3 vRay;
      ${DUSK_GLSL}
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      ${CLOUDS_GLSL}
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
        vec4 cloud = cloudsAt(dir);
        // The far ones sink into the glow.
        cloud *= 1.0 - 0.55 * exp(-max(dir.y, 0.0) * 13.0);
        vec3 color = duskGradient(dir) * (1.0 - cloud.a) + cloud.rgb;
        // The horizon's haze, over the clouds' feet; below it, dark land.
        color = mix(color, duskGradient(vec3(dir.x, 0.012, dir.z)), 0.72 * exp(-max(dir.y, 0.0) * 21.0));
        color = mix(color, duskLand(dir), 1.0 - smoothstep(-0.007, 0.001, dir.y));
        vec4 low = lowCloud(dir, 1000.0);
        color = color * (1.0 - low.a) + low.rgb;
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 128.0;
      }`,
    depthWrite: false,
  }));
  mesh.frustumCulled = false;
  // After the mountain, and at the back of the depth buffer: none of it is drawn behind there.
  mesh.renderOrder = -15;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    uniforms.uUnproject.value.copy(camera.projectionMatrixInverse);
    uniforms.uTurn.value.copy(camera.matrixWorld);
  };
  return {
    mesh,
    // The low cloud is drawn over the mountain too (fujiTerrain.js), with these, and gathers round it.
    low: clouds.low,
    prepare: clouds.prepare,
    update: (renderer, seconds) => { uniforms.uTime.value = seconds; clouds.update(renderer, seconds); },
    dispose: clouds.dispose,
  };
}
