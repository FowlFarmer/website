import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { BEND_REACH } from './kitsuneTails.js';

// Holographic tails: mostly light added over the scene, so it shows through them. The sculpt's fur is many
// overlapping locks, so a pixel can cross several surfaces of one tail; each surface therefore
// adds only a little (LAYER_GAIN), and the stacked locks sum to the glow. A tail seen face-on is
// almost clear; its silhouette glows (fresnel), a hot near-white core runs down its middle like a
// lightsaber blade, slow bands of energy drift root → tip, the stalk fades in from the tailbone
// and the tip burns whiter. The tails are the only thing bright enough to cross the bloom
// threshold, so only they radiate.

const LAYER_GAIN = 0.2;


// A tail's palette is one to three colours, each with a share of the fur. Multi-colour tails are
// marked like a cat's coat: fixed patches of fur in each colour, from a per-vertex `marking`
// value the skin bakes from the sculpt (so patches ride with the fur). Blending is
// premultiplied: light colours add light (additive glow), dark ones (black, navy) become tinted
// dark glass that dims the scene behind, with a faint sheen on their edges. Hovering brightens the
// glow and deepens the dark glass, so black fur gets blacker.
// The tails, posed here from their chain's frames (kitsuneTails.js frameNodes: 4 vec4s a node,
// (point, curvature), (tangent, bend x), (side, bend y), (up, bend z)): Catmull-Rom between chain
// points, the frame between them, and offsets eased in toward a bend's centre so they can't cross it.
const MARKED_VERTEX = /* glsl */ `
  attribute float along;
  attribute float marking;
  attribute vec2 restOffset;
  attribute vec3 restNormal;
  uniform vec4 tailNodes[TAIL_NODES * 4];
  varying float vAlong;
  varying float vMarking;
  varying vec3 vNormal;
  varying vec3 vWorld;
  vec3 nodePoint(int node) { return tailNodes[node * 4].xyz; }
  void main() {
    vAlong = along;
    vMarking = marking;
    const int SEGMENTS = TAIL_NODES - 1;
    float f = min(along * float(SEGMENTS), float(SEGMENTS) - 1e-4);
    int node = int(floor(f));
    float t = f - float(node);
    vec3 p0 = nodePoint(max(node - 1, 0));
    vec3 p1 = nodePoint(node);
    vec3 p2 = nodePoint(node + 1);
    vec3 p3 = nodePoint(min(node + 2, SEGMENTS));
    float t2 = t * t;
    float t3 = t2 * t;
    float a = -0.5 * t3 + t2 - 0.5 * t;
    float b = 1.5 * t3 - 2.5 * t2 + 1.0;
    float c = -1.5 * t3 + 2.0 * t2 + 0.5 * t;
    float d = 0.5 * t3 - 0.5 * t2;
    vec4 n0a = tailNodes[node * 4]; vec4 n0b = tailNodes[node * 4 + 1]; vec4 n0c = tailNodes[node * 4 + 2]; vec4 n0d = tailNodes[node * 4 + 3];
    vec4 n1a = tailNodes[node * 4 + 4]; vec4 n1b = tailNodes[node * 4 + 5]; vec4 n1c = tailNodes[node * 4 + 6]; vec4 n1d = tailNodes[node * 4 + 7];
    vec3 side = mix(n0c.xyz, n1c.xyz, t);
    float sideLength = length(side);
    side /= sideLength > 0.0 ? sideLength : 1.0;
    vec3 up = mix(n0d.xyz, n1d.xyz, t);
    float upLength = length(up);
    up /= upLength > 0.0 ? upLength : 1.0;
    vec3 offset = side * restOffset.x + up * restOffset.y;
    float curvature = mix(n0a.w, n1a.w, t);
    if (curvature > 1e-6) {
      vec3 bend = mix(vec3(n0b.w, n0c.w, n0d.w), vec3(n1b.w, n1c.w, n1d.w), t);
      float inward = dot(offset, bend);
      if (inward > 0.0) {
        float limit = ${BEND_REACH.toFixed(6)} / curvature;
        // tanh, without the overflow some GPUs' tanh has for large inputs.
        float x = clamp(inward / limit, 0.0, 10.0);
        float e = exp(2.0 * x);
        float eased = limit * (e - 1.0) / (e + 1.0);
        offset += bend * (eased - inward);
      }
    }
    vec3 posed = a * p0 + b * p1 + c * p2 + d * p3 + offset;
    vec3 posedNormal = mix(n0b.xyz, n1b.xyz, t) * restNormal.x + side * restNormal.y + up * restNormal.z;
    vec4 world = modelMatrix * vec4(posed, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * posedNormal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float gain0;
  uniform float gain1;
  uniform float gain2;
  uniform float hoverAmount;
  uniform float hoverShare;
  uniform float hover0;
  uniform float hover1;
  uniform float hover2;
  uniform vec3 color0;
  uniform vec3 color1;
  uniform vec3 color2;
  uniform float cut0;
  uniform float cut1;
  uniform float time;
  uniform float phase;
  uniform float intensity;
  uniform float layerGain;
  varying float vAlong;
  varying float vMarking;
  varying vec3 vNormal;
  varying vec3 vWorld;

  void main() {
    vec3 view = normalize(cameraPosition - vWorld);
    // Guard every input: a single NaN pixel gets smeared across the whole screen by the bloom.
    float normalLength = length(vNormal);
    vec3 surfaceNormal = normalLength > 1e-5 ? vNormal / normalLength : view;
    float facing = clamp(abs(dot(surfaceNormal, view)), 0.0, 1.0);
    float rim = pow(1.0 - facing, 2.4);
    float core = pow(facing, 7.0);
    float bands = 0.85 + 0.15 * sin(vAlong * 34.0 - time * 1.6 + phase);
    // The six stalks overlap at the tailbone; fade them in gently so their light doesn't pile up.
    float body = smoothstep(0.05, 0.5, vAlong) * (0.35 + 0.65 * smoothstep(0.25, 0.55, vAlong));
    float tip = smoothstep(0.82, 1.0, vAlong);

    // The coat: which colour this patch of fur is, with soft patch edges.
    float edge = 0.02;
    float w1 = smoothstep(cut0 - edge, cut0 + edge, vMarking);
    float w2 = smoothstep(cut1 - edge, cut1 + edge, vMarking);
    vec3 color = mix(mix(color0, color1, w1), color2, w2);
    // Per-colour strength: scales a light colour's glow, and a dark colour's opacity.
    float gain = mix(mix(gain0, gain1, w1), gain2, w2);
    // Hover: each colour has its own hover brightness (3 = three times as bright when hovered);
    // emphasised tails take a bigger share of it.
    float hoverScale = mix(mix(hover0, hover1, w1), hover2, w2);
    float lift = 1.0 + (hoverScale - 1.0) * hoverShare * hoverAmount;

    // Dark fur becomes dark glass; light fur glows.
    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
    float darkness = 1.0 - smoothstep(0.04, 0.3, luminance);
    vec3 glow = color * (rim * 2.4 + 0.06) * bands;
    glow += mix(color, vec3(1.0), 0.5) * core * 0.7 * (1.0 - darkness);
    glow += vec3(1.0) * rim * tip * 0.35 * (1.0 - darkness);
    glow += vec3(0.8, 0.85, 1.0) * rim * 0.22 * darkness;
    float cover = darkness * (0.28 + rim * 0.45);
    glow *= gain;
    cover *= gain;

    glow *= body * intensity * lift * layerGain;
    // Hover deepens dark glass as well as brightening the glow.
    cover *= body * layerGain * 2.5 * (1.0 + (intensity * lift - 1.0) * 0.9);
    // Never let an invalid value out: the bloom would spread it over the whole picture.
    if (any(isnan(glow)) || any(isinf(glow)) || isnan(cover) || isinf(cover)) {
      glow = vec3(0.0);
      cover = 0.0;
    }
    gl_FragColor = vec4(clamp(glow, 0.0, 16.0), clamp(cover, 0.0, 1.0));
  }
`;

