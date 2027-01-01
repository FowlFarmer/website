import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { DUSK_GLSL } from './duskSky.js';
import { NOISE_GLSL, noiseUniform } from './noiseTile.js';

// The car park: scanned asphalt under the light baked onto it (the shop's spill, everyone's
// shadows), worn paint, and a damp sheen that mirrors the shopfront and the sky.
// In the store's metres, as in bake_lawson_dusk.py: x from, y (toward the back) from, width, depth.
const LOT = [-32, -32, 54, 32];
export const REFLECTED_LAYER = 5;

// The ground whose history is drawn, wider than LOT: what's in view, on any screen.
const GROUND = [-90, -36, 112, 60];
// The strip along the road that draw-road-edge.py draws.
const EDGE = [-40, -25.4, 50, 3.6];

// What the years have done to the asphalt, in one picture: red, how pale it's left (stains, oil,
// squares cut out and laid again); green, how low it lies, for puddles; blue, how damp; alpha,
// cracks and the tar that fills them.
function createHistory(renderer, anisotropy) {
  const small = anisotropy <= 4;
  const target = new THREE.WebGLRenderTarget(small ? 2048 : 4096, small ? 1024 : 2048, {
    depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy,
  });
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { uNoise: noiseUniform() },
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      ${NOISE_GLSL}
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      // How far from the nearest edge between scattered cells.
      float crack(vec2 p) {
        vec2 n = floor(p), f = p - n;
        float one = 8.0, two = 8.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y));
          vec2 r = g + vec2(hash(n + g), hash(n + g + 19.7)) - f;
          float d = dot(r, r);
          if (d < one) { two = one; one = d; } else if (d < two) two = d;
        }
        return (sqrt(two) - sqrt(one)) * 0.5;
      }
      void main() {
        vec2 at = vec2(${GROUND[0].toFixed(1)}, ${GROUND[1].toFixed(1)}) + vUv * vec2(${GROUND[2].toFixed(1)}, ${GROUND[3].toFixed(1)});
        float stain = noise(at * 0.55 + 4.0) * 0.6 + noise(at * 1.7) * 0.4;
        float pale = mix(0.55, 1.05, stain);
        float lie = noise(at * vec2(0.16, 0.24) + 9.0) * 0.66 + noise(at * 0.71) * 0.34;
        float pool = lie * 0.62 + noise(at * vec2(0.33, 0.46) + 31.0) * 0.38 + (noise(at * 2.7) - 0.5) * 0.09 + (noise(at * 8.0) - 0.5) * 0.03;
        // Squares cut out and laid again, blacker and smoother, their joints sealed.
        vec2 plot = floor(at / vec2(7.0, 5.0)), in_ = at - plot * vec2(7.0, 5.0);
        vec2 size = vec2(1.6 + 3.2 * hash(plot + 3.0), 1.4 + 2.2 * hash(plot + 7.0)), corner = vec2(0.6 + hash(plot) * 1.4, 0.5 + hash(plot + 5.0));
        vec2 rim = min(in_ - corner, corner + size - in_) + (noise(at * 3.0) - 0.5) * 0.06;
        float relaid = step(0.66, hash(plot + 11.0)), edge = min(rim.x, rim.y);
        pale *= mix(1.0, 0.58, relaid * smoothstep(0.0, 0.04, edge));
        // Cracks, wandering, some filled with tar.
        vec2 bent = at + (vec2(noise(at * 0.8), noise(at * 0.8 + 17.0)) - 0.5) * 1.8 + (vec2(noise(at * 3.7), noise(at * 3.7 + 5.0)) - 0.5) * 0.35;
        vec2 cell = vec2(crack(bent / 4.6), crack(bent / 1.7 + 8.0)) * vec2(4.6, 1.7);
        float tar = (1.0 - smoothstep(0.055, 0.085, cell.x)) * smoothstep(0.42, 0.50, noise(at * 0.19 + 2.0));
        tar = max(tar, relaid * (1.0 - smoothstep(0.05, 0.08, abs(edge))) * 0.8);
        tar = max(tar, (1.0 - smoothstep(0.012, 0.040, cell.y)) * smoothstep(0.56, 0.68, noise(at * 0.27 + 40.0)) * 0.85);
        // Oil where cars have stood.
        float oil = smoothstep(0.66, 0.80, noise(at * vec2(0.9, 0.7) + 60.0)) * smoothstep(-16.0, -13.0, at.y) * smoothstep(-9.0, -10.5, at.y);
        gl_FragColor = vec4(pale * (1.0 - 0.6 * oil) / 1.25, pool, lie, tar);
      }`,
  }));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  quad.render(renderer);
  renderer.setRenderTarget(before);
  quad.material.dispose();
  quad.dispose();
  return target.texture;
}

// `store`: the store's group; the lot lies in its frame. `metre`: a source metre in that frame, and
// `origin` the source's origin in it.
export function createLotSurface({ renderer, maps, metre, origin, reflections, anisotropy }) {
  const { lot, color, detail, shade, edge } = maps;
  edge.colorSpace = THREE.SRGBColorSpace;
  edge.anisotropy = Math.max(anisotropy, 8);
  lot.colorSpace = THREE.NoColorSpace;
  shade.colorSpace = THREE.NoColorSpace;
  detail.colorSpace = THREE.NoColorSpace;
  color.colorSpace = THREE.SRGBColorSpace;
  [color, detail].forEach((map) => { map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = anisotropy; });
  lot.anisotropy = anisotropy;
  shade.anisotropy = anisotropy;
  const target = reflections ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }) : null;
  const uniforms = {
    uLot: { value: lot },
    uShade: { value: shade },
    uEdge: { value: edge },
    uEdgeFrame: { value: new THREE.Vector4(...EDGE) },
    uColor: { value: color },
    uDetail: { value: detail },
    uMirror: { value: target?.texture ?? null },
    uMirrorMatrix: { value: new THREE.Matrix4() },
    uFrame: { value: new THREE.Vector4(...LOT) },
    uTime: { value: 0 },
    uNoise: noiseUniform(),
    uPast: { value: createHistory(renderer, anisotropy) },
    uGround: { value: new THREE.Vector4(...GROUND) },
    uRider: { value: new THREE.Vector4(-3.45, -19.05, 0.985, 0.17) },
  };
  const geometry = new THREE.PlaneGeometry(260, 150, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(-50, 0, -20);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms,
    defines: reflections ? { MIRROR: '' } : {},
    vertexShader: /* glsl */ `
      uniform mat4 uMirrorMatrix;
      varying vec2 vMetres;
      varying vec3 vWorld;
      varying vec4 vMirror;
      void main() {
        vMetres = vec2(position.x, -position.z);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vMirror = uMirrorMatrix * world;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uLot, uColor, uDetail, uMirror, uPast, uShade, uEdge;
      uniform vec4 uEdgeFrame;
      uniform vec4 uGround;
      uniform vec4 uFrame;
      uniform float uTime;
      uniform vec4 uRider; // where he stands, and the way the bicycle lies (cosine, sine)
      varying vec2 vMetres;
      varying vec3 vWorld;
      varying vec4 vMirror;
      ${DUSK_GLSL}
      ${NOISE_GLSL}
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main() {
        // Two sizes and turns of the scan, so it never visibly repeats.
        vec2 one = vMetres / 3.1;
        vec2 two = mat2(0.80, 0.60, -0.60, 0.80) * vMetres / 7.3 + 0.37;
        float blend = smoothstep(0.35, 0.65, noise(vMetres * 0.23));
        vec3 stone = mix(texture2D(uColor, one).rgb, texture2D(uColor, two).rgb, blend);
        vec3 detail = mix(texture2D(uDetail, one).rgb, texture2D(uDetail, two).rgb, blend);
        vec2 tilt = detail.rg * 2.0 - 1.0;

        vec2 frame = (vMetres - uFrame.xy) / uFrame.zw;
        vec2 inside = clamp(frame, vec2(0.004), vec2(0.996));
        vec3 stored = texture2D(uLot, vec2(inside.x, 0.5 + inside.y * 0.5)).rgb;
        stored *= stored;
        vec3 light = stored / max(1.0 - stored, 0.004);
        float outside = length(max(abs(frame - 0.5) - 0.5, 0.0) * uFrame.zw);
        light = mix(light, vec3(0.27, 0.255, 0.46), smoothstep(0.0, 9.0, outside));
        float paint = texture2D(uLot, vec2(inside.x, inside.y * 0.5)).r * step(outside, 0.001);
        // (Worked out only where there's any, like the gutter and the shivering water below: most of the ground has none.)
        if (paint > 0.0) paint *= smoothstep(0.16, 0.48, detail.b * 0.55 + noise(vMetres * 3.1) * 0.32 + noise(vMetres * 0.9) * 0.22);

        // Its history, drawn once (createHistory): how dark it's worn or stained, how low it lies, how
        // damp, and where it's cracked or sealed.
        vec4 past = texture2D(uPast, (vMetres - uGround.xy) / uGround.zw);
        float damp = smoothstep(0.38, 0.66, past.b);
        float puddle = smoothstep(0.640, 0.690, past.g + (detail.b - 0.5) * 0.12);
        float sealed_ = past.a;
        vec3 ground = stone * past.r * 1.25;
        ground = mix(ground, vec3(0.012, 0.012, 0.014), sealed_ * 0.82);
        ground = mix(ground, vec3(0.62, 0.62, 0.60) * (0.55 + 0.55 * past.r), paint * 0.86 * (1.0 - sealed_));
        // The road's edge, and what's let into it: slotted drain, footway, blocks, gratings, line.
        vec2 along = (vMetres - uEdgeFrame.xy) / uEdgeFrame.zw;
        vec4 edge = texture2D(uEdge, clamp(along, 0.0, 1.0));
        float there = edge.a * step(abs(along.y - 0.5), 0.499) * step(abs(along.x - 0.5), 0.5);
        puddle *= 1.0 - 0.7 * there;
        // Water standing in the gutter, and creeping along it to the gratings: a broken line of it against the
        // kerb, wide where a length has sunk.
        float gutter = 0.0;
        if (abs(vMetres.y + 23.765) < 0.30) {
          float run = vMetres.y + 23.765 + (noise(vec2(vMetres.x * 0.8, 3.0)) - 0.5) * 0.07;
          float broad = mix(0.035, 0.205, smoothstep(0.30, 0.72, noise(vec2(vMetres.x * 0.34, 11.0)) * 0.7 + noise(vec2(vMetres.x * 1.3, 17.0)) * 0.3));
          gutter = smoothstep(broad, broad - 0.030, abs(run) + (noise(vMetres * vec2(5.0, 16.0)) - 0.5) * 0.045) * step(abs(along.x - 0.5), 0.5);
          vec3 grates = abs(vMetres.x - vec3(-18.6, -5.2, 7.9));
          gutter *= smoothstep(0.34, 0.42, min(grates.x, min(grates.y, grates.z)));
        }
        puddle = max(puddle, gutter);
        damp = max(damp, smoothstep(0.42, 0.10, abs(vMetres.y + 23.80)) * 0.9);
        ground = mix(ground, edge.rgb * (0.80 + 0.45 * detail.b), there);
        ground *= mix(1.0, 0.50, damp) * mix(1.0, 0.55, puddle);
        // What the drinks machines throw on the ground before them.
        vec2 spill = (vMetres - vec2(-11.55, -5.3)) / vec2(1.5, 1.9);
        light += vec3(1.05, 1.15, 1.28) * exp(-dot(spill, spill)) * step(vMetres.y, -4.7);
        // Under the rider's shoes and tyres, closer than the baked light can see.
        vec2 under = mat2(uRider.z, -uRider.w, uRider.w, uRider.z) * (vMetres - uRider.xy) / vec2(1.05, 0.34);
        float shade = 1.0 - 0.72 * exp(-dot(under, under) * 1.6);
        // The shadows everything casts (render_forecourt.py): long ones from the low sun, and the dimness
        // close under things, where little of the sky reaches. LOT's light has the second already.
        vec2 kept = texture2D(uShade, clamp((vMetres - uGround.xy) / uGround.zw, 0.002, 0.998)).rg;
        light *= mix(1.0, kept.g, smoothstep(0.0, 0.5, outside)) * mix(0.36, 1.0, kept.r) + vec3(0.56, 0.31, 0.27) * kept.r * mix(1.0, kept.g, 0.5);
        vec3 color = ground * light * shade;

        vec3 view = normalize(vWorld - cameraPosition);
        float graze = pow(1.0 - clamp(-view.y, 0.0, 1.0), 5.0);
        float wet = max(damp * 0.55, puddle);
        float sheen = mix(mix(0.16, 0.74, damp) * mix(1.0, 0.55, paint) + 0.14 * sealed_, 0.88, puddle) * graze;
        vec3 mirror = duskGradient(normalize(vec3(view.x, 0.10 + abs(view.y), view.z))) * mix(0.55, 0.80, puddle);
        #ifdef MIRROR
          // Drawn out toward the viewer by the asphalt's grain: long where it's dry, hardly at all in
          // a puddle, which only shivers.
          vec2 shiver = tilt * vec2(0.003, 0.008) * mix(1.5, 0.14, wet);
          if (puddle > 0.0) shiver += (puddle + gutter * 1.6) * vec2(noise(vMetres * vec2(3.0, 9.0) + uTime * vec2(0.7 + gutter * 1.6, 0.7)) - 0.5, noise(vMetres * vec2(3.0, 9.0) - uTime * 0.6 + 9.0) - 0.5) * vec2(0.0008, 0.0035);
          vec2 at = vMirror.xy / vMirror.w + shiver;
          float jitter = hash(gl_FragCoord.xy);
          float reach = mix(mix(0.130, 0.170, damp), 0.026, puddle);
          // Each from a smaller, already softened copy, so between them they leave no speckle.
          float soft = mix(mix(2.3, 2.7, damp), 0.4, puddle);
          vec4 sum = vec4(0.0);
          float total = 0.0;
          for (int i = 0; i < 12; i++) {
            float t = (float(i) + 0.5 + (jitter - 0.5) * 0.45) / 12.0;
            float weight = 1.0 - 0.75 * abs(t - 0.4);
            // Each capped, or one lamp-lit speck would sparkle in the wet.
            vec4 tap = textureLod(uMirror, at + vec2(sin(float(i) * 2.4) * mix(0.0034, 0.0006, wet), (t - 0.4) * reach), soft);
            sum += weight * vec4(min(tap.rgb, 1.6 * tap.a), tap.a);
            total += weight;
          }
          sum /= total;
          mirror = mix(mirror, sum.rgb / max(sum.a, 0.001), clamp(sum.a, 0.0, 1.0));
        #endif
        color = color * (1.0 - 0.7 * puddle * graze) + mirror * sheen * mix(1.0, shade, 0.7) * mix(0.30, 1.0, kept.g) * mix(mix(0.42, 0.85, puddle), 1.0, kept.r);
        // Into the evening further off.
        float far = length(vWorld - cameraPosition);
        color = mix(color, vec3(0.144, 0.073, 0.138), 1.0 - exp(-max(far - 34.0, 0.0) * 0.009));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.scale.setScalar(metre);
  mesh.position.copy(origin);
  mesh.frustumCulled = false;

  // The shop upside down: the camera reflected in the ground, drawing only what stands on it.
  const mirrorCamera = new THREE.PerspectiveCamera();
  const flip = new THREE.Vector3();
  const look = new THREE.Vector3();
  const turn = new THREE.Matrix4();
  const clear = new THREE.Color();
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  // Every other frame: the ground blurs it, and it keeps the view it was drawn from.
  let frame = 0;
  const drawReflection = (scene, camera, width, height, scale) => {
    frame += 1;
    if (!target || (frame % 2 === 0 && target.width > 4)) return;
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    const floor = mesh.getWorldPosition(flip).y;
    camera.updateMatrixWorld();
    mirrorCamera.position.setFromMatrixPosition(camera.matrixWorld);
    mirrorCamera.position.y = 2 * floor - mirrorCamera.position.y;
    look.set(0, 0, -1).applyMatrix4(turn.extractRotation(camera.matrixWorld));
    look.y *= -1;
    mirrorCamera.up.set(0, 1, 0).applyMatrix4(turn);
    mirrorCamera.up.y *= -1;
    mirrorCamera.lookAt(look.add(mirrorCamera.position));
    // Reflected without turning the triangles inside out, it sees the picture left for right: so
    // does the frame's sideways offset (the scene's camera is set off to one side of its frame).
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCamera.projectionMatrix.elements[8] *= -1;
    mirrorCamera.projectionMatrixInverse.copy(mirrorCamera.projectionMatrix).invert();
    mirrorCamera.updateMatrixWorld(true);
    mirrorCamera.layers.set(REFLECTED_LAYER);
    uniforms.uMirrorMatrix.value.copy(bias).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
    const before = renderer.getRenderTarget();
    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, mirrorCamera);
    renderer.setRenderTarget(before);
    renderer.setClearColor(clear, alpha);
  };
  return { mesh, drawReflection, setTime: (seconds) => { uniforms.uTime.value = seconds; }, dispose: () => { target?.dispose(); uniforms.uPast.value.renderTarget?.dispose(); } };
}
