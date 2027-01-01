# Real-time: Three.js and Unreal

The viewer can look anywhere and every frame has a few milliseconds. Fix the frame budget first, then spend it near the camera.

## Three.js

Best results come from doing the expensive work beforehand: build and light in Blender, bake lighting or ambient occlusion to textures, export GLB, compress, and keep one or two live lights for things that move.

Checklist, roughly in order of visual payoff:
1. **Environment light.** An HDRI through `PMREMGenerator` as `scene.environment`. PBR materials look like plastic without it.
2. **Tone mapping.** `AgXToneMapping` or `ACESFilmicToneMapping`; then tune exposure.
3. **Colour spaces.** Colour maps `SRGBColorSpace`; roughness, normal, metal and AO stay `NoColorSpace`.
4. **Contact.** Baked AO or a soft contact shadow under every object.
5. **Shadows.** One shadow-casting light, camera fitted tightly to the scene, `normalBias` around 0.02. Freeze with `shadowMap.autoUpdate = false` when nothing moves.
6. **Texture sharpness.** Raise `anisotropy` on floors and walls seen at an angle.
7. **Air.** `FogExp2` in the colour of the horizon, not grey.
8. **Lens finish.** `assets/lensGrainPass.js` last in the chain, after `OutputPass`:

```js
import { createLensGrainPass } from './lensGrainPass.js';

const composer = new EffectComposer(renderer,
  new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new OutputPass());
const finish = createLensGrainPass({ lens: 0.04, aspect: w / h });
composer.addPass(finish);
// each frame: finish.uniforms.uTime.value = seconds;
// on resize:  finish.uniforms.uAspect.value = w / h;
```

Performance: cap pixel ratio at 2 (1.5 on phones), instance repeated objects, use KTX2 textures and Meshopt geometry, pause when off screen, and respect `prefers-reduced-motion`. Measure on the slowest target device.

Check the installed `three` version before copying examples. One developer reports that `PCFSoftShadowMap` was removed in 0.186.

To review your own work, make the scene a function of time (`renderAt(t)`), then capture stills with a headless browser. Headless Chromium may fall back to slow software rendering, so check the reported renderer before trusting any speed figure.

## Unreal Engine

This section reports what the source video did; none of it was tested here.

How the driving game was built (Unreal 5.8, driven entirely by code, editor never opened, on an RTX 5070):
- One opening message: the goal (as realistic as possible, golden hour, mountain forest, driver's view), the hardware it must run on, and an 8-hour budget to work alone.
- **Real terrain**: height data from the Swiss mapping agency (swisstopo) gave a real mountain and road. National mapping agencies often publish such data; check the licence.
- Free car models from Sketchfab, with parts split so wheels, dials and mirrors move.
- A first version after about 50 minutes: checkerboard road, uncoloured interior, car sliding on its belly because the wheels had no suspension. The terrain already looked real. It drove properly about 20 minutes later.
- The rest of the night was a loop of finding what looked fake and fixing it.
- Follow-ups: controller support, lens distortion, sound, and a recorded play-through.

Carry over to any real-time project:
- Get it **playable while ugly**, then improve the look. Broken physics ruins realism faster than poor textures.
- Real geographic data beats invented landscape.
- Have the agent play and record the game, then review the recording's frames.
- State the frame rate and graphics card as pass conditions, and measure them after each visual upgrade.
