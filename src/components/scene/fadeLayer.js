import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { STREAK_GLSL } from './streakBlur.js';

// A pass drawn into its own buffer, then onto the screen inside a viewport at an opacity, tone
// mapped like the rest of the scene. For fading the store and rider in and out. `finished`: what it
// draws is in the screen's own colours already (the Yosemite backdrop), and goes on untouched.
// `streaks` (0 to 1): it comes in streak by streak, each in its own time, instead of all at once.
export function createFadeLayer(renderer, { finished = false } = {}) {
  const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: target.texture }, opacity: { value: 1 }, streaks: { value: 0 }, flown: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `${STREAK_GLSL}
      uniform sampler2D tDiffuse;
      uniform float opacity, streaks;
      varying vec2 vUv;
      void main() {
        vec4 texel = texture2D(tDiffuse, vUv);
        float turn = 0.5 * lanes(vUv, 5.0, 0.9) + 0.5 * lanes(vUv, 21.0, 0.7);
        float shown = mix(opacity, smoothstep(turn - 0.2, turn + 0.2, opacity * 1.4 - 0.2), streaks);
        gl_FragColor = texel;
        ${finished ? '' : `#include <tonemapping_fragment>
        #include <colorspace_fragment>`}
        gl_FragColor = vec4(gl_FragColor.rgb, texel.a) * shown;
      }`,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  }));
  const clearColor = new THREE.Color();
  return {
    render: (scene, camera, view, opacity, { streaks = 0, flown = 0 } = {}) => {
      // Half as fine is plenty for what's about to be smeared.
      const ratio = renderer.getPixelRatio() * (streaks > 0.5 ? 0.5 : 1);
      target.setSize(Math.max(1, Math.round(view.width * ratio)), Math.max(1, Math.round(view.height * ratio)));
      renderer.getClearColor(clearColor);
      const clearAlpha = renderer.getClearAlpha();
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clearColor, clearAlpha);
      renderer.setViewport(view.x, view.y, view.width, view.height);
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
