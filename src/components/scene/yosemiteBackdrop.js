import * as THREE from 'three';
import BAKE from './yosemiteBake.json';
import { createYosemiteClouds, EVENING } from './yosemiteClouds.js';

// The quests page's backdrop: the view from Yosemite Point at sunset, Half Dome 5.4 km off
// (docs/yosemite-point-plan.md). A real mesh of the valley, in metres about the viewpoint (x east,
// y up, z south), wearing a picture of its own path-traced light: scripts/assets/build-yosemite.py
// renders it from the viewpoint, and the shader projects it back from there. Nothing is lit here,
// so it costs two draws, the sky then the terrain, and a sliver of new cloud. It draws in its own scene, with its own camera.
const HALF_DOME = 104; // its bearing from the viewpoint, in degrees
// The lens: a long one, so Half Dome looms. Wide screens never see past MAX_WIDTH (the baked
// picture's reach), narrow ones never less than MIN_WIDTH (degrees across).
const FOV = 22;
const MIN_WIDTH = 19.5;
const MAX_WIDTH = 54;
const PITCH = 0.9;
// Where Half Dome stands across the screen (-1 to 1): right of the quest card, or centred on a phone.
const DOME_ACROSS = 0.17;
// How far the sway moves the viewpoint (metres), which slides the near ridges over the far ones.
const STEP = { across: 11, up: 5 };

const radians = THREE.MathUtils.degToRad;
const degrees = THREE.MathUtils.radToDeg;

// Aims a camera along a bearing and a pitch.
function aim(camera, bearing, pitch) {
  camera.rotation.set(radians(pitch), radians(-bearing), 0, 'YXZ');
}

// A lens's slight darkening towards the corners.
const LENS = `uniform vec2 screen;
  float lens() {
    vec2 off = gl_FragCoord.xy / screen - 0.5;
    return 1.0 - 0.20 * dot(off, off) * dot(off, off) * 4.0;
  }`;

const skyVertex = `
  uniform mat4 toWorld;
  uniform mat4 fromClip;
  varying vec3 vRay;
  void main() {
    vec4 far = fromClip * vec4(position.xy, 1.0, 1.0);
    vRay = mat3(toWorld) * (far.xyz / far.w);
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }`;
const skyFragment = `
  varying vec3 vRay;
  LENS
  ${EVENING}
  void main() {
    vec3 color = evening(normalize(vRay)) * lens();
    // A grain finer than the screen's own steps of colour, so its gradients don't band.
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    gl_FragColor = vec4(color + (grain - 0.5) / 255.0, 1.0);
  }`;

const terrainVertex = `
  uniform mat4 bake;
  varying vec4 vBaked;
  varying vec3 vPlace;
  void main() {
    vec4 place = modelMatrix * vec4(position, 1.0);
    vBaked = bake * place;
    vPlace = place.xyz;
    gl_Position = projectionMatrix * viewMatrix * place;
  }`;
// Its light is all baked; only the mist that settles on the valley's floor moves.
const terrainFragment = `
  precision highp sampler3D;
  uniform sampler2D light;
  uniform sampler3D noise;
  uniform vec2 drift; // metres the cloud has blown
  uniform float time; // the clouds' own
  uniform float mist;
  varying vec3 vPlace;
  varying vec4 vBaked;
  float soft(vec3 p) { return texture(noise, p).a; }
  LENS
  uniform float below;
  uniform float glow;
  void main() {
    vec2 at = vBaked.xy / vBaked.w * 0.5 + 0.5;
    vec4 baked = texture2D(light, vec2(at.x, (at.y - below) / (1.0 - below)));
    vec3 color = baked.rgb;
    // The alpenglow: sunlit rock (the warm part of the picture), gold to orange, deepening as it comes.
    float sunlit = smoothstep(0.17, 0.42, color.r - color.b);
    // Rock out of the sun is never grey: plum where it's dark, rosy where it's pale. (Green things keep theirs.)
    float rock = smoothstep(-0.05, 0.0, color.r - color.g) * (1.0 - sunlit);
    color *= mix(vec3(1.0), mix(vec3(0.98, 0.97, 0.96), vec3(1.02, 0.90, 0.74), glow), sunlit);
    float pale = dot(color, vec3(0.3, 0.6, 0.1)), light_ = smoothstep(0.15, 0.62, pale);
    vec3 rosy = (color * 0.35 + pale * mix(vec3(1.17, 0.885, 1.06), vec3(1.22, 0.915, 0.90), light_) * 0.65) * mix(0.86, 1.02, light_);
    // Less of it far off, where the blue is the air's own (Rayleigh's, baked in: build-yosemite.py's AIR).
    color = mix(color, rosy, rock * (1.0 - 0.35 * smoothstep(3500.0, 10000.0, length(vPlace))));

    float low = smoothstep(-520.0, -860.0, vPlace.y) * (1.0 - exp(-length(vPlace) / 2600.0));
    float wisp = texture(noise, vec3((vPlace.xz - drift * 0.12) / 5200.0, vPlace.y / 2600.0 + time * 0.0006)).a;
    color = mix(color, vec3(0.42, 0.46, 0.60), low * smoothstep(0.36, 0.70, wisp) * mist);
    // How much of this is mountain, not the sky behind its trees (kept off zero in the file).
    color *= lens();
    gl_FragColor = vec4(color, clamp((baked.a - 0.15) / 0.85, 0.0, 1.0));
  }`;

