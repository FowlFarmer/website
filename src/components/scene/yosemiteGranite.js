import * as THREE from 'three';

// The granite of the shelf he sits on: a physically based material whose expensive half is baked
// (scripts/assets/build-yosemite.py). From the bake come the rock's colour, how much of the sun and
// of the open sky reach each spot (his shadow included), and which way the surface faces. Here a
// finer relief is tiled over that, and both lights are worked out on it as he's drawn: so the sun
// rakes every grain, mica glints as the camera sways, and the sky sheens off it at a low angle.
// Two lights, no shadow maps, four texture reads and a repeat.

// Towards the sun, as baked; its colour, and the sky's: deep above, pink where the shelf reflects
// the horizon.
const SUN = new THREE.Vector3(0.8009, 0.30, 0.5527).normalize();

const vertexShader = `
  varying vec2 vUv;
  varying vec3 vPlace;
  void main() {
    vUv = uv;
    vec4 place = modelMatrix * vec4(position, 1.0);
    vPlace = place.xyz;
    gl_Position = projectionMatrix * viewMatrix * place;
  }`;

const fragmentShader = `
  uniform sampler2D rock;
  uniform sampler2D light;
  uniform sampler2D facing;
  uniform sampler2D grain;
  uniform vec3 toSun;
  uniform vec3 sunColor;
  uniform vec3 skyColor;
  uniform vec3 horizonColor;
  varying vec2 vUv;
  varying vec3 vPlace;

  // Bright tones roll off instead of clipping, and stay under the tails' bloom.
  vec3 film(vec3 v) { return (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14); }

  void main() {
    vec3 toEye = cameraPosition - vPlace;
    float far = length(toEye);
    toEye /= far;
    // The tile twice, turned and at another size, so it never shows as one.
    vec3 near = texture2D(grain, vPlace.xz * 1.7).rgb;
    vec3 broad = texture2D(grain, vec2(vPlace.z * 0.83 - vPlace.x * 0.21, vPlace.x * 0.83 + vPlace.z * 0.21) * 0.55).rgb;
    near.xy -= 0.5;
    broad.xy -= 0.5;
    vec2 slope = near.xy * 1.0 + vec2(broad.y * 0.83 - broad.x * 0.21, broad.x * 0.83 + broad.y * 0.21) * 0.9;
    vec3 coarse = normalize(texture2D(facing, vUv).xzy * 2.0 - 1.0);
    vec3 normal = normalize(coarse + vec3(slope.x, 0.0, slope.y));

    vec2 reach = texture2D(light, vUv).rg;
    reach *= reach;
    // The bake has the sun on the coarse surface; the fine one turns towards or away from it.
    float sun = reach.r * clamp(max(dot(normal, toSun), 0.0) / max(dot(coarse, toSun), 0.14), 0.0, 2.2);
    float speckle = mix(near.b, broad.b, 0.35);
    vec3 color = texture2D(rock, vUv).rgb * (0.50 + speckle);

    // Sierra granite: paler and greyer than the boulder that was scanned.
    color = mix(vec3(dot(color, vec3(0.3, 0.59, 0.11))), color, 0.55) * vec3(1.86, 1.88, 1.96);

    vec3 lit = color * (sun * sunColor + reach.g * (0.7 + 0.3 * normal.y) * skyColor);
    // Off its surface: the sun, sharper on flecks of mica; and the horizon, at a low angle.
    float mica = smoothstep(0.62, 0.78, near.b);
    float rough = mix(0.62, 0.30, mica);
    vec3 middle = normalize(toSun + toEye);
    float a = rough * rough;
    float nh = max(dot(normal, middle), 0.0);
    float d = nh * nh * (a * a - 1.0) + 1.0;
    float gloss = a * a / (3.1416 * d * d) * 0.25 / max(max(dot(normal, toEye), dot(normal, toSun)), 0.15);
    lit += sunColor * reach.r * gloss * (0.04 + 0.10 * mica);
    float edge = pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 5.0);
    lit += horizonColor * reach.g * reach.g * (0.02 + 0.30 * edge);

    gl_FragColor = vec4(min(film(lit), vec3(0.86)), 1.0);
    #include <colorspace_fragment>
  }`;

export function createYosemiteGranite({ rock, light, facing, grain, anisotropy = 1 }) {
  rock.colorSpace = THREE.SRGBColorSpace;
  [light, facing, grain].forEach((texture) => { texture.colorSpace = THREE.NoColorSpace; });
  [rock, light, facing, grain].forEach((texture) => { texture.anisotropy = Math.min(anisotropy, 8); });
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  return new THREE.ShaderMaterial({
    uniforms: {
      rock: { value: rock },
      light: { value: light },
      facing: { value: facing },
      grain: { value: grain },
      toSun: { value: SUN },
      sunColor: { value: new THREE.Color().setRGB(1.62, 0.98, 0.68) },
      skyColor: { value: new THREE.Color().setRGB(0.092, 0.100, 0.190) },
      horizonColor: { value: new THREE.Color().setRGB(0.26, 0.15, 0.17) },
    },
    vertexShader,
    fragmentShader,
    toneMapped: false,
  });
}
