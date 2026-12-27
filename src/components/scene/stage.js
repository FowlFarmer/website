import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// Where the frame is put together. The canvas itself is plain: no smoothing, no depth. The view is drawn
// in one go into a smoothed buffer (begin, end), which is evened out once, and one last pass lays it on the
// canvas with the page's grading and tint (show). A graphics chip stores and fetches the whole buffer each
// time it's left and come back to, which on a dense screen costs more than what's drawn: so all that needs
// a buffer of its own is drawn before `begin` or after `end`, never between them.
//
// It holds finished screen colours, tone mapped as the canvas's would be, so everything draws into it as it
// would onto the screen. (three.js only does that for a buffer marked as a headset's.)

// The grading and the tint, once a CSS filter and an overlay (App.css .blossom-atmosphere, which is still
// there while the stills show, and on phones, where the canvas is taller than the window).
export const GRADE_GLSL = /* glsl */ `
  uniform float uGrade, uTint;
  // \`at\`: across and up the whole canvas, 0 to 1.
  vec3 graded(vec3 c, vec2 at) {
    vec3 rich = clamp(mix(vec3(dot(c, vec3(0.213, 0.715, 0.072))), c, 1.06), 0.0, 1.0);
    c = mix(c, clamp((rich - 0.5) * 1.025 + 0.5, 0.0, 1.0), uGrade);
    c = mix(c, vec3(22.0, 27.0, 25.0) / 255.0, uTint * 0.38 * clamp((length(at - 0.5) * 1.41421 - 0.48) / 0.52, 0.0, 1.0));
    c = mix(c, vec3(255.0, 232.0, 236.0) / 255.0, uTint * 0.06 * clamp(1.0 - (1.0 - at.y) / 0.58, 0.0, 1.0));
    c = mix(c, vec3(30.0, 36.0, 35.0) / 255.0, uTint * 0.38 * clamp(1.0 - at.x / 0.38, 0.0, 1.0));
    return mix(c, vec3(65.0, 44.0, 50.0) / 255.0, uTint * 0.08 * clamp((at.x - 0.38) / 0.62, 0.0, 1.0));
  }`;
export const gradeUniforms = () => ({ uGrade: { value: 1 }, uTint: { value: 0 } });

// How many samples smooth each pixel's edges, everywhere on both pages. Storing and evening them out is a good
// part of a frame: four cost a fifth more of the whole than two, for slightly smoother wires (the owner's choice).
export const SMOOTHING = 2;

export function createStage(renderer, { smooth = true } = {}) {
  const samples = smooth ? SMOOTHING : 0;
  const make = () => {
    const target = new THREE.WebGLRenderTarget(1, 1, { samples, resolveDepthBuffer: false, colorSpace: THREE.SRGBColorSpace });
    target.isXRRenderTarget = true;
    target.texture.internalFormat = 'RGBA8'; // read back as it was written
    return target;
  };
  // The second is half as fine, for what's about to be smeared into streaks (streakBlur.js).
  const whole = make(), half = make();
  const size = new THREE.Vector2();
  const uniforms = gradeUniforms();
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { ...uniforms, tPicture: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `${GRADE_GLSL}
      uniform sampler2D tPicture;
      varying vec2 vUv;
      void main() { gl_FragColor = vec4(graded(texture2D(tPicture, vUv).rgb, vUv), 1.0); }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NoBlending,
  }));
  const nothing = new THREE.Scene();
  const still = new THREE.Camera();
  let current = whole;
  const stage = {
    uniforms,
    // What the renderer's own units (CSS pixels) are to be multiplied by for what's drawn now.
    share: 1,
    get texture() { return current.texture; },
    // To the renderer's size: called when that changes, so that no buffer is ever made mid-flight.
    fit: () => {
      renderer.getDrawingBufferSize(size);
      whole.setSize(size.x, size.y);
      half.setSize(Math.max(1, Math.ceil(size.x / 2)), Math.max(1, Math.ceil(size.y / 2)));
      renderer.initRenderTarget(whole);
      renderer.initRenderTarget(half);
    },
    begin: (width, height, rough = false) => {
      current = rough ? half : whole;
      stage.share = rough ? 0.5 : 1;
      renderer.setRenderTarget(current);
      // three.js evens a smoothed buffer out, and throws the samples away, after every render() into it.
      // Told it isn't one while the view's drawn, it leaves that to the last (end).
      current.samples = 0;
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, width * stage.share, height * stage.share);
      renderer.clear(true, true, false);
    },
    end: () => {
      const { autoClear } = renderer;
      renderer.autoClear = false;
      current.samples = samples;
      renderer.render(nothing, still);
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(null);
      stage.share = 1;
    },
    show: () => {
      quad.material.uniforms.tPicture.value = current.texture;
      quad.render(renderer);
    },
    dispose: () => {
      whole.dispose();
      half.dispose();
      quad.material.dispose();
      quad.dispose();
    },
  };
  return stage;
}
