import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { BEND_REACH } from './kitsuneTails.js';
import { GRADE_GLSL, SMOOTHING, gradeUniforms } from '../scene/stage.js';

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

// The kitsune as a layer over a scene that's already drawn, looking as the lab draws it
// (createGlowComposer): what's on screen behind his view is kept as a texture, `camera`'s view of
// `scene` (which should hold nothing else on that camera's layers) is drawn alone, over nothing, the
// bloom is made from the two together, and one last pass lays him and his glow over what was there,
// in linear light, inside the given viewport, converted to screen colours without tone mapping (as
// the lab's output does). Every pass over the whole screen costs about a millisecond on a dense one, so
// the picture behind is never drawn into a buffer of its own, and only the part of the view he and
// his glow are in is worked on at all. At `opacity` below 1 it mixes back
// towards what was there. `warm` runs it once off screen, so its shaders are compiled before it's
// first seen. `glowTexture` renders the kitsune alone over black and returns it (linear,
// premultiplied), for baking stills of him.
const PICTURE = /* glsl */ `
  uniform sampler2D tDrawn;
  uniform sampler2D tBehind;
  uniform vec4 uPlace; // where the part worked on lies in the whole picture behind: from, and size
  uniform float withBackdrop;
  varying vec2 vUv;
  vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
  vec3 there(vec2 at) { return toLinear(texture2D(tBehind, uPlace.xy + at * uPlace.zw).rgb) * withBackdrop; }
  // What's behind him, as it's seen through him. His tails are light added to it, which over a bright sky
  // would only burn out white: so the brighter it is, the more it gives way to them, and they keep their colour.
  vec3 through(vec3 behind, vec4 him) {
    float bright = smoothstep(0.22, 0.62, dot(behind, vec3(0.2126, 0.7152, 0.0722)));
    float light = max(him.r, max(him.g, him.b));
    return behind * (1.0 - him.a) * (1.0 - bright * 0.62 * (1.0 - exp(-light * 2.2)));
  }`;
