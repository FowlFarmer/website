import * as THREE from 'three';
import { seededRandom } from './petalField.js';

// Soft noise for the scene's shaders, looked up instead of worked out: `noise(p)`, 0 to 1, changing
// once a unit and repeating every 256.
const SIZE = 256;
let tile = null;

export function noiseUniform() {
  if (!tile) {
    const random = seededRandom(90210);
    tile = new THREE.DataTexture(Uint8Array.from({ length: SIZE * SIZE }, () => random() * 256), SIZE, SIZE, THREE.RedFormat);
    Object.assign(tile, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, needsUpdate: true });
  }
  return { value: tile };
}

export const NOISE_GLSL = /* glsl */ `
  uniform sampler2D uNoise;
  float noise(vec2 p) {
    vec2 i = floor(p), f = p - i;
    return texture2D(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${SIZE.toFixed(1)}).r;
  }`;