// Normalise a palette to [{ color, share }] and place the patch cut-offs at the quantiles of this
// tail's own marking values, so each colour covers exactly its share of the fur.
const normalisePalette = (palette) => palette.map((entry) => (typeof entry === 'string' ? { color: entry, share: 1 } : entry));

// `tuning` maps a colour to { strength, hover }: strength scales its glow (for black, its opacity);
// hover is how many times brighter (darker, for black) it gets when its tail is hovered.
// `nodes` and `nodeData`: the tail's chain frames (kitsuneTails.js), which the shader poses it by.
export function hologramMaterial({ palette, markings, nodes, nodeData, tuning = {}, phase = 0, intensity = 1 }) {
  const entries = normalisePalette(palette).slice(0, 3);
  const total = entries.reduce((sum, entry) => sum + entry.share, 0);
  const sorted = Float32Array.from(markings).sort();
  const quantile = (fraction) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(fraction * sorted.length)))];
  const first = entries[0].share / total;
  const second = entries[1] ? (entries[0].share + entries[1].share) / total : 1;
  const colors = entries.map((entry) => new THREE.Color(entry.color));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      color0: { value: colors[0] },
      color1: { value: colors[1] || colors[0] },
      color2: { value: colors[2] || colors[1] || colors[0] },
      // Past the end of the range when a colour is absent, so it never shows.
      cut0: { value: entries.length > 1 ? quantile(first) : 2 },
      cut1: { value: entries.length > 2 ? quantile(second) : 2 },
      time: { value: 0 },
      phase: { value: phase },
      intensity: { value: intensity },
      layerGain: { value: LAYER_GAIN },
      gain0: { value: 1 },
      gain1: { value: 1 },
      gain2: { value: 1 },
      hoverAmount: { value: 0 },
      hoverShare: { value: 1 },
      hover0: { value: 1 },
      hover1: { value: 1 },
      hover2: { value: 1 },
      tailNodes: { value: nodeData },
    },
    defines: { TAIL_NODES: nodes },
    vertexShader: MARKED_VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    // Premultiplied: rgb adds light, alpha dims what's behind (dark glass).
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const keys = entries.map((entry) => entry.color.toLowerCase());
  material.userData.colorSlots = [keys[0], keys[1] || keys[0], keys[2] || keys[1] || keys[0]];
  applyColorTuning(material, tuning);
  return material;
}

