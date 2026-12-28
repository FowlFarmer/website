import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SMOOTHING } from './stage.js';
import { STREAK_GLSL } from './streakBlur.js';

// One sky coming in over the other amid the streaks between the pages (journey.js): drawn into its own buffer
// (draw, before the stage is begun), then onto what's there (put), streak by streak, each in its own time, as
// far as `streaks` (0 to 1) goes. What it draws is in the screen's own colours already. Half as fine as the
// screen, always: that's plenty for what's about to be smeared.
export function createFadeLayer(renderer) {
  const target = new THREE.WebGLRenderTarget(1, 1, { samples: SMOOTHING, resolveDepthBuffer: false });
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: target.texture }, opacity: { value: 1 }, streaks: { value: 0 }, flown: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `${STREAK_GLSL}
      uniform sampler2D tDiffuse;
      uniform float opacity, streaks;
      varying vec2 vUv;
      void main() {
        float turn = 0.5 * lanes(vUv, 5.0, 0.9) + 0.5 * lanes(vUv, 21.0, 0.7);
        gl_FragColor = texture2D(tDiffuse, vUv) * mix(opacity, smoothstep(turn - 0.2, turn + 0.2, opacity * 1.4 - 0.2), streaks);
      }`,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  }));
  const clearColor = new THREE.Color();
  const size = new THREE.Vector2();
  return {
    fit: () => {
      renderer.getDrawingBufferSize(size);
      target.setSize(Math.max(1, Math.ceil(size.x / 2)), Math.max(1, Math.ceil(size.y / 2)));
      renderer.initRenderTarget(target);
    },
    draw: (scene, camera) => {
      renderer.getClearColor(clearColor);
      const clearAlpha = renderer.getClearAlpha();
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clearColor, clearAlpha);
    },
    put: (opacity, { streaks = 0, flown = 0 } = {}) => {
      Object.assign(quad.material.uniforms.opacity, { value: opacity });
      Object.assign(quad.material.uniforms.streaks, { value: streaks });
      Object.assign(quad.material.uniforms.flown, { value: flown });
      quad.render(renderer);
    },
    dispose: () => {
      target.dispose();
      quad.material.dispose();
      quad.dispose();
    },
  };
}
