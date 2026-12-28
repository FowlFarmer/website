// The 3D scene's settings: the authored framing, the editor's labels, and its tuned constants
// (CherryBlossomScene.jsx).
export const EMPTY_POSE = {
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
  target: [0, 1.88, -2.8],
  fov: 43,
};

export const AXES = ['X', 'Y', 'Z'];
export const DEFAULT_FOG_DENSITY = 0.032;
export const DEFAULT_BACKDROP_FOG_DENSITY = 0.032;
export const DEFAULT_SCENE_POSE = {
  referenceAspect: 1.7683956574185766,
  camera: {
    position: [-2.632, 8.496, 31.296],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    target: [-11.179, 14.15, -1.807],
    fov: 32,
  },
  focus: {
    position: [-11.179, 14.15, -1.807],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    target: [-11.179, 14.15, -1.807],
    fov: 32,
  },
  // The mountain is modelled around the eye that sees it, so it stands where the camera does.
  backdrop: {
    position: [-2.632, 8.496, 31.296],
    rotation: [0, -2.6, 0],
    scale: [1, 1, 1],
    target: [-11.179, 14.15, -1.807],
    fov: 32,
  },
  store: {
    position: [-0.9, 6.468, -1.8],
    rotation: [0, 1.146, 0],
    scale: [13, 13, 13],
    target: [-11.179, 14.15, -1.807],
    fov: 32,
  },
  // Where the baked light has him (bake_lawson_dusk.py): move him and it needs baking again.
  rider: {
    position: [-3.32, 7.045, 10.45],
    rotation: [0, -70.125, 0],
    scale: [1.18, 1.18, 1.18],
    target: [-11.179, 14.15, -1.807],
    fov: 32,
  },
  fogDensity: 0.0075,
  backdropFogDensity: 0,
};
export const OBJECT_LABELS = {
  camera: 'Camera',
  focus: 'Parallax focal point',
  backdrop: 'Mount Fuji',
  store: 'Convenience store',
  rider: 'Bicycle rider',
};
export const TAB_LABELS = {
  camera: 'Camera',
  focus: 'Focus',
  backdrop: 'Fuji',
  store: 'Store',
  rider: 'Rider',
};
// A new name whenever the scene's layout changes, and never one used before: a pose saved for an older
// layout misplaces everything in this one.
export const POSE_STORAGE_KEY = 'convenience-store-scene-pose-v7';
export const PARALLAX_CAMERA_SWAY = { x: 0.78, y: 0.27, bob: 0.035 };
export const PARALLAX_FOCUS_SWAY = { x: 0.33, y: 0.18 };
// One full left-right-left cycle. Amplitude 1 matches the farthest desktop mouse.
export const MOBILE_YAW_PERIOD = 16;
// A firm flick (~1600 px/s) reaches the same pitch as a mouse at the screen edge.
export const MOBILE_PITCH_SPEED = 1600;
export const MOBILE_PITCH_SETTLE_MS = 70;
// Desktop renders at up to 2 pixels per CSS pixel, a Retina screen's own: the owner's choice, for the
// view on the quests page. It costs roughly twice the GPU time of 1.5 (measured with the frame
// meter's audit); a device that can't manage it gets less (TRIAL_MOST_MS, below).
export const DESKTOP_PIXEL_RATIO_CAP = 2;
// As the scene loads, frames are timed on the graphics chip. Where one takes longer than TRIAL_MOST_MS, the
// resolution's brought down to where it should take TRIAL_WANTED_MS (60 a second leaves 16.7, some of it the
// browser's; the limit's well over that, since an M4 Mac at full Retina, the owner's choice, takes 13 to 18), but never under TRIAL_LEAST_RATIO pixels per CSS pixel.
export const TRIAL_MOST_MS = 24;
export const TRIAL_WANTED_MS = 12;
export const TRIAL_LEAST_RATIO = 0.85;
// How early (ms) a frame can come and still count against the frame cap.
export const FRAME_SLACK_MS = 2;
// Every device starts at 60 frames a second, phones included, and drops to 30 if it can't keep up
// (a steady 30 reads smoother than a ragged 45): judged over the first FRAME_JUDGE_FRAMES frames
// after FRAME_JUDGE_SETTLE_MS past the warm-up, late meaning over 1.5 frames apart, dropping if more
// than FRAME_LATE_SHARE of them are. Remembered on the device (FRAME_CAP_KEY), so a phone that
// can't keep up starts at 30 next time instead of stuttering through the judging again. (A new name whenever the scene
// gets much quicker, so that those once found too slow are tried again.)
export const FRAME_JUDGE_SETTLE_MS = 2000;
export const FRAME_JUDGE_FRAMES = 180;
export const FRAME_LATE_SHARE = 0.2;
export const FRAME_CAP_KEY = 'scene-frame-cap-2';
// How long after the page last scrolled it counts as still scrolling (the preview's render settings).
export const SCROLL_SETTLE_MS = 150;
// The quests page's kitsune draws on its own layer, with its own camera and lights.
export const KITSUNE_LAYER = 3;
// How long the store and rider, or the kitsune, take to fade out or in.
export const FADE_MS = 450;
export const LAYOUT_SETTLE_MS = 400;
