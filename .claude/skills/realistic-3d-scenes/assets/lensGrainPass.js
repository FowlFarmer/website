// Lens distortion, faint edge colour split, vignette and moving grain for three.js.
//   composer.addPass(new OutputPass());
//   const finish = createLensGrainPass(); composer.addPass(finish);   // after OutputPass
//   per frame: finish.uniforms.uTime.value = seconds
//   on resize: finish.uniforms.uAspect.value = width / height
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export function createLensGrainPass({ lens = 0.04, fringe = 0.0015, vignette = 0.18, grain = 0.03, aspect = 16 / 9 } = {}) {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uLens: { value: lens },
      uFringe: { value: fringe },
      uVignette: { value: vignette },
      uGrain: { value: grain },
      uAspect: { value: aspect },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uLens, uFringe, uVignette, uGrain, uAspect, uTime;
      varying vec2 vUv;
      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      void main() {
        vec2 d = vUv - 0.5;
        // r2 is 1 at the corner, and dividing by (1 + lens) pins the corner: no black edges.
        float r2 = dot(d * vec2(uAspect, 1.0), d * vec2(uAspect, 1.0)) / (0.25 * (uAspect * uAspect + 1.0));
        vec2 w = d * (1.0 + uLens * r2) / (1.0 + uLens);
        vec2 split = w * uFringe * r2;
        vec3 c = vec3(
          texture2D(tDiffuse, 0.5 + w - split).r,
          texture2D(tDiffuse, 0.5 + w).g,
          texture2D(tDiffuse, 0.5 + w + split).b);
        c *= 1.0 - uVignette * r2;
        float n = hash(gl_FragCoord.xy + fract(uTime) * 917.0) - 0.5;
        c += n * uGrain * (1.0 - 0.6 * dot(c, vec3(0.299, 0.587, 0.114)));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}
