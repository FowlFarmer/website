import * as THREE from 'three';
import { DUSK_GLSL } from './duskSky.js';
import { LOW_CLOUD_GLSL, REACH } from './lowCloud.js';
import { PANORAMA_GLSL, TATTERS_GLSL } from './skyPanorama.js';
import { NOISE_GLSL, noiseUniform } from './noiseTile.js';

// Mount Fuji itself: real elevation data seen from the Kawaguchiko side, as a mesh fanning out from
// the viewer (scripts/assets/bake-fuji-terrain.py), with the low western sun, open sky and its real
// snow (from a satellite) baked beside it and lit here in the dusk's colours.
//
// Lighting it takes dozens of steps a pixel, and none of it changes but the clouds' shadows, the mist and the
// low cloud. So it's drawn once, as it's seen from the page's own viewpoint, into two pictures: what the sun
// adds, and all the rest (drawPicture). From then on the mesh wears them, thrown back onto it from where they
// were drawn, so it still slides as it should when the camera sways; only what moves is worked out live.
const UNITS_PER_KM = 100;
// Pushed back past where it was sampled from, the way a wider lens would: the mountain sits over
// the store as in the photographs instead of filling the frame.
const SET_BACK_KM = 7;
const EYE_ALTITUDE = 935;

function terrainGeometry(buffer) {
  const [columns, rows] = new Uint32Array(buffer, 0, 2);
  const azimuths = new Float32Array(buffer, 8, columns);
  const distances = new Float32Array(buffer, 8 + columns * 4, rows);
  const heights = new Int16Array(buffer, 8 + (columns + rows) * 4, columns * rows);
  const position = new Float32Array(columns * rows * 3);
  const uv = new Float32Array(columns * rows * 2);
  const index = new Uint32Array((columns - 1) * (rows - 1) * 6);
  let at = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const i = row * columns + column;
      const reach = distances[row] * UNITS_PER_KM;
      position[i * 3] = Math.sin(azimuths[column]) * reach;
      // The nearest row and both sides hang down as a skirt, so no sky shows under the land's edge.
      const edge = !row || !column || column === columns - 1;
      // Toward the sides the hills run out into the plain rather than being cut off.
      const run = Math.min(1, Math.min(column, columns - 1 - column) / (columns * 0.09));
      const height = heights[i] * run * run * (3 - 2 * run) - 60 * (1 - run);
      position[i * 3 + 1] = (edge ? -3000 : height) * (UNITS_PER_KM / 1000);
      position[i * 3 + 2] = -Math.cos(azimuths[column]) * reach - SET_BACK_KM * UNITS_PER_KM;
      uv[i * 2] = column / (columns - 1);
      uv[i * 2 + 1] = row / (rows - 1);
      if (row === rows - 1 || column === columns - 1) continue;
      index.set([i, i + 1, i + columns, i + 1, i + columns + 1, i + columns], at);
      at += 6;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeVertexNormals();
  return geometry;
}

// The towns on the plain: a scatter of warm lights, a few cold ones.
function townLights(geometry, random, count) {
  const source = geometry.getAttribute('position');
  const points = [];
  const colors = [];
  for (let tries = 0; points.length < count * 3 && tries < count * 60; tries += 1) {
    const i = Math.floor(random() * source.count);
    const altitude = source.getY(i) * 10 + EYE_ALTITUDE;
    if (altitude > 1130 || random() > Math.exp(-(altitude - 850) / 130)) continue;
    points.push(source.getX(i) + (random() - 0.5) * 6, source.getY(i) + 0.8, source.getZ(i) + (random() - 0.5) * 6);
    const tone = random();
    const strength = 0.25 + random() ** 3 * 1.4;
    colors.push(...(tone < 0.75 ? [1, 0.62, 0.28] : [0.75, 0.88, 1]).map((value) => value * strength));
  }
  const lights = new THREE.BufferGeometry();
  lights.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  lights.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Points(lights, new THREE.PointsMaterial({
    size: 1.5, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, fog: false,
  }));
}

