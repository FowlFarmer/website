import * as THREE from 'three';
import BAKE from './yosemiteBake.json';

// The quests page's backdrop: the view from Yosemite Point at sunset, Half Dome 5.4 km off
// (docs/yosemite-point-plan.md). A real mesh of the valley, in metres about the viewpoint (x east,
// y up, z south), wearing a picture of its own path-traced light: scripts/assets/build-yosemite.py
// renders it from the viewpoint, and the shader projects it back from there. Nothing is lit here,
// so it costs two draws: the sky, then the terrain. It draws in its own scene, with its own camera.
const HALF_DOME = 104; // its bearing from the viewpoint, in degrees
// The lens: a long one, so Half Dome looms. Wide screens never see past MAX_WIDTH (the baked
// picture's reach), narrow ones never less than MIN_WIDTH (degrees across).
const FOV = 22;
const MIN_WIDTH = 23;
const MAX_WIDTH = 56;
const PITCH = 0.9;
// Where Half Dome stands across the screen (-1 to 1): right of the quest card, or centred on a phone.
const DOME_ACROSS = 0.17;
// How far the pointer moves the viewpoint (metres), which slides the near ridges over the far ones,
// and turns it (degrees).
const STEP = { across: 11, up: 5 };
const TURN = { across: 0.9, up: 0.35 };
const CLOUD_DRIFT = 0.012; // degrees a second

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
    return 1.0 - 0.55 * dot(off, off) * dot(off, off) * 4.0;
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
// Opposite a setting sun: the Earth's own dusky shadow on the horizon, the pink band over it, then
// dusty lilac into blue. Colours are the screen's own (sRGB), written as they are.
const skyFragment = `
  uniform sampler2D clouds;
  uniform float drift;
  varying vec3 vRay;
  vec3 band(vec3 below, vec3 above, float from, float to, float up) { return mix(below, above, smoothstep(from, to, up)); }
  LENS
  void main() {
    vec3 ray = normalize(vRay);
    float up = degrees(asin(clamp(ray.y, -1.0, 1.0)));
    float bearing = degrees(atan(ray.x, -ray.z));
    vec3 color = vec3(0.500, 0.475, 0.615);
    color = band(color, vec3(0.745, 0.585, 0.665), -0.5, 1.8, up);
    color = band(color, vec3(0.905, 0.675, 0.665), 1.2, 4.2, up);
    color = band(color, vec3(0.850, 0.655, 0.705), 3.8, 7.0, up);
    color = band(color, vec3(0.640, 0.575, 0.725), 6.0, 10.4, up);
    color = band(color, vec3(0.430, 0.485, 0.700), 9.0, 15.0, up);
    color = band(color, vec3(0.200, 0.285, 0.520), 13.0, 32.0, up);
    vec2 cloud = texture2D(clouds, vec2((bearing - ${HALF_DOME.toFixed(1)} + 3.4 + drift) / 90.0 + 0.5, clamp(up / 32.0, 0.004, 0.996))).rg;
    // Clouds: violet in their own shade, lit from below in orange near the horizon, pink higher up.
    vec3 underlit = mix(vec3(0.985, 0.740, 0.610), vec3(0.950, 0.720, 0.725), smoothstep(5.0, 16.0, up));
    color = mix(color, mix(vec3(0.465, 0.415, 0.585), underlit, cloud.g), cloud.r * 0.88);
    color *= lens();
    // A grain finer than the screen's own steps of colour, so the gradient doesn't band.
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    gl_FragColor = vec4(color + (grain - 0.5) / 255.0, 1.0);
  }`;

const terrainVertex = `
  uniform mat4 bake;
  varying vec4 vBaked;
  void main() {
    vec4 place = modelMatrix * vec4(position, 1.0);
    vBaked = bake * place;
    gl_Position = projectionMatrix * viewMatrix * place;
  }`;
const terrainFragment = `
  uniform sampler2D light;
  varying vec4 vBaked;
  LENS
  uniform float below;
  uniform float glow;
  void main() {
    vec2 at = vBaked.xy / vBaked.w * 0.5 + 0.5;
    vec4 baked = texture2D(light, vec2(at.x, (at.y - below) / (1.0 - below)));
    vec3 color = baked.rgb;
    // The alpenglow: sunlit rock (the warm part of the picture) deepening from gold.
    float sunlit = smoothstep(0.02, 0.28, color.r - color.b);
    color *= mix(vec3(1.0), mix(vec3(1.02, 1.04, 0.95), vec3(1.03, 0.97, 0.96), glow), sunlit);
    // How much of this is mountain, not the sky behind its trees (kept off zero in the file).
    color *= lens();
    gl_FragColor = vec4(color, clamp((baked.a - 0.15) / 0.85, 0.0, 1.0));
  }`;

// `terrain` is the loaded glb; `light` and `clouds` its textures.
export function createYosemiteBackdrop({ terrain, light, clouds, anisotropy = 1, mobile = false }) {
  // The pictures hold finished screen colours: sampled and written untouched.
  [light, clouds].forEach((texture) => { texture.colorSpace = THREE.NoColorSpace; });
  light.anisotropy = Math.min(anisotropy, 4);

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

  const sky = new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)),
    new THREE.ShaderMaterial({
      uniforms: { screen: { value: screen }, clouds: { value: clouds }, drift: { value: 0 }, toWorld: { value: camera.matrixWorld }, fromClip: { value: camera.projectionMatrixInverse } },
      vertexShader: skyVertex,
      fragmentShader: skyFragment.replace('LENS', LENS),
      depthWrite: false,
      depthTest: false,
      transparent: true,
      toneMapped: false,
    }),
  );
  sky.frustumCulled = false;
  // Behind the terrain, whose treetops let it through.
  sky.renderOrder = -1;
  const ground = new THREE.ShaderMaterial({
    uniforms: { screen: { value: screen }, light: { value: light }, below: { value: 0 }, glow: { value: 1 }, bake: { value: new THREE.Matrix4().multiplyMatrices(baked.projectionMatrix, baked.matrixWorldInverse) } },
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
  scene.add(terrain.scene, sky);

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

  // `x` and `y`: the pointer, -1 to 1 (right and down), already eased. `time` in seconds. `glow`:
  // how far the alpenglow has deepened, 0 to 1.
  const update = (x, y, time, glow = 1) => {
    ground.uniforms.glow.value = glow * glow * (3 - 2 * glow);
    const heading = radians(bearing);
    camera.position.set(Math.cos(heading), 0, Math.sin(heading)).multiplyScalar(x * STEP.across);
    camera.position.y = -y * STEP.up;
    aim(camera, bearing - x * TURN.across, PITCH + y * TURN.up);
    camera.updateMatrixWorld();
    sky.material.uniforms.drift.value = time * CLOUD_DRIFT;
  };
  update(0, 0, 0);

  return {
    scene,
    camera,
    textures: [light, clouds],
    setAspect,
    update,
    dispose: () => {
      terrain.scene.traverse((object) => object.geometry?.dispose());
      sky.geometry.dispose();
      sky.material.dispose();
      ground.dispose();
      light.dispose();
      clouds.dispose();
    },
  };
}