// Set a tail material's per-colour glow and hover from `tuning` (also used live by the tuner).
export function applyColorTuning(material, tuning) {
  material.userData.colorSlots.forEach((key, slot) => {
    const { strength = 1, hover = 3 } = tuning[key] || {};
    material.uniforms[`gain${slot}`].value = strength;
    material.uniforms[`hover${slot}`].value = hover;
  });
}

// Render through bloom so the tails radiate. Anything below `threshold` brightness (the backdrop,
// the figure, the cliff, the petals) stays crisp; the tails' edges and cores push past it.
export function createGlowComposer(renderer, scene, camera) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  return {
    render: () => composer.render(),
    setSize: (width, height) => {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
    },
    dispose: () => composer.dispose(),
  };
}

// The kitsune as a layer over a scene that's already drawn, rendered the way the lab renders it
// (createGlowComposer): the screen behind the kitsune's view is copied into its own linear buffer,
// `camera`'s view of `scene` (which should hold nothing else on that camera's layers) is drawn over
// it there, the bloom runs over the whole picture, and it goes back onto the screen, inside the
// given viewport, converted to screen colours without tone mapping (as the lab's output does). At
// `opacity` below 1 it mixes back towards what was there. `warm` runs it once off screen, so its
// shaders are compiled before it's first seen. `glowTexture` renders the kitsune alone over black
// and returns it (linear, premultiplied), for baking stills of him.
const LINEAR = 'vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }';
const QUAD_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export function createGlowLayer(renderer, scene, camera) {
  const screen = new THREE.Vector2();
  // The part of the screen the view covers, as a fraction of it: x, y, width, height.
  const view = new THREE.Vector4(0, 0, 1, 1);
  let behind = null;
  let withBackdrop = true;
  const backdrop = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tBehind: { value: null }, view: { value: view } },
    vertexShader: QUAD_VERTEX,
    fragmentShader: `uniform sampler2D tBehind;
      uniform vec4 view;
      varying vec2 vUv;
      ${LINEAR}
      void main() { gl_FragColor = vec4(toLinear(texture2D(tBehind, view.xy + vUv * view.zw).rgb), 1.0); }`,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  }));
  // He's drawn with smoothed edges into a buffer of his own, then copied on once: the bloom's many
  // passes over a smoothed buffer cost as much again as the rest of the frame.
  const smooth = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const copy = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tDrawn: { value: smooth.texture } },
    vertexShader: QUAD_VERTEX,
    fragmentShader: 'uniform sampler2D tDrawn; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDrawn, vUv); }',
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NoBlending,
  }));
  // The backdrop, then the kitsune over it, into the composer's buffer.
  const scenePass = new Pass();
  scenePass.needsSwap = false;
  scenePass.render = (_renderer, _writeBuffer, readBuffer) => {
    const background = scene.background;
    scene.background = null;
    renderer.setRenderTarget(smooth);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    if (withBackdrop) backdrop.render(renderer);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = autoClear;
    scene.background = background;
    renderer.setRenderTarget(readBuffer);
    copy.render(renderer);
  };
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
  composer.renderToScreen = false;
  composer.addPass(scenePass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.9);
  composer.addPass(bloom);
  const output = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, tBehind: { value: null }, view: { value: view }, opacity: { value: 1 } },
    vertexShader: QUAD_VERTEX,
    fragmentShader: `uniform sampler2D tDiffuse;
      uniform sampler2D tBehind;
      uniform vec4 view;
      uniform float opacity;
      varying vec2 vUv;
      ${LINEAR}
      void main() {
        vec3 there = toLinear(texture2D(tBehind, view.xy + vUv * view.zw).rgb);
        gl_FragColor = vec4(mix(there, max(texture2D(tDiffuse, vUv).rgb, 0.0), opacity), 1.0);
        #include <colorspace_fragment>
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NoBlending,
  }));
  const clearColor = new THREE.Color();
  const render = (x, y, width, height, opacity = 1) => {
    const clearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(clearColor);
    // What's on screen now, to draw him over.
    renderer.setRenderTarget(null);
    renderer.getDrawingBufferSize(screen);
    if (!behind || behind.image.width !== screen.x || behind.image.height !== screen.y) {
      behind?.dispose();
      behind = new THREE.FramebufferTexture(screen.x, screen.y);
      backdrop.material.uniforms.tBehind.value = behind;
      output.material.uniforms.tBehind.value = behind;
    }
    renderer.copyFramebufferToTexture(behind);
    const ratio = renderer.getPixelRatio();
    view.set((x * ratio) / screen.x, (y * ratio) / screen.y, (width * ratio) / screen.x, (height * ratio) / screen.y);
    withBackdrop = true;
    composer.render();
    output.material.uniforms.tDiffuse.value = composer.readBuffer.texture;
    output.material.uniforms.opacity.value = opacity;
    renderer.setRenderTarget(null);
    renderer.setViewport(x, y, width, height);
    output.render(renderer);
    renderer.setClearColor(clearColor, clearAlpha);
  };
  return {
    render,
    // `scale`: the glow drawn at that share of the renderer's resolution.
    setSize: (width, height, scale = 1) => {
      composer.setPixelRatio(renderer.getPixelRatio() * scale);
      composer.setSize(width, height);
      // A dense screen's pixels are half the size, so half the samples smooth them as well.
      const samples = composer._pixelRatio > 1.5 ? 2 : 4;
      if (smooth.samples !== samples) {
        smooth.dispose();
        smooth.samples = samples;
      }
      smooth.setSize(composer.readBuffer.width, composer.readBuffer.height);
    },
    // Fully transparent, so nothing shows; the caller restores its viewport afterwards.
    warm: () => render(0, 0, 1, 1, 0),
    // The glow's own shaders compiled ahead the way the scene's are (off the page's thread where
    // the browser can), so its first draw (warm) doesn't compile them there and then: the bloom's
    // and the backdrop's for its buffers, the output's for the screen.
    compile: (camera) => {
      const quad = new THREE.PlaneGeometry(2, 2);
      const sceneOf = (materials) => {
        const holder = new THREE.Scene();
        materials.forEach((material) => holder.add(new THREE.Mesh(quad, material)));
        return holder;
      };
      const target = renderer.getRenderTarget();
      renderer.setRenderTarget(composer.readBuffer);
      const buffers = renderer.compileAsync(sceneOf([backdrop.material, copy.material, bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial, bloom.blendMaterial]), camera);
      renderer.setRenderTarget(null);
      const screenPass = renderer.compileAsync(sceneOf([output.material]), camera);
      renderer.setRenderTarget(target);
      return Promise.all([buffers, screenPass]).finally(() => quad.dispose());
    },
    glowTexture: () => {
      withBackdrop = false;
      composer.render();
      return composer.readBuffer.texture;
    },
    dispose: () => {
      composer.dispose();
      smooth.dispose();
      behind?.dispose();
      for (const quad of [backdrop, copy, output]) {
        quad.material.dispose();
        quad.dispose();
      }
    },
  };
}

// The backdrop photo as the scene background, cropped like CSS `cover` anchored to the bottom.
export function coverBackground(texture, aspect) {
  const imageAspect = texture.image.width / texture.image.height;
  if (aspect > imageAspect) {
    texture.repeat.set(1, imageAspect / aspect);
    texture.offset.set(0, 0);
  } else {
    texture.repeat.set(aspect / imageAspect, 1);
    texture.offset.set((1 - aspect / imageAspect) / 2, 0);
  }
}