export function createFujiTerrain({ buffer, relief, hazeUniform, random, lowPower, low }) {
  relief.colorSpace = THREE.NoColorSpace;
  relief.anisotropy = 4;
  relief.flipY = false;
  const geometry = terrainGeometry(buffer);
  const picture = { uRest: { value: null }, uSunlit: { value: null }, uPicture: { value: new THREE.Matrix4() } };
  const uniforms = { ...picture, uPart: { value: 0 }, uRelief: { value: relief }, uHaze: hazeUniform, uTime: { value: 0 }, uNoise: noiseUniform(), uSummit: { value: low.summit }, ...low.uniforms };
  // `pictured`: wearing its pictures. Otherwise it's all worked out: for drawing them, and for the scene editor.
  const make = (pictured) => new THREE.ShaderMaterial({
    uniforms,
    defines: pictured ? { PICTURED: '' } : {},
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vAt;
      varying vec3 vFace;
      varying vec3 vWorld;
      uniform mat4 uPicture;
      varying vec4 vPicture;
      void main() {
        vPicture = uPicture * modelMatrix * vec4(position, 1.0);
        vUv = uv;
        vAt = position;
        vFace = mat3(modelMatrix) * normal;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uRelief;
      uniform float uHaze;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vAt;
      varying vec3 vFace;
      varying vec3 vWorld;
      varying vec4 vPicture;
      uniform sampler2D uRest, uSunlit;
      uniform float uPart; // drawing the pictures: 1, all but the sun's light; 2, that. 0: the whole, live
      ${DUSK_GLSL}
      ${NOISE_GLSL}
      ${PANORAMA_GLSL}
      ${TATTERS_GLSL}
      ${LOW_CLOUD_GLSL}
      uniform vec2 uSummit;
      const float WEST = ${REACH.west.toFixed(3)}, EAST = ${REACH.east.toFixed(3)};
      float fbm(vec2 p) { return noise(p) * 0.5 + noise(p * 2.03 + 7.1) * 0.27 + noise(p * 4.1 + 3.3) * 0.15 + noise(p * 8.3) * 0.08; }
      // The three panels, stacked: sun, sky, how pale the ground is. Stored as square roots.
      float panel(float which) {
        float v = texture2D(uRelief, vec2(vUv.x, (which + clamp(vUv.y, 0.003, 0.997)) / 3.0)).r;
        return v * v;
      }
      // The pictures' colours, brighter than a picture holds, folded into 0 to 1 (and a little grain, against banding).
      vec4 kept(vec3 c) {
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
        return vec4(sqrt(c / (1.0 + c)) + grain / 255.0, 1.0);
      }
      vec3 shown(vec3 c) { c *= c; return c / max(1.0 - c, 0.004); }
      void main() {
        float altitude = vAt.y * 10.0 + ${EYE_ALTITUDE.toFixed(1)};
        vec3 ray = vWorld - cameraPosition;
        float far = length(ray);
        ray /= far;
        float km = far / 100.0;
        #ifndef PICTURED
        // The mountain's own snow, scoria and forest, as pale as the satellite found them.
        float sun = panel(0.0), open = panel(1.0), pale = panel(2.0);
        float cover = smoothstep(0.16, 0.42, pale);
        // (Neither this nor the mist below is worked out where none of it would show.)
        float grain = cover < 1.0 ? fbm(vAt.xz * 1.9) : 0.5;
        vec3 bareGround = mix(vec3(0.80, 0.98, 1.05), vec3(1.16, 0.96, 0.94), smoothstep(1900.0, 2500.0, altitude));
        vec3 ground = pale * mix(bareGround, vec3(0.95, 0.98, 1.08), cover) * mix(0.72 + 0.56 * grain, 1.0, cover);
        ground = min(ground, vec3(0.88));

        // Trees swallow most of a low sun. It's already off the plain, and climbs: the last of it is on
        // the upper slopes, reddest where it's about to go.
        float bare = max(cover, smoothstep(1500.0, 2500.0, altitude));
        float last = smoothstep(1350.0, 2900.0, altitude);
        sun *= mix(0.30, 1.0, bare) * mix(0.16, 1.0, last);
        vec3 rest = ground * vec3(0.235, 0.250, 0.480) * open * open * 1.35;
        vec3 sunlit = ground * mix(vec3(4.20, 0.95, 0.50), vec3(6.20, 1.95, 0.98), last) * sun;
        float high = vAt.y / 100.0;
        // One air for mountain and sky, so the ridge fades toward just what's behind it.
        vec3 left = airLeft(km * (1.0 + uHaze * 10.0), 0.0, max(high, 0.02));
        // Seen edge on there's more air skimmed: the skyline is never a cut edge.
        float skim = 1.0 - smoothstep(0.0, 0.16, abs(dot(normalize(vFace), ray)));
        left *= 1.0 - 0.30 * skim * smoothstep(1300.0, 1900.0, altitude);
        rest = rest * left + airGlow(ray) * (1.0 - left);
        sunlit *= left;
        if (uPart > 0.5) { gl_FragColor = kept(uPart > 1.5 ? sunlit : rest); return; }
        #else
        vec2 seen = vPicture.xy / vPicture.w;
        vec3 rest = shown(texture2D(uRest, seen).rgb), sunlit = shown(texture2D(uSunlit, seen).rgb);
        #endif
        // The clouds overhead pass their shadows on.
        vec2 blown = vAt.xz * 10.0 - vec2(uTime * 52.0, uTime * 10.0);
        float overcast = smoothstep(0.40, 0.66, noise(blown / 2600.0 + uTime * 0.004) * 0.62 + noise(blown / 900.0 - uTime * 0.011) * 0.38);
        vec3 color = rest + sunlit * mix(0.42, 1.12, overcast);
        // Ground mist, lying in the forest's hollows.
        float band = exp(-pow((altitude - 1120.0) / 170.0, 2.0));
        if (band > 0.002) {
          float mist = fbm(vec2(vAt.x * 0.010 + uTime * 0.006, vAt.y * 0.09 - uTime * 0.003));
          color = mix(color, airGlow(ray) * 1.10, band * smoothstep(0.42, 0.74, mist) * 0.45);
        }
        // The low cloud, only within the reach it's ever drawn in.
        vec2 ahead = normalize(uSummit);
        float along = dot(ray.xz, ahead), aside = dot(ray.xz, vec2(-ahead.y, ahead.x));
        if (aside > (WEST - 0.01) * along && aside < (EAST + 0.01) * along) {
          vec4 sheet = lowCloud(ray, km);
          color = color * (1.0 - sheet.a) + sheet.rgb;
        }
        // Into the sky's own land at its foot (duskSky.js).
        if (vAt.y < 1.0) color = mix(color, duskLand(ray), 1.0 - smoothstep(-5.0, 1.0, vAt.y));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const live = make(false), worn = make(true);
  const terrain = new THREE.Mesh(geometry, live);
  terrain.frustumCulled = false;
  terrain.renderOrder = -20;
  const group = new THREE.Group();
  const lights = townLights(geometry, random, lowPower ? 160 : 380);
  lights.renderOrder = -19;
  lights.frustumCulled = false;
  group.add(terrain, lights);
  const targets = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { generateMipmaps: false }));
  picture.uRest.value = targets[0].texture;
  picture.uSunlit.value = targets[1].texture;
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  return {
    group,
    // Draws the pictures: `camera` from the middle of its sway, seeing as far to each side as it ever turns.
    // `width` and `height` in pixels: finer than the screen's, as they're never laid quite pixel on pixel.
    drawPicture: (renderer, camera, width, height) => {
      const before = renderer.getRenderTarget(), { autoClear } = renderer;
      const at = Math.min(1, renderer.capabilities.maxTextureSize / Math.max(width, height));
      terrain.material = live;
      targets.forEach((target, i) => {
        target.setSize(Math.max(1, Math.round(width * at)), Math.max(1, Math.round(height * at)));
        uniforms.uPart.value = i + 1;
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.autoClear = false;
        // A couple of pixels out on every side first, then itself over that: or its outline would be mixed
        // with the empty picture beyond.
        [[2, 0], [-2, 0], [0, 2], [0, -2], [0, 0]].forEach(([x, y]) => {
          camera.projectionMatrix.elements[8] += (x * 2) / target.width;
          camera.projectionMatrix.elements[9] += (y * 2) / target.height;
          renderer.clearDepth();
          renderer.render(terrain, camera);
          camera.updateProjectionMatrix();
        });
      });
      uniforms.uPart.value = 0;
      picture.uPicture.value.copy(bias).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
      renderer.setRenderTarget(before);
      renderer.autoClear = autoClear;
      terrain.material = worn;
    },
    // How far up a view it reaches (-1 to 1).
    topIn: (camera) => {
      const places = geometry.getAttribute('position'), spot = new THREE.Vector3();
      let top = -1;
      for (let i = 0; i < places.count; i += 1) {
        spot.fromBufferAttribute(places, i).applyMatrix4(terrain.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
        if (spot.z > -1) continue;
        spot.applyMatrix4(camera.projectionMatrix);
        if (Math.abs(spot.x) < 1.2) top = Math.max(top, spot.y);
      }
      return top;
    },
    setLive: (on) => { terrain.material = on || !picture.uPicture.value.elements[0] ? live : worn; },
    dispose: () => { targets.forEach((target) => target.dispose()); live.dispose(); worn.dispose(); },
    setTime: (seconds) => { uniforms.uTime.value = seconds; },
    // Where the summit stands from the eye, for the cloud that gathers there.
    place: (eye) => {
      const top = group.localToWorld(new THREE.Vector3(0, 0, -20 * UNITS_PER_KM)).sub(eye).divideScalar(UNITS_PER_KM);
      low.summit.set(top.x, top.z);
    },
  };
}
