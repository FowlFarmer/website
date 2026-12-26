import * as THREE from 'three';

// The home sky's clouds: a real evening's, photographed (scripts/assets/bake-dusk-sky.mjs), not worked out.
// They're taken to lie on one sheet a few kilometres up, over a round Earth, and slid along it by the wind:
// so they grow as they come over and close up toward the horizon as real ones do, for one look at a picture
// a pixel. The wind's from the left, where the picture has more of them waiting. Every three
// quarters of a minute the sky has changed, slowly, for the same one further back.
const SKY = { west: -118, east: 52, foot: 1.7, top: 62 }; // degrees, as baked
const DRIFT = 0.021; // of the sheet's height, a second
// Slid far, a picture of clouds is stretched, and its sunset carried off: so never far either way.
const TURN = 46; // seconds of it before it's changed
const EARLY = 20; // of them before the picture's where it was taken; the page opens there
const CHANGE = 17; // seconds the change takes

export const PHOTO_GLSL = `
  uniform sampler2D uPhoto;
  const float LIFT = 0.045; // how the Earth's roundness brings the sheet down to the horizon, near enough
  // Where on the sheet a direction meets it, in the sheet's heights; and back.
  vec2 onSheet(vec3 d) { return d.xz / (d.y + LIFT); }
  vec3 fromSheet(vec2 p) {
    float r2 = dot(p, p), k = LIFT, up = (sqrt(max(r2 * r2 * k * k - (1.0 + r2) * (r2 * k * k - 1.0), 0.0)) - r2 * k) / (1.0 + r2);
    return vec3(p * (up + k), up);
  }
  vec3 photoAt(vec2 p) {
    vec3 d = fromSheet(p); // across, ahead (-), up
    vec2 at = vec2(degrees(atan(d.x, -d.y)), degrees(asin(clamp(d.z, 0.0, 1.0))));
    at = (at - vec2(${SKY.west.toFixed(1)}, ${SKY.foot.toFixed(1)})) / vec2(${(SKY.east - SKY.west).toFixed(1)}, ${(SKY.top - SKY.foot).toFixed(1)});
    vec3 c = texture2D(uPhoto, clamp(at, 0.001, 0.999)).rgb;
    c *= c;
    return c / max(1.0 - c, 0.02);
  }
  vec3 photoSky(vec3 dir, float seconds) {
    vec2 p = onSheet(vec3(dir.x, max(dir.y, 0.030), dir.z));
    // The air up there isn't all of one speed: it rolls and stretches them, a little more each moment.
    vec2 q = p - vec2(${DRIFT.toFixed(4)}, 0.0) * mod(seconds, ${(TURN * 80).toFixed(1)});
    float t = seconds * 0.045;
    p += 0.020 * vec2(sin(q.y * 4.1 + t) + 0.6 * sin(q.x * 6.7 - t * 1.4 + q.y * 3.0), sin(q.x * 3.7 - t * 1.1) + 0.6 * sin(q.y * 7.3 + t * 1.6 + q.x * 2.0))
       + 0.0055 * vec2(sin(q.y * 23.0 + t * 3.1 + q.x * 9.0), sin(q.x * 21.0 - t * 2.7 - q.y * 11.0));
    float now = mod(seconds + ${EARLY.toFixed(1)}, ${TURN.toFixed(1)}) - ${EARLY.toFixed(1)}, late = smoothstep(${(TURN - EARLY - CHANGE).toFixed(1)}, ${(TURN - EARLY).toFixed(1)}, now);
    vec3 sky = photoAt(p - vec2(${DRIFT.toFixed(4)} * now, 0.0));
    if (late > 0.0) sky = mix(sky, photoAt(p - vec2(${DRIFT.toFixed(4)} * (now - ${TURN.toFixed(1)}), 0.0)), late);
    return sky;
  }`;

export function photoTexture(texture) {
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}
