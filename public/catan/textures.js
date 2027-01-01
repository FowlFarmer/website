// Small shared textures: tile edges, soft shadow, glow.
import { paint, makeNoise, fbm, mix, hex, tex } from './assets/core.js';

export function cardboardTexture() {
  const n = makeNoise(77);
  const { cv } = paint(128, (u, v) => mix(hex(0xd8c8a2), hex(0xbfae86), fbm(n, u * 20, v * 20, 3)));
  return tex(cv, { repeat: [2, 2] });
}

export function softShadowTexture() {
  const S = 128; const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, S, S); return tex(cv);
}

export function glowTexture() {
  const S = 128; const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.35, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, S, S); return tex(cv);
}