// How far past a tail its glow is given room, in CSS pixels.
const GLOW_ROOM = 130;
const QUAD_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// `stage` (scene/stage.js): what's behind him, evened out already; he goes onto the canvas over it.
export function createGlowLayer(renderer, scene, camera, stage = null) {
  const corner = new THREE.Vector2();
  const shared = {
    tDrawn: { value: null },
    tBehind: { value: null },
    uPlace: { value: new THREE.Vector4(0, 0, 1, 1) },
    withBackdrop: { value: 1 },
  };
  const material = (uniforms, body) => new THREE.ShaderMaterial({
    uniforms: { ...shared, ...uniforms },
    vertexShader: QUAD_VERTEX,
    fragmentShader: `${PICTURE}\n${body}`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NoBlending,
  });
  // The bloom, as UnrealBloomPass has it (strength 0.55, radius 0.5, threshold 0.9): what's bright enough
  // to glow, blurred five times, each wider and on a picture half the size of the last, then summed. On
  // a dense screen the first is as small as the second, with half the reach: no eye can tell, and it's a
  // quarter of the pixels. `coarse`: 1, or 2 there.
  const GLOW = 3 * 0.55 * 0.6; // its strength, by its radius (which at 0.5 weighs all five alike)
  const REACH = [6, 10, 14, 18, 22];
  let coarse = 0;
  // The buffers, in a few sizes, all made at once (setSize): he's drawn in the smallest he and his glow fit
  // in, and going from one to another as he comes and goes costs nothing. (Made anew each time, they'd stutter.)
  const SIZES = [1, 0.72, 0.45];
  const makeSet = (width, height, samples) => {
    const target = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    const w = Math.max(1, Math.round(width * share)), h = Math.max(1, Math.round(height * share));
    const size = (part) => [Math.max(1, Math.round(w / part)), Math.max(1, Math.round(h / part))];
    const level = (_, i) => target(...size(i ? 2 ** (i + 1) : 2 * coarse));
    const set = {
      width, height,
      // He's drawn with smoothed edges into a buffer of his own, premultiplied over nothing.
      drawn: new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples, resolveDepthBuffer: false }),
      bright: target(...size(2 * coarse)), across: REACH.map(level), down: REACH.map(level), summed: target(...size(2 * coarse)),
    };
    set.all = [set.drawn, set.bright, set.summed, ...set.across, ...set.down];
    set.all.forEach((each) => renderer.initRenderTarget(each));
    return set;
  };
  let sets = [];
  let set = null; // the one in use
  const brightening = material({ texel: { value: new THREE.Vector2() } }, `
    uniform vec2 texel; // of this pass's own picture
    vec3 lit(vec2 at) {
      vec4 him = texture2D(tDrawn, at);
      // (A bright sky mustn't count towards his glow, or every hair before it flares.)
      vec3 picture = min(through(there(at), him), vec3(0.42)) + him.rgb;
      return picture * smoothstep(0.9, 0.91, dot(picture, vec3(0.2126, 0.7152, 0.0722)));
    }
    void main() {
      #if COARSE == 2
        vec2 o = texel * 0.25, u = vec2(o.x, -o.y);
        gl_FragColor = vec4((lit(vUv - o) + lit(vUv + o) + lit(vUv - u) + lit(vUv + u)) * 0.25, 1.0);
      #else
        gl_FragColor = vec4(lit(vUv), 1.0);
      #endif
    }`);
  // A blur along one line. Neighbouring samples are read two at a time, from between them.
  const blurs = REACH.map(() => material({ tFrom: { value: null }, along: { value: new THREE.Vector2() }, taps: { value: [] } }, `
    uniform sampler2D tFrom;
    uniform vec2 along;
    uniform vec2 taps[TAPS]; // how far, and how much
    void main() {
      vec3 sum = texture2D(tFrom, vUv).rgb * taps[0].y;
      for (int i = 1; i < TAPS; i++) sum += (texture2D(tFrom, vUv + along * taps[i].x).rgb + texture2D(tFrom, vUv - along * taps[i].x).rgb) * taps[i].y;
      gl_FragColor = vec4(sum, 1.0);
    }`));
  const summing = material(Object.fromEntries(REACH.map((_, i) => [`t${i}`, { value: null }])), `
    uniform sampler2D t0, t1, t2, t3, t4;
    void main() {
      vec3 sum = texture2D(t0, vUv).rgb + texture2D(t1, vUv).rgb + texture2D(t2, vUv).rgb + texture2D(t3, vUv).rgb + texture2D(t4, vUv).rgb;
      gl_FragColor = vec4(sum * ${GLOW.toFixed(4)}, 0.0);
    }`);
  const glowing = { value: null };
  const setBloom = (dense) => {
    if (coarse !== dense) {
      coarse = dense;
      brightening.defines = { COARSE: coarse };
      brightening.needsUpdate = true;
      REACH.forEach((reach, i) => {
        const far = i ? reach : reach / coarse, sigma = far / 3;
        const weight = (k) => (k < far ? (0.39894 * Math.exp((-0.5 * k * k) / (sigma * sigma))) / sigma : 0);
        const taps = [new THREE.Vector2(0, weight(0))];
        for (let k = 1; k < far; k += 2) {
          const both = weight(k) + weight(k + 1);
          taps.push(new THREE.Vector2(k + weight(k + 1) / both, both));
        }
        blurs[i].defines = { TAPS: taps.length };
        blurs[i].uniforms.taps.value = taps;
        blurs[i].needsUpdate = true;
      });
    }
  };
  const output = material({ ...(stage?.uniforms ?? gradeUniforms()), tGlow: glowing, opacity: { value: 1 }, fade: { value: new THREE.Vector4() } }, `${GRADE_GLSL}
    uniform sampler2D tGlow;
    uniform vec4 fade; // left, bottom, right, top: how much of the part worked on the glow gives out over, there
    uniform float opacity;
    void main() {
      vec4 him = texture2D(tDrawn, vUv);
      vec3 before = there(vUv);
      vec4 within = smoothstep(vec4(0.0), max(fade, vec4(1e-6)), vec4(vUv, 1.0 - vUv));
      vec3 glow = texture2D(tGlow, vUv).rgb * within.x * within.y * within.z * within.w;
      vec3 after = through(before, him) + him.rgb + glow;
      gl_FragColor = vec4(mix(before, max(after, 0.0), opacity), 1.0);
      #include <colorspace_fragment>
      gl_FragColor.rgb = graded(gl_FragColor.rgb, uPlace.xy + vUv * uPlace.zw);
    }`);
  // For baking: him and his glow alone, coverage and all.
  const alone = material({ tGlow: glowing }, `
    uniform sampler2D tGlow;
    void main() { gl_FragColor = texture2D(tDrawn, vUv) + texture2D(tGlow, vUv); }`);
  let baked = null;
  const quad = new FullScreenQuad(output);
  const clearColor = new THREE.Color();
  // The whole view, in the screen's own pixels, and the part of it worked on: `part`, from its lower left.
  // It's the size of the set in use, and moves in steps of STEP, which
  // the smallest blur's pixels fit, so the glow doesn't crawl as it moves.
  const STEP = 64;
  const whole = new THREE.Vector2(1, 1);
  const part = new THREE.Vector4(0, 0, 1, 1);
  let share = 1;
  let roomy = 0; // frames a smaller set would have done
  const use = (next) => {
    roomy = 0;
    if (set === next) return;
    set = next;
    part.z = set.width;
    part.w = set.height;
    shared.tDrawn.value = set.drawn.texture;
    glowing.value = set.summed.texture;
    brightening.uniforms.texel.value.set(1 / set.bright.width, 1 / set.bright.height);
    set.down.forEach((each, i) => { summing.uniforms[`t${i}`].value = each.texture; });
  };
  // Where he is on screen: the tails by their chains, whatever else by a scattering of its points.
  const points = new WeakMap();
  const pointsOf = (mesh) => {
    let found = points.get(mesh.geometry);
    if (!found) {
      const { position, restOffset } = mesh.geometry.attributes;
      if (mesh.material.uniforms?.tailNodes) {
        found = { reach: 0 };
        for (let i = 0; i < restOffset.count; i += 1) found.reach = Math.max(found.reach, Math.hypot(restOffset.getX(i), restOffset.getY(i)));
      } else if (!mesh.geometry.isInstancedBufferGeometry) {
        const every = Math.max(1, Math.floor(position.count / 400));
        found = { places: [] };
        for (let i = 0; i < position.count; i += every) found.places.push(new THREE.Vector3().fromBufferAttribute(position, i));
      } else found = { places: [] }; // grass: within a hair of the ledge it's on
      points.set(mesh.geometry, found);
    }
    return found;
  };
  const toClip = new THREE.Matrix4();
  const at = new THREE.Vector4();
  const bounds = { left: 0, right: 0, low: 0, high: 0 };
  const find = () => {
    Object.assign(bounds, { left: Infinity, right: -Infinity, low: Infinity, high: -Infinity });
    let clear = true;
    const reachOut = (x, y, z, margin, size) => {
      at.set(x, y, z, 1).applyMatrix4(toClip);
      if (at.w <= camera.near) { clear = false; return; }
      const more = margin + (size / at.w) * camera.projectionMatrix.elements[5] * 0.5 * whole.y;
      const px = (at.x / at.w * 0.5 + 0.5) * whole.x, py = (at.y / at.w * 0.5 + 0.5) * whole.y;
      bounds.left = Math.min(bounds.left, px - more);
      bounds.right = Math.max(bounds.right, px + more);
      bounds.low = Math.min(bounds.low, py - more);
      bounds.high = Math.max(bounds.high, py + more);
    };
    camera.updateMatrixWorld();
    const ratio = renderer.getPixelRatio();
    scene.traverseVisible((mesh) => {
      if (!mesh.isMesh || !mesh.layers.test(camera.layers)) return;
      toClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
      const { reach, places } = pointsOf(mesh);
      if (places) places.forEach((p) => reachOut(p.x, p.y, p.z, 24 * ratio, 0));
      else {
        const { value } = mesh.material.uniforms.tailNodes;
        for (let i = 0; i < value.length; i += 16) reachOut(value[i], value[i + 1], value[i + 2], GLOW_ROOM * ratio, reach);
      }
    });
    return clear && bounds.left < bounds.right;
  };
  // Chooses the part of the view to work on this frame.
  const place = (all) => {
    if (all || !find()) {
      part.x = part.y = 0;
      use(sets[0]);
      return;
    }
    const wanted = (low, high, most) => {
      const from = Math.min(Math.max(Math.floor(low / STEP) * STEP, 0), Math.floor(Math.max(most - STEP, 0) / STEP) * STEP);
      return [from, Math.min(Math.ceil((Math.min(high, most) - from) / STEP) * STEP, most - from)];
    };
    const [x, width] = wanted(bounds.left, bounds.right, whole.x);
    const [y, height] = wanted(bounds.low, bounds.high, whole.y);
    const least = sets.findLast((each) => width <= each.width && height <= each.height) ?? sets[0];
    roomy = least.width < set.width ? roomy + 1 : 0;
    // Larger at once; smaller once it's sure to last.
    if (least.width > set.width || roomy > 45) use(least);
    part.x = Math.max(0, Math.min(x, Math.ceil((whole.x - part.z) / STEP) * STEP));
    part.y = Math.max(0, Math.min(y, Math.ceil((whole.y - part.w) / STEP) * STEP));
  };
  const pass = (target, using) => {
    quad.material = using;
    renderer.setRenderTarget(target);
    quad.render(renderer);
  };
  // Draws him, then the glow, each into its own buffer.
  const prepare = () => {
    const { drawn, bright, across, down, summed } = set;
    const { background } = scene;
    const { autoClear } = renderer;
    scene.background = null;
    renderer.autoClear = false;
    // The whole view, laid so that the part wanted falls within the buffer: his camera's none the wiser.
    drawn.viewport.set(-part.x * share, -part.y * share, whole.x * share, whole.y * share);
    renderer.setRenderTarget(drawn);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    scene.background = background;

    pass(bright, brightening);
    let from = bright;
    blurs.forEach((blur, i) => {
      const { tFrom, along } = blur.uniforms;
      tFrom.value = from.texture;
      along.value.set(1 / across[i].width, 0);
      pass(across[i], blur);
      tFrom.value = across[i].texture;
      along.value.set(0, 1 / across[i].height);
      pass(down[i], blur);
      from = down[i];
    });
    pass(summed, summing);
    renderer.autoClear = autoClear;
  };
  const render = (x, y, width, height, opacity = 1, all = false, placed = false) => {
    const clearAlpha = renderer.getClearAlpha();
    const { autoClear } = renderer;
    renderer.getClearColor(clearColor);
    if (!placed) place(all);
    shared.tBehind.value = stage?.texture ?? null;
    const ratio = renderer.getPixelRatio();
    corner.set(Math.round(x * ratio) + part.x, Math.round(y * ratio) + part.y);
    if (all) shared.uPlace.value.set(x * ratio / whole.x, y * ratio / whole.y, width * ratio / whole.x, height * ratio / whole.y);
    else shared.uPlace.value.set(corner.x / whole.x, corner.y / whole.y, part.z / whole.x, part.w / whole.y);
    shared.withBackdrop.value = stage ? 1 : 0;
    // The glow gives out before the edge of the part, but not at the view's own.
    const over = (GLOW_ROOM * 0.6 * ratio);
    output.uniforms.fade.value.set(part.x > 0 ? over / part.z : 0, part.y > 0 ? over / part.w : 0, part.x + part.z < whole.x ? over / part.z : 0, part.y + part.w < whole.y ? over / part.w : 0);
    prepare();
    output.uniforms.opacity.value = opacity;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    if (all) renderer.setViewport(x, y, width, height);
    else renderer.setViewport(corner.x / ratio, corner.y / ratio, part.z / ratio, part.w / ratio);
    quad.material = output;
    quad.render(renderer);
    renderer.autoClear = autoClear;
    renderer.setClearColor(clearColor, clearAlpha);
  };
  return {
    render,
    // `scale`: him and his glow drawn at that share of the renderer's resolution.
    setSize: (width, height, scale = 1) => {
      const ratio = renderer.getPixelRatio();
      share = scale;
      whole.set(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)));
      sets.flatMap((each) => each.all).forEach((each) => each.dispose());
      setBloom(ratio * scale > 1.5 ? 2 : 1);
      const stepped = (size, most) => Math.min(Math.ceil((size * most) / STEP) * STEP, most);
      sets = (stage ? SIZES : [1]).map((size) => (size === 1 ? [whole.x, whole.y] : [stepped(size, whole.x), stepped(size, whole.y)]))
        .map(([w, h]) => makeSet(w, h, SMOOTHING));
      set = null;
      part.set(0, 0, 0, 0);
      use(sets[0]);
    },
    // Every set drawn once, fully transparent, so nothing shows; the caller restores its viewport afterwards.
    warm: () => {
      sets.forEach((each) => {
        use(each);
        part.x = part.y = 0;
        render(0, 0, 1, 1, 0, false, true);
      });
      use(sets[0]);
    },
    // The glow's own shaders compiled ahead the way the scene's are (off the page's thread where
    // the browser can), so its first draw (warm) doesn't compile them there and then: the bloom's
    // for its buffers, the output's for the screen.
    compile: (camera) => {
      const plane = new THREE.PlaneGeometry(2, 2);
      const sceneOf = (materials) => {
        const holder = new THREE.Scene();
        materials.forEach((each) => holder.add(new THREE.Mesh(plane, each)));
        return holder;
      };
      const target = renderer.getRenderTarget();
      renderer.setRenderTarget(set.bright);
      const buffers = renderer.compileAsync(sceneOf([brightening, ...blurs, summing]), camera);
      renderer.setRenderTarget(null);
      const screenPass = renderer.compileAsync(sceneOf([output]), camera);
      renderer.setRenderTarget(target);
      return Promise.all([buffers, screenPass]).finally(() => plane.dispose());
    },
    glowTexture: () => {
      baked ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      shared.withBackdrop.value = 0;
      place(true);
      shared.uPlace.value.set(0, 0, 1, 1);
      baked.setSize(set.drawn.width, set.drawn.height);
      prepare();
      pass(baked, alone);
      return baked.texture;
    },
    dispose: () => {
      sets.flatMap((each) => each.all).forEach((each) => each.dispose());
      baked?.dispose();
      [brightening, ...blurs, summing, output, alone].forEach((each) => each.dispose());
      quad.dispose();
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