// How far either way the picture reaches, in degrees, less a little.
const REACH = THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(BAKE.fov / 2)) * (BAKE.width / BAKE.height))) - 0.7;
// How far down, less a little.
export const PICTURE_FOOT = BAKE.pitch - BAKE.fov / 2 + 0.3;
// Eases to a stop short of `most`, instead of running into it.
const SOFT = 0.8;
const upTo = (value, most) => (value > most + 20 * SOFT ? most : most - SOFT * Math.log1p(Math.exp((most - value) / SOFT)));
// The nearest bearing to look on that keeps the view, `side` degrees either way of it, within the picture.
export function withinPicture(bearing, side) {
  const most = Math.max(REACH - side, 0);
  return BAKE.yaw - upTo(-upTo(bearing - BAKE.yaw, most), most);
}

// `terrain` is the loaded glb; `light` its picture; `sunset` the high, far sky.
export function createYosemiteBackdrop({ terrain, light, sunset, anisotropy = 1, mobile = false }) {
  // The picture holds finished screen colours: sampled and written untouched.
  light.colorSpace = THREE.NoColorSpace;
  light.anisotropy = Math.min(anisotropy, 4);

  const clouds = createYosemiteClouds({ size: mobile ? 1600 : 3840, sunset });
  const screen = new THREE.Vector2(1, 1);
  const scene = new THREE.Scene();
  // Whatever it's drawn into: the screen, or a buffer while it fades in.
  scene.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    if (target) screen.set(target.width, target.height);
    else renderer.getDrawingBufferSize(screen);
  };
  const camera = new THREE.PerspectiveCamera(FOV, 1, 40, 20000);
  const baked = new THREE.PerspectiveCamera(BAKE.fov, BAKE.width / BAKE.height, 10, 30000);
  aim(baked, BAKE.yaw, BAKE.pitch);
  baked.updateMatrixWorld();

  const heavens = new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)),
    new THREE.ShaderMaterial({
      uniforms: { screen: { value: screen }, ...clouds.uniforms, toWorld: { value: camera.matrixWorld }, fromClip: { value: camera.projectionMatrixInverse } },
      vertexShader: skyVertex,
      fragmentShader: skyFragment.replace('LENS', LENS),
      depthWrite: false,
      depthTest: false,
      transparent: true,
      toneMapped: false,
    }),
  );
  heavens.frustumCulled = false;
  // Behind the terrain, whose treetops let it through.
  heavens.renderOrder = -1;
  const ground = new THREE.ShaderMaterial({
    uniforms: { screen: { value: screen }, light: { value: light }, noise: clouds.uniforms.noise, time: clouds.uniforms.clock, drift: { value: new THREE.Vector2() }, mist: { value: 0.5 }, below: { value: 0 }, glow: { value: 1 }, bake: { value: new THREE.Matrix4().multiplyMatrices(baked.projectionMatrix, baked.matrixWorldInverse) } },
    vertexShader: terrainVertex,
    fragmentShader: terrainFragment.replace('LENS', LENS),
    transparent: true,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  // The wide screens' picture stops short of the bottom (optimize-yosemite.mjs).
  ground.uniforms.below.value = mobile ? 0 : 1 - (BAKE.crop ?? 1);
  terrain.scene.traverse((object) => {
    if (!object.isMesh) return;
    object.material.dispose();
    object.material = ground;
    object.frustumCulled = false;
  });
  scene.add(terrain.scene, heavens);

  let bearing = HALF_DOME;
  const setAspect = (aspect) => {
    const across = (fov) => 2 * degrees(Math.atan(Math.tan(radians(fov / 2)) * aspect));
    const fovFor = (width) => 2 * degrees(Math.atan(Math.tan(radians(width / 2)) / aspect));
    const width = across(FOV);
    camera.fov = width < MIN_WIDTH ? fovFor(MIN_WIDTH) : width > MAX_WIDTH ? fovFor(MAX_WIDTH) : FOV;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const dome = DOME_ACROSS * THREE.MathUtils.smoothstep(aspect, 0.7, 1.4);
    bearing = HALF_DOME - degrees(Math.atan(dome * Math.tan(radians(across(camera.fov) / 2))));
  };
  setAspect(16 / 9);

  // `look`: how the camera on the ledge has turned (kitsuneRig.js's turnCamera): `across` and `up`,
  // radians right and up; `x` and `y`, the sway behind it. `lens`: how many times more that camera
  // magnifies than this one, so the mountains slide past the ledge as far as they would through
  // its lens: one camera, not two. `time` in seconds. `glow`:
  // how far the alpenglow has deepened, 0 to 1.
  const update = (renderer, { across, up, x, y }, lens, time, glow = 1) => {
    clouds.update(renderer, time);
    ground.uniforms.drift.value.copy(clouds.uniforms.wind.value).multiplyScalar(clouds.uniforms.clock.value);
    ground.uniforms.glow.value = glow * glow * (3 - 2 * glow);
    const heading = radians(bearing);
    camera.position.set(Math.cos(heading), 0, Math.sin(heading)).multiplyScalar(x * STEP.across);
    camera.position.y = y * STEP.up;
    const side = degrees(Math.atan(Math.tan(radians(camera.fov / 2)) * camera.aspect));
    aim(camera, withinPicture(bearing + degrees(Math.atan(Math.tan(across) * lens)), side), PITCH + degrees(Math.atan(Math.tan(up) * lens)));
    camera.updateMatrixWorld();
  };

  return {
    scene,
    camera,
    textures: [light, sunset],
    prepare: clouds.prepare,
    setClouds: clouds.setKinds,
    setAspect,
    update,
    dispose: () => {
      terrain.scene.traverse((object) => object.geometry?.dispose());
      heavens.geometry.dispose();
      heavens.material.dispose();
      ground.dispose();
      light.dispose();
      sunset.dispose();
      clouds.dispose();
    },
  };
}
