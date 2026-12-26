import * as THREE from 'three';

// The dry grass in the ledge's cracks, blowing about. One blade, drawn once for each line of grass.bin
// (scripts/assets/build-ledge.py): where it's rooted, its turn, height, bend and width, and how much of
// the sun and the sky reach it. Gusts cross the ledge as they cross the valley; the tips whip, the
// roots hold.
const NUMBERS = 9; // a blade: x, y, z, turn, height, bend, width, sun, sky
const JOINTS = 5;

const vertexShader = `
  uniform float clock;
  uniform float tall; // of what it's drawn into, in pixels
  attribute vec3 root;
  attribute vec4 shape; // turn, height, bend, width
  attribute vec2 light;
  varying vec3 vPlace;
  varying vec3 vShade;
  // How hard it's blowing at a spot, 0 to 1: long gusts rolling downwind, with shorter ones in them.
  const vec2 DOWNWIND = vec2(0.929, -0.370);
  float gust(vec2 at) {
    float along = dot(at, DOWNWIND), aside = dot(at, vec2(DOWNWIND.y, -DOWNWIND.x));
    float slow = sin(along * 0.55 - clock * 1.5 + sin(aside * 0.45 + clock * 0.23) * 1.3);
    float lull = 0.5 + 0.5 * sin(clock * 0.31 + aside * 0.2 + sin(clock * 0.113) * 2.0);
    float quick = sin(along * 1.9 - clock * 3.4 + aside * 0.8);
    return clamp((0.46 + 0.40 * slow + 0.18 * quick) * (0.45 + 0.55 * lull), 0.0, 1.0);
  }
  void main() {
    float up = position.y;
    vec2 way = vec2(cos(shape.x), sin(shape.x));
    vec3 ground = (modelMatrix * vec4(root, 1.0)).xyz;
    float blow = gust(ground.xz);
    // Each blade shivers at its own pace, more as it blows harder; short stiff ones less.
    float own = shape.x * 7.0 + root.x * 13.0;
    float shiver = sin(clock * (9.0 + fract(own) * 5.0) + own) * (0.05 + 0.20 * blow);
    vec2 lean = way * shape.z * (1.0 - 0.45 * blow) + DOWNWIND * (blow * 1.7 + shiver) + vec2(DOWNWIND.y, -DOWNWIND.x) * shiver * 0.7;
    float far = length(lean);
    // It bends over rather than stretching.
    vec2 over = lean * up * up / sqrt(1.0 + far * far * up * up);
    float high = up / sqrt(1.0 + 0.8 * far * far * up * up);
    vec3 place = ground + vec3(over.x * shape.y, high * shape.y, over.y * shape.y);
    // Never thinner than the screen can draw, or it breaks up into dots: from far off, each stands for
    // the few beside it. Turned to face the camera, near enough.
    vec3 toEye = cameraPosition - place;
    float pixel = length(toEye) / projectionMatrix[1][1] / tall;
    float wide = max(shape.w * (1.0 - up * 0.8), pixel * mix(1.25, 0.8, up));
    place += normalize(vec3(toEye.z, 0.0, -toEye.x)) * position.x * wide;
    vPlace = place;
    // Straw: orange in the last of the sun, pale and pinkish out of it, darker down among the others.
    float deep = mix(0.35, 1.0, smoothstep(0.0, 0.7, up));
    vShade = (light.x * vec3(0.44, 0.175, 0.040) * (0.85 + 0.35 * blow * up) + light.y * vec3(0.205, 0.150, 0.108)) * deep * (0.6 + 0.6 * fract(own * 1.7));
    // No two alike: bleached, tawny, and a few still a little green.
    vShade *= mix(vec3(1.12, 1.06, 1.05), mix(vec3(0.95, 0.78, 0.62), vec3(0.62, 0.78, 0.50), step(0.86, fract(own * 3.1))), fract(own * 5.3));
    gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
  }`;

export function createYosemiteGrass(blades, { tailAt, tailColor }) {
  const lights = tailAt.value.length;
  const count = Math.floor(blades.length / NUMBERS);
  const geometry = new THREE.InstancedBufferGeometry();
  const corners = [], faces = [];
  for (let joint = 0; joint < JOINTS; joint += 1) corners.push(-1, joint / (JOINTS - 1), 0, 1, joint / (JOINTS - 1), 0);
  for (let joint = 0; joint < JOINTS - 1; joint += 1) faces.push(joint * 2, joint * 2 + 1, joint * 2 + 2, joint * 2 + 2, joint * 2 + 1, joint * 2 + 3);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  geometry.setIndex(faces);
  const each = new THREE.InstancedInterleavedBuffer(blades.subarray(0, count * NUMBERS), NUMBERS);
  geometry.setAttribute('root', new THREE.InterleavedBufferAttribute(each, 3, 0));
  geometry.setAttribute('shape', new THREE.InterleavedBufferAttribute(each, 4, 3));
  geometry.setAttribute('light', new THREE.InterleavedBufferAttribute(each, 2, 7));
  geometry.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    // The tails' glow falls on it as on the rock (yosemiteLedge.js).
    uniforms: { clock: { value: 0 }, tall: { value: 1080 }, tailAt, tailColor },
    vertexShader,
    fragmentShader: `
      uniform vec3 tailAt[${lights}];
      uniform vec3 tailColor[${lights}];
      varying vec3 vPlace;
      varying vec3 vShade;
      void main() {
        vec3 color = vShade;
        for (int i = 0; i < ${lights}; i++) {
          vec3 way = tailAt[i] - vPlace;
          color += tailColor[i] * 0.5 / (0.35 + dot(way, way)) * (1.0 - smoothstep(1.2, 4.2, length(way)));
        }
        gl_FragColor = vec4(min(color, vec3(0.86)), 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Grass';
  mesh.frustumCulled = false;
  const size = new THREE.Vector2();
  mesh.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    material.uniforms.tall.value = target ? target.height : renderer.getDrawingBufferSize(size).y;
  };
  return mesh;
}
