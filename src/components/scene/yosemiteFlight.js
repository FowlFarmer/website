import * as THREE from 'three';
import { withinPicture } from './yosemiteBackdrop.js';

// The quests page's camera: scrolling backs it away from him, round to where the valley opens
// behind. Desktop only, and not for anyone who asks for less motion.
//
// It is one move. The path is told from where he is (how far off the camera stands, where around him,
// how high, and where he sits on screen), and all of it goes from the page's own view to END along
// one curve, so nothing starts, stops or turns on its own. The lens never changes: he gets smaller
// because the camera backs away. It only turns one way, round his left, so the land goes
// counter-clockwise under it and Half Dome off to the left.
const LENS = 22; // the mountains' own (yosemiteBackdrop.js), now his too
const WIDEST = 54; // degrees across, as there: a wider window sees less above and below instead
const AHEAD = 97.6; // the bearing he faces: through that lens, it puts Half Dome where the page has it
const HIM = new THREE.Vector3(-6, 2.04, -8); // where he sits, about the viewpoint the mountains were lit from
// `off`: metres. `round`: degrees from straight behind him, towards his right (less than 0: his
// left). `over`: degrees above him. `x`, `y`: where he is on screen, -1 to 1. At 63 metres he's
// 0.42 of the size he starts at.
const END = { at: 1.9, off: 63, round: -28, over: 4.6, x: 0.66, y: -0.34 }; // `at`: screens scrolled
// Then slowly on, over the rest of the page.
const REST = { off: 70, round: -31, over: 4.2, x: 0.68, y: -0.30 };
const FOLLOW = 5; // how quickly it follows the scroll
const SWAY = { round: 2.5, over: 1.2 };

const { degToRad, radToDeg, lerp, smoothstep } = THREE.MathUtils;
const KEYS = ['off', 'round', 'over', 'x', 'y'];
const bearingOf = (v) => radToDeg(Math.atan2(v.x, -v.z));

export function createYosemiteFlight({ kitsune, yosemite }) {
  // From his scene's frame to the land's: turned so he faces AHEAD, his seat at HIM.
  const held = kitsune.heldView;
  const turn = degToRad(bearingOf(held.target.clone().sub(held.position)) - AHEAD);
  const up = new THREE.Vector3(0, 1, 0);
  const toLand = (v) => v.clone().sub(kitsune.seat).applyAxisAngle(up, turn).add(HIM);
  const toHim = (v) => v.clone().sub(HIM).applyAxisAngle(up, -turn).add(kitsune.seat);
  const spinToHim = new THREE.Quaternion().setFromAxisAngle(up, -turn);
  const focus = HIM.clone().add(new THREE.Vector3(0, 0.9, 0));

  // The page's own camera, told the path's way: from as much further off as this lens is longer, so
  // he's the same size.
  const told = (camera, lens) => {
    const place = toLand(camera.position);
    const from = place.clone().sub(focus);
    const off = from.length();
    const longer = Math.tan(degToRad(camera.fov / 2)) / Math.tan(degToRad(lens / 2));
    const at = kitsune.seat.clone().add(new THREE.Vector3(0, 0.9, 0)).project(camera);
    return {
      off: off * longer, round: THREE.MathUtils.euclideanModulo(AHEAD + 180 - bearingOf(from) + 180, 360) - 180,
      over: radToDeg(Math.asin(from.y / off)), x: at.x, y: at.y,
    };
  };
  // Distance by its logarithm, so it pulls away evenly.
  const logged = (stop) => ({ ...stop, off: Math.log(stop.off) });

  let followed = null;
  const flight = {
    end: END, rest: REST,
    // Off the page: the next visit starts from wherever it's scrolled to.
    reset: () => { followed = null; },
    // After both cameras have been set as ever: `screens` scrolled, `share` of the page after the
    // path's end (0 to 1), `look` the sway.
    update: (screens, share, look, seconds) => {
      const goal = { screens, share };
      followed ??= goal;
      const ease = 1 - Math.exp(-seconds * FOLLOW);
      followed = { screens: lerp(followed.screens, goal.screens, ease), share: lerp(followed.share, goal.share, ease) };
      const gone = smoothstep(followed.screens, 0, flight.end.at);
      const { camera } = kitsune;
      const far = yosemite.camera;
      const lens = Math.min(LENS, 2 * radToDeg(Math.atan(Math.tan(degToRad(WIDEST / 2)) / camera.aspect)));
      const [start, end, rest] = [told(camera, lens), flight.end, flight.rest].map(logged);
      const drift = followed.share * followed.share * (3 - 2 * followed.share);
      const pose = Object.fromEntries(KEYS.map((key) => [key, lerp(start[key], end[key], gone) + (rest[key] - end[key]) * drift]));
      pose.round -= look.x * SWAY.round * gone;
      pose.over += look.y * SWAY.over * gone;

      const off = Math.exp(pose.off);
      const over = degToRad(pose.over);
      const tall = Math.tan(degToRad(lens / 2));
      // Stood `round` him, and turned so he falls at (x, y) on screen, level.
      const stand = (round) => {
        const bearing = degToRad(AHEAD + 180 - round);
        const from = new THREE.Vector3(Math.sin(bearing) * Math.cos(over), Math.sin(over), -Math.cos(bearing) * Math.cos(over));
        const seen = new THREE.Vector3(pose.x * tall * camera.aspect, pose.y * tall, -1).normalize();
        const flat = Math.hypot(seen.y, seen.z);
        const pitch = Math.asin(THREE.MathUtils.clamp(-from.y / flat, -1, 1)) - Math.atan2(seen.y, -seen.z);
        const ahead = -(seen.y * Math.sin(pitch) + seen.z * Math.cos(pitch));
        return { place: focus.clone().addScaledVector(from, off), pitch, heading: Math.atan2(-from.x, from.z) - Math.atan2(seen.x, ahead) };
      };
      // It goes no further round than keeps the screen's sides within the mountains' picture. (Each degree
      // round him turns it a degree.)
      const side = radToDeg(Math.atan(tall * camera.aspect));
      const facing = THREE.MathUtils.euclideanModulo(radToDeg(stand(pose.round).heading), 360);
      pose.round += (facing - withinPicture(facing, side)) * gone;
      const { place, pitch, heading } = stand(pose.round);

      camera.position.copy(toHim(place));
      camera.quaternion.setFromEuler(new THREE.Euler(pitch, -heading, 0, 'YXZ')).premultiply(spinToHim);
      camera.fov = lens;
      Object.assign(camera, { near: 0.05 + off * 0.002, far: 3000 });
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();

      // The mountains' camera, from the half degree it's off his at the top of the page to none.
      far.position.copy(place);
      const [farPitch, farYaw] = [far.rotation.x, far.rotation.y];
      const yaw = -heading + Math.PI * 2 * Math.round((farYaw + heading) / (Math.PI * 2));
      far.rotation.set(lerp(farPitch, pitch, gone), lerp(farYaw, yaw, gone), 0, 'YXZ');
      far.fov = lerp(far.fov, lens, gone);
      Object.assign(far, { near: 1, far: 30000 });
      far.updateProjectionMatrix();
      far.updateMatrixWorld();
      flight.now = { ...pose, off, gone, pitch: radToDeg(pitch), heading: radToDeg(heading) };
    },
  };
  return flight;
}
