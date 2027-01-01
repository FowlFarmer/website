// Tile blanks: the card hexes the terrain is mounted on.
import * as THREE from 'three';
import { TILE_H } from './assets/core.js';

export { TILE_H };
export const HEX_R = 1;

export function hexShape(R) {
  const s = new THREE.Shape();
  for (let k = 0; k < 6; k++) { const a = ((30 + 60 * k) * Math.PI) / 180; const x = Math.cos(a) * R, y = Math.sin(a) * R; k ? s.lineTo(x, y) : s.moveTo(x, y); }
  s.closePath(); return s;
}
export function tileGeometry(R = HEX_R * 0.985, depth = TILE_H) {
  const g = new THREE.ExtrudeGeometry(hexShape(R - 0.02), { depth: depth - 0.03, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 2, curveSegments: 1 });
  g.rotateX(Math.PI / 2); g.translate(0, depth - 0.015, 0);
  return g;
}

