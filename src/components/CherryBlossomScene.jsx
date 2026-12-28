import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { createScenePerformanceMonitor } from './scenePerformance.mjs';
import { sceneViewport } from './sceneViewport.mjs';
import {
  MOBILE_SCENE_QUERY, closeLore, cycleGlow, experienceStage, openIrelia, openLore, setHovered as setKitsuneHovered, setKitsuneShown, tapKitsune,
} from './experience/experienceStage.js';
import { closeInspo, openInspo } from './lawsonStage.js';
import { drawSceneMirrors } from './sceneMirror.jsx';
import { SCENE_PROGRESS_WEIGHT, loaderHidden, releaseLoader, reportProgress, setStage } from '../bootLoader.js';
import { downloadSceneFiles, sceneFile, sceneFileUrls, worldFileUrls } from './sceneFiles.js';
import { onPageScroll, pageScrollShare, pageScrollY } from './pageScroll.js';
import {
  SHOW_FRAME_METER, auditOff, createFrameProfiler, markFrame, markLoad, onTuningChange, setTargetFps, tuning,
} from './frameStats.js';
import {
  EMPTY_POSE, DEFAULT_FOG_DENSITY, DEFAULT_BACKDROP_FOG_DENSITY, DEFAULT_SCENE_POSE, OBJECT_LABELS, TAB_LABELS, POSE_STORAGE_KEY, PARALLAX_CAMERA_SWAY, PARALLAX_FOCUS_SWAY, MOBILE_YAW_PERIOD, MOBILE_PITCH_SPEED, MOBILE_PITCH_SETTLE_MS, DESKTOP_PIXEL_RATIO_CAP, FRAME_SLACK_MS, FRAME_JUDGE_SETTLE_MS, FRAME_JUDGE_FRAMES, FRAME_LATE_SHARE, FRAME_CAP_KEY, SCROLL_SETTLE_MS, TRIAL_MOST_MS, TRIAL_WANTED_MS, TRIAL_LEAST_RATIO, FADE_MS, LAYOUT_SETTLE_MS,
} from './scene/sceneConfig.js';
import { createFadeLayer } from './scene/fadeLayer.js';
import { createStreakBlur } from './scene/streakBlur.js';
import { createStage } from './scene/stage.js';
import { createPetalField, seededRandom } from './scene/petalField.js';
import { createDuskSky } from './scene/duskSky.js';
import { createFujiTerrain } from './scene/fujiTerrain.js';
import { createLawsonStreet } from './scene/lawsonStreet.js';
import { REFLECTED_LAYER } from './scene/lotSurface.js';
import { createSceneEditor } from './scene/sceneEditor.js';
import { createIreliaCat } from './scene/ireliaCat.js';
import { loadKitsuneStage } from './scene/kitsuneLoad.js';
import { kitsuneViewOf } from './scene/kitsuneView.js';
import { createJourney } from './scene/journey.js';
import { createYosemiteBackdrop } from './scene/yosemiteBackdrop.js';
import { yosemiteUrls } from './scene/yosemiteFiles.js';
import { createYosemiteFlight } from './scene/yosemiteFlight.js';
import SceneVectorInput from './scene/SceneVectorInput.jsx';

const SCENE_EDITOR_ENABLED =
  import.meta.env.DEV || import.meta.env.VITE_VERCEL_ENV === 'preview';
// On the quests page the editor tunes the kitsune instead: where its tails sit, and their light.
const TailPoseTuner = lazy(() => import('./experience/TailPoseTuner.jsx'));
const TailLightTuner = lazy(() => import('./experience/TailLightTuner.jsx'));

// Downloaded files stay in memory (three.js's file cache): rebuilding the scene (switching 3D back on,
// or crossing the phone/desktop breakpoint) reuses them instead of fetching them again, and a
// download still going when the first load gave up (SceneBackground.jsx) finishes into it.
THREE.Cache.enabled = true;

// Yosemite's view while there's no kitsune to share a camera with.
const STILL_LOOK = { across: 0, up: 0, x: 0, y: 0 };

export default function CherryBlossomScene({ onLowPerformance, onReady }) {
  const captureMode = import.meta.env.DEV && new URLSearchParams(window.location.search).has('sceneCapture');
  const captureRequested = useRef(false);
  const [captureStatus, setCaptureStatus] = useState('Save background snapshot');
  const lowPerformanceRef = useRef(onLowPerformance);
  lowPerformanceRef.current = onLowPerformance;
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const [mobileLayout, setMobileLayout] = useState(() => window.matchMedia(MOBILE_SCENE_QUERY).matches);
  // Switching layout rebuilds the whole scene (a couple of seconds' work), so wait until the window
  // has settled on one side of the breakpoint rather than rebuilding on every crossing of a drag.
  useEffect(() => {
    const query = window.matchMedia(MOBILE_SCENE_QUERY);
    let settle = 0;
    const update = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(() => setMobileLayout(query.matches), LAYOUT_SETTLE_MS);
    };
    query.addEventListener('change', update);
    return () => {
      window.clearTimeout(settle);
      query.removeEventListener('change', update);
    };
  }, []);
  const mountRef = useRef(null);
  const editorApiRef = useRef(null);
  const [editing, setEditing] = useState(false);
  const onQuests = useLocation().pathname === '/quests';
  const [kitsuneEditing, setKitsuneEditing] = useState(false);
  const [selection, setSelection] = useState('camera');
  const [transformMode, setTransformMode] = useState('translate');
  const [poseReadout, setPoseReadout] = useState(EMPTY_POSE);
  const [fogDensity, setFogDensity] = useState(DEFAULT_FOG_DENSITY);
  const [backdropFogDensity, setBackdropFogDensity] = useState(DEFAULT_BACKDROP_FOG_DENSITY);
  const [editorStatus, setEditorStatus] = useState('Orbit to move the camera');
  const [sceneReady, setSceneReady] = useState(false);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;
    // Freeze the large viewport in pixels as well, including browsers whose
    // viewport units resize with browser chrome. Re-measure on width changes.
    if (mobileLayout) mount.style.height = `${mount.clientHeight}px`;
    // The loading screen (bootLoader.js) waits until everything is built, compiled, on the GPU and
    // drawn once (ready, below): what's left to do then would freeze the page later instead. Its
    // percentage: each part weighted by about how long it takes on a fresh load (the downloads by
    // size, ~1 MB a unit, counted by sceneFiles.js; the setup steps here, by their measured time on
    // the same scale).
    const ready = () => {
      readyRef.current?.();
      releaseLoader('scene');
      setSceneReady(true);
    };
    const SETUP = { 'store setup': 0.4, 'kitsune setup': 2.4, 'warm-up': 0.6 };
    // Reported to the loading screen as one part, its share reserved from the start (SceneBackground.jsx).
    const weights = SETUP;
    const fractions = Object.fromEntries(Object.keys(weights).map((part) => [part, 0]));
    const totalWeight = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
    const progress = (part, fraction) => {
      fractions[part] = Math.max(fractions[part], fraction);
      const done = Object.entries(fractions).reduce((sum, [name, value]) => sum + value * weights[name], 0);
      reportProgress('scene', done / totalWeight, SCENE_PROGRESS_WEIGHT);
    };
    // The files, downloaded by sceneFiles.js (already going if the page started them: SceneBackground.jsx),
    // each handed to three.js's file cache once in, for its loaders to take from there.
    const riderTextures = (SHOW_FRAME_METER && tuning.riderTextures) || '512';
    const files = worldFileUrls({ mobile: mobileLayout, rider: riderTextures });
    downloadSceneFiles(sceneFileUrls({ mobile: mobileLayout, rider: riderTextures }));
    const fromDownloads = async (url) => {
      const data = await sceneFile(url);
      if (!/\.(jpe?g|png|webp)$/.test(url)) {
        THREE.Cache.add(`file:${url}`, data);
        return;
      }
      if (THREE.Cache.get(`image:${url}`)) return;
      const image = new Image();
      image.src = URL.createObjectURL(new Blob([data]));
      await image.decode();
      THREE.Cache.add(`image:${url}`, image);
    };

    const random = seededRandom();
    const reduceMotion = captureMode || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lowPower = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 720 || (navigator.deviceMemory && navigator.deviceMemory <= 4);
    const performanceMonitor = createScenePerformanceMonitor();
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb9c5ce);
    scene.fog = new THREE.FogExp2(0x6a4c68, DEFAULT_FOG_DENSITY);

    const camera = new THREE.PerspectiveCamera(
      43,
      mount.clientWidth / Math.max(mount.clientHeight, 1),
      0.1,
      9000,
    );
    camera.position.set(0, 2.6, 9.2);
    const baseCameraPosition = new THREE.Vector3(0, 2.6, 9.2);
    const baseCameraTarget = new THREE.Vector3(0, 1.88, -2.8);
    const modelCamera = new THREE.PerspectiveCamera();
    // The same view as modelCamera's, carried on past its frame to the whole screen: one camera for
    // the mountain, the sky and the store, so they keep their places together at every window shape.
    const worldCamera = new THREE.PerspectiveCamera();
    let referenceAspect = 1.6;
    let modelBounds = { storeMinX: -1, storeMaxX: 1 };
    const parallaxFocalPoint = new THREE.Vector3();

    const orbitControls = new OrbitControls(camera, mount);
    // The controls listen for the wheel without being passive, which makes every scroll of the page
    // wait on the main thread (it scrolls only once the wheel stops, then jumps). Listen only while
    // the scene editor is open.
    orbitControls.disconnect();
    orbitControls.enabled = false;
    orbitControls.enableDamping = true;
    orbitControls.dampingFactor = 0.075;
    orbitControls.screenSpacePanning = true;
    orbitControls.minDistance = 1.2;
    orbitControls.maxDistance = 35;
    orbitControls.target.set(0, 1.88, -2.8);

    // The pixel ratio: the display's, capped (or the preview's render settings, frameStats.js).
    // `resolution`: the share of that this device was found to manage as the scene loaded (tryOut, below).
    let resolution = 1;
    const fullRatio = () => Math.min(window.devicePixelRatio, lowPower ? 1.1 : DESKTOP_PIXEL_RATIO_CAP);
    const pixelRatio = () => (captureMode ? (mobileLayout ? 2 : 1)
      : tuning.pixelRatio ?? fullRatio() * resolution);
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        // The view's smoothed in a buffer of our own (scene/stage.js).
        antialias: false,
        depth: false,
        alpha: false,
        powerPreference: 'high-performance',
      });
      markLoad('3D: renderer made');
    } catch {
      mount.dataset.webglFallback = 'true';
      ready();
      lowPerformanceRef.current?.('unavailable');
      return undefined;
    }

    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    // The quests page's kitsune shows on desktop only, for now.
    experienceStage.supported = true;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    mount.appendChild(renderer.domElement);
    // Where the frame's put together, and what the flight between the pages needs: all at their full sizes
    // from the start, so that no frame has to stop and make one.
    const stage = createStage(renderer, { smooth: tuning.antialias });
    const yosemiteFade = createFadeLayer(renderer);
    const streakBlur = createStreakBlur(renderer, stage);
    const fitBuffers = () => [stage, yosemiteFade, streakBlur].forEach((each) => each.fit());
    fitBuffers();
    // The page's tint goes into the scene's own last pass with the last frame behind the loading screen; till
    // then, and on phones, whose canvas is taller than the window, it's laid over it (App.css .blossom-atmosphere).
    const tints = document.getElementsByClassName('blossom-atmosphere');
    let tinted = false;
    const tintScene = (yosemiteShown) => {
      if (!tinted && !mobileLayout && !captureMode && warm()) {
        tinted = true;
        document.documentElement.dataset.sceneTinted = '';
      }
      stage.uniforms.uTint.value = tinted ? 1 - 0.85 * yosemiteShown : 0;
    };

    const transformControls = new TransformControls(camera, renderer.domElement);
    const transformHelper = transformControls.getHelper();
    transformControls.enabled = false;
    transformHelper.visible = false;
    scene.add(transformHelper);

    // Half the petals they once were: tuned by eye against their GPU cost (the frame meter's audit).
    const petalField = createPetalField(random, lowPower ? 80 : 205);
    petalField.layers.set(2);
    scene.add(petalField);

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);

    const focusMarker = new THREE.Group();
    const focusMaterial = new THREE.MeshBasicMaterial({
      color: 0xff8dab,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.94,
    });
    const focusCore = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), focusMaterial);
    const focusRing = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 32), focusMaterial);
    focusRing.rotation.x = Math.PI / 2;
    focusMarker.add(focusCore, focusRing);
    focusMarker.position.copy(baseCameraTarget);
    focusMarker.visible = false;
    focusMarker.renderOrder = 110;
    scene.add(focusMarker);

    const editableObjects = {
      focus: focusMarker,
      backdrop: null,
      store: null,
      rider: null,
    };
    const backdropFogUniform = { value: DEFAULT_BACKDROP_FOG_DENSITY };
    let duskSky = null;
    let fuji = null;
    let street = null;

    // The scene editor (dev and preview): poses read, applied, saved; the transform handles
    // (scene/sceneEditor.js).
    const editor = createSceneEditor({
      scene, camera, orbitControls, transformControls, transformHelper, focusMarker, editableObjects, mount,
      backdropFogUniform, baseCameraPosition, baseCameraTarget,
      getReferenceAspect: () => referenceAspect,
      setReferenceAspect: (value) => { referenceAspect = value; },
      measureStoreWidth: () => measureStoreWidth(),
      setPoseReadout, setFogDensity, setBackdropFogDensity,
    });
    editorApiRef.current = editor.api;
    const { applyFullPose } = editor;

    if (import.meta.env.DEV) {
      window.__cherryScene = { renderer, scene, camera, modelCamera, editableObjects };
    }

    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    let disposed = false;
    const handleContextLost = (event) => {
      event.preventDefault();
      if (!disposed) lowPerformanceRef.current?.('unavailable');
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    // The store's lighting environment: it only lights the store and the rider. Resolves once
    // it's applied (or failed), since it changes which shaders they compile to.
    let environmentTarget;
    const loadEnvironment = () => new Promise((resolve) => {
      const pmrem = new THREE.PMREMGenerator(renderer);
      fromDownloads(files.environment).then(() => new HDRLoader().load(files.environment, (hdr) => {
        if (!disposed) {
          environmentTarget = pmrem.fromEquirectangular(hdr);
          scene.environment = environmentTarget.texture;
          scene.environmentIntensity = 0.9;
        }
        hdr.dispose();
        pmrem.dispose();
        resolve();
      }, undefined, () => { pmrem.dispose(); resolve(); })).catch(() => { pmrem.dispose(); resolve(); });
    });
    const disposeAsset = (asset) => asset.scene.traverse((object) => {
      object.geometry?.dispose();
      const materials = object.material
        ? (Array.isArray(object.material) ? object.material : [object.material])
        : [];
      materials.forEach((material) => {
        Object.values(material).forEach((value) => { if (value?.isTexture) value.dispose(); });
        material.dispose();
      });
    });
    // The rider with 512px textures everywhere: he's drawn under ~300px tall even on a big screen,
    // and the 2048px ones took ~64 MB of GPU memory (the 2048 and 1024px versions stay, to compare
    // in the frame meter's render settings).
    const loadModelAssets = () => Promise.all([files.store, files.rider, files.solid, files.things]
      .map((url) => fromDownloads(url).then(() => loader.loadAsync(url))));
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    // The scene's saved framing: the default, then, only where there's an editor, any pose saved from it.
    const applySavedPose = () => {
      editor.applyInitialPose(DEFAULT_SCENE_POSE);
      const savedPose = SCENE_EDITOR_ENABLED && !captureMode && window.localStorage.getItem(POSE_STORAGE_KEY);
      if (savedPose) {
        try {
          applyFullPose(JSON.parse(savedPose));
        } catch {
          window.localStorage.removeItem(POSE_STORAGE_KEY);
        }
      }
    };
    // Everything loads up front, behind the loading screen: the store, the rider, their lighting
    // and the kitsune, whichever page this is. Drawn only once their shaders are compiled (in the
    // background where the browser can).
    let modelsReady = false;
    let cloudsSettled = false; // the low cloud drawn, or given up on
    const environmentLoaded = loadEnvironment();
    // A compile in the background that hasn't finished within COMPILE_MS (a stalled readiness check,
    // a throttled background tab) doesn't hold the load up: it carries on, and the warm-up frames
    // compile whatever's left, still behind the loading screen.
    const COMPILE_MS = 5000;
    const compiled = (promise, what) => new Promise((resolve) => {
      const late = window.setTimeout(() => {
        console.warn(`${what}: compiling took over ${COMPILE_MS}ms; finishing in the warm-up.`);
        resolve();
      }, COMPILE_MS);
      promise.catch(() => {}).then(() => {
        window.clearTimeout(late);
        resolve();
      });
    });
    const compileModels = () => {
      const compileCamera = camera.clone();
      compileCamera.layers.set(1);
      return compiled(renderer.compileAsync(modelGroup, compileCamera, scene), 'Store shaders');
    };
    // The store, its street and the rider (scene/lawsonStreet.js).
    const setupModels = ([storeAsset, riderAsset, solidAsset, thingsAsset], maps, riderLight) => {
      street = createLawsonStreet({
        renderer, storeAsset, solidAsset, thingsAsset, riderAsset, riderLight, maps,
        anisotropy: lowPower ? 4 : Math.min(maxAnisotropy, 8),
        reflections: true,
      });
      modelGroup.add(street.store, street.rider);
      editableObjects.store = street.store;
      editableObjects.rider = street.rider;
      modelGroup.traverse((object) => {
        const reflected = object.layers.isEnabled(REFLECTED_LAYER);
        object.layers.set(1);
        if (reflected) object.layers.enable(REFLECTED_LAYER);
      });
    };
    // The sky and Mount Fuji, behind everything on every page.
    const setupWorld = (buffer, relief, clouds) => {
      duskSky = createDuskSky(clouds, { small: lowPower });
      fuji = createFujiTerrain({ buffer, relief, hazeUniform: backdropFogUniform, random: seededRandom(), lowPower, low: duskSky.low });
      scene.add(duskSky.mesh, fuji.group);
      editableObjects.backdrop = fuji.group;
    };
    const textureLoader = new THREE.TextureLoader();
    // The kitsune downloads alongside (it's set up as it arrives: loadKitsune, below).
    Promise.resolve().then(() => { if (!disposed) { loadKitsune(); loadYosemite(); } });
    const loadTexture = (url) => fromDownloads(url).then(() => textureLoader.loadAsync(url));
    Promise.all([
      Promise.all([sceneFile(files.terrain), loadTexture(files.relief), loadTexture(files.clouds)]),
      Promise.all([files.lot, files.asphaltColor, files.asphaltDetail, files.town, files.shade, files.edge].map(loadTexture)),
      sceneFile(files.riderLight),
      loadModelAssets(),
      environmentLoaded,
    ])
      .then(async ([world, [lot, color, detail, town, shade, edge], riderLight, models]) => {
        if (disposed) {
          [world[1], world[2], lot, color, detail, town, shade, edge].forEach((texture) => texture.dispose());
          models.forEach(disposeAsset);
          return;
        }
        setupWorld(...world);
        setupModels(models, { lot, color, detail, town, shade, edge }, riderLight);

        applySavedPose();
        editor.reattach();
        measureStoreWidth();
        markLoad('store & rider: downloaded');
        setStage('store shaders');
        fuji.group.updateWorldMatrix(true, false);
        fuji.place(new THREE.Vector3(...DEFAULT_SCENE_POSE.camera.position));
        duskSky.prepare(renderer, () => disposed)
          .catch((error) => console.error("Unable to draw the mountain's cloud.", error))
          .then(() => { cloudsSettled = true; });
        await compileModels();
        if (disposed) return;
        markLoad('store & rider: compiled');
        progress('store setup', 1);
        modelsReady = true;

        mount.dataset.sceneLoaded = 'true';
        markLoad('3D: scene up');
      })
      .catch((error) => {
        if (disposed) return;
        console.error('Unable to load the convenience store scene.', error);
        mount.dataset.assetFallback = 'true';
        lowPerformanceRef.current?.('unavailable');
        ready();
      });

    // Clicks on the store or the rider open the inspo: their boxes, and where the models were last
    // drawn on screen (CSS pixels, from the bottom left), or null when they weren't.
    let modelBox = null;
    let modelsDrawn = null;
    const modelRay = new THREE.Raycaster();
    const modelRayLocal = new THREE.Ray();
    const lawsonHit = (event) => {
      if (!modelsDrawn || editor.editing() || !modelBox) return false;
      const x = (event.clientX - modelsDrawn.x) / modelsDrawn.width;
      const y = (window.innerHeight - event.clientY - modelsDrawn.y) / modelsDrawn.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return false;
      modelRay.setFromCamera(new THREE.Vector2(x * 2 - 1, y * 2 - 1), modelCamera);
      modelRayLocal.copy(modelRay.ray).applyMatrix4(modelGroup.matrixWorld.clone().invert());
      return modelRayLocal.intersectsBox(modelBox);
    };

    // The kitsune (figure, tails and rock) for the quests page. It loads in the background once the
    // scene is up and the page is idle (or at once, if the quests page wants it), compiles its
    // shaders and warms its bloom, and only then is ready to fade in. It draws over the backdrop,
    // under the petals, and is lit only by its own lights.
    let kitsune = null;
    let kitsuneGlow = null;
    let chimes = null;
    let kitsuneReady = false;
    let irelia = null; // the cat, behind his cliff
    let ireliaHovered = false;
    const IRELIA_MS = 4000; // how long he waits for her
    // Set if the kitsune couldn't load: the loading screen stops waiting for it.
    let kitsuneFailed = false;
    // Loading him (scene/kitsuneLoad.js): built, compiled, his textures up, his glow warmed.
    const loadKitsune = () => loadKitsuneStage({
      renderer, stage, scene, loader, fromDownloads, compiled, environmentLoaded,
      mobile: mobileLayout,
      frame: () => kitsuneFrame(),
      restoreViewport: () => renderer.setViewport(0, 0, viewportWidth, viewportHeight),
      disposed: () => disposed,
      progress,
      onHover: (index) => {
        document.body.style.cursor = index >= 0 || ireliaHovered ? 'pointer' : '';
        setKitsuneHovered(index);
      },
      onBuilt: (built) => {
        ({ kitsune, glow: kitsuneGlow, chimes } = built);
        if (import.meta.env.DEV && window.__cherryScene) Object.assign(window.__cherryScene, { kitsune, chimes, experienceStage });
      },
      onReady: () => {
        // She comes with him, unless she takes too long, or doesn't come.
        const late = new Promise((resolve) => { window.setTimeout(resolve, IRELIA_MS); });
        const compile = (object) => kitsuneGlow.compileFor(object);
        const cat = createIreliaCat({ renderer, kitsune, compile, phone: mobileLayout, still: reduceMotion }).then((built) => {
          if (disposed) { built.dispose(); return; }
          irelia = built;
          if (import.meta.env.DEV && window.__cherryScene) window.__cherryScene.irelia = irelia;
        }).catch((error) => console.error('Unable to load Irelia.', error));
        Promise.race([cat, late]).then(() => { kitsuneReady = true; });
      },
      onFailed: () => { kitsuneFailed = true; },
    });
    // The quests page's own backdrop, the view from Yosemite Point (scene/yosemiteBackdrop.js): it
    // fades in over the photo as the store fades out. Without it, the photo stays.
    let yosemite = null;
    let yosemiteSettled = false;
    let yosemiteGlow = 0;
    // The camera backs away from him as the page scrolls (scene/yosemiteFlight.js). On a phone it's its camera
    // all along, so there it only keeps still for anyone who asks for less motion.
    const canFly = !captureMode && (mobileLayout || !reduceMotion);
    let flight = null;
    const loadYosemite = async () => {
      const urls = yosemiteUrls(mobileLayout);
      try {
        const textures = new THREE.TextureLoader();
        const [terrain, light, sunset] = await Promise.all([
          fromDownloads(urls.terrain).then(() => loader.loadAsync(urls.terrain)),
          fromDownloads(urls.light).then(() => textures.loadAsync(urls.light)),
          fromDownloads(urls.sunset).then(() => textures.loadAsync(urls.sunset)),
        ]);
        const built = createYosemiteBackdrop({ terrain, light, sunset, anisotropy: maxAnisotropy, mobile: mobileLayout });
        if (disposed) {
          built.dispose();
          return;
        }
        built.setAspect(viewportWidth / viewportHeight);
        await compiled(renderer.compileAsync(built.scene, built.camera), 'Yosemite shaders');
        await built.prepare(renderer, () => disposed);
        if (disposed) {
          built.dispose();
          return;
        }
        built.textures.forEach((texture) => renderer.initTexture(texture));
        yosemite = built;
        if (SHOW_FRAME_METER) yosemite.setClouds(tuning.cloudCount, tuning.cloudShape, tuning.cloudDensity);
        if (import.meta.env.DEV && window.__cherryScene) window.__cherryScene.yosemite = yosemite;
      } catch (error) {
        if (!disposed) console.error('Unable to load the Yosemite backdrop.', error);
      } finally {
        yosemiteSettled = true;
      }
    };
    // From one place to the other (scene/journey.js). It starts where the page wants it, once the scene is up.
    const journey = createJourney();
    const yosemiteAlpha = () => (yosemite ? journey.view.away : 0);
    let modelsAlpha = 1;
    let kitsuneAlpha = 0;
    let fadesStarted = false;
    const updateFades = (seconds) => {
      const wantKitsune = experienceStage.show === 'kitsune' && experienceStage.supported;
      const stopped = import.meta.env.DEV ? window.__cherryScene?.along : undefined; // held partway, for tests
      const go = stopped !== undefined ? journey.set(stopped) : !fadesStarted ? journey.set(wantKitsune ? 1 : 0) : journey.step(seconds, wantKitsune, yosemiteSettled && (kitsuneReady || kitsuneFailed), reduceMotion);
      fadesStarted = true;
      showAsFar(go);
    };
    const showAsFar = (go) => {
      modelsAlpha = modelsReady ? go.home : 0;
      kitsuneAlpha = kitsuneReady ? go.guest : 0;
      setKitsuneShown(kitsuneAlpha > 0);
    };
    // Once everything is loaded, the resolution's chosen (tryOut), then a few frames are drawn behind the loading
    // screen, one at each stage of the way from one page to the other and back, with everything there is in them,
    // even what's out of view till the page is scrolled: whatever's left (shapes and textures to upload, a shader
    // variant the compile missed) happens here, not when it's first seen. Then the page's own view is drawn, and
    // once the graphics chip has caught up the loading screen goes.
    const WARM_AT = [0, 0.3, 0.42, 0.5, 0.58, 0.75, 1];
    const WARM_FRAMES = WARM_AT.length + 3;
    let warmFrame = -1;
    const warm = () => warmFrame >= WARM_FRAMES;
    const loadedAll = () => modelsReady && cloudsSettled && (kitsuneReady || kitsuneFailed) && yosemiteSettled && mount.dataset.sceneLoaded === 'true';
    let unculled = [];
    const drawEverything = (on) => {
      irelia?.setWarming(on);
      unculled.forEach((object) => { object.frustumCulled = true; });
      unculled = [];
      if (!on) return;
      [scene, yosemite?.scene].forEach((each) => each?.traverse((object) => {
        if (!object.frustumCulled) return;
        object.frustumCulled = false;
        unculled.push(object);
      }));
    };
    const warmUp = () => {
      if (warm()) return;
      if (warmFrame < 0) {
        if (!loadedAll()) return;
        warmFrame = 0;
      }
      if (warmFrame === 0) {
        setStage('resolution');
        tryOut();
      } else if (warmFrame === 1) {
        setStage('first frame');
        drawEverything(true);
      } else if (warmFrame === WARM_AT.length + 1) drawEverything(false);
      const wanted = experienceStage.show === 'kitsune' ? 1 : 0;
      showAsFar(journey.set(WARM_AT[warmFrame - 1] ?? wanted));
      warmFrame += 1;
      progress('warm-up', warmFrame / WARM_FRAMES);
      if (!warm()) return;
      yosemiteGlow = 0;
      // Whole at once: the loading screen's fade is enough.
      renderer.domElement.style.transition = 'none';
    };
    // After the last of those frames.
    const warmedUp = () => {
      chipDone();
      lastRenderedAt = lastWindFrameAt = performance.now();
      setStage('done');
      markLoad('3D: warmed up');
      ready();
    };
    // How long a frame takes this device's graphics chip, at either end of the journey, drawn a few at a
    // time and waited for; and if that's too long for 60 a second, as fine a picture as it can manage. Done
    // while loading, since changing it later means making every buffer again.
    const onePixel = new Uint8Array(4);
    const chipDone = () => {
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, onePixel);
    };
    const timeFrames = (at) => {
      let least = Infinity;
      showAsFar(journey.set(at));
      const now = performance.now();
      let drawn = 0;
      // (The quicker of two goes: whatever else the machine's doing only ever slows it.)
      for (let go = 0; go < 2; go += 1) {
        const many = least > 60 && go ? 1 : 4;
        drawFrame(now + (drawn += 1) * 16);
        chipDone();
        const from = performance.now();
        for (let i = 0; i < many; i += 1) drawFrame(now + (drawn += 1) * 16);
        chipDone();
        least = Math.min(least, (performance.now() - from) / many);
      }
      return least;
    };
    const tryOut = () => {
      if (captureMode || tuning.pixelRatio != null) return;
      const floor = Math.min(1, TRIAL_LEAST_RATIO / fullRatio());
      const places = yosemite && kitsuneReady ? [0, 1] : [0];
      let took = [];
      let changed = false;
      for (let tries = 0; tries < 3; tries += 1) {
        took = places.map(timeFrames);
        const slowest = Math.max(...took);
        markLoad(`3D: ${slowest.toFixed(1)} ms a frame at ${pixelRatio().toFixed(2)}`);
        if (slowest <= TRIAL_MOST_MS || resolution <= floor) break;
        resolution = Math.max(floor, Math.floor(resolution * Math.sqrt(TRIAL_WANTED_MS / slowest) * 20) / 20);
        resizeBuffers();
        changed = true;
      }
      // Its buffers are new ones.
      if (changed) kitsuneGlow?.warm();
      lastRenderedAt = lastWindFrameAt = performance.now();
      mount.dataset.resolution = `${pixelRatio().toFixed(2)} (${took.map((ms) => ms.toFixed(1)).join(', ')} ms)`;
    };
    // Where the kitsune's view sits on screen, in CSS pixels from the bottom left: scaled down
    // about the bottom-right corner.
    const kitsuneShown = () => kitsune && kitsuneAlpha > 0;
    // Where his view sits (scene/kitsuneView.js).
    const kitsuneView = (width, height) => kitsuneViewOf({
      width, height, scale: flight ? 1 : experienceStage.scale,
    });
    // The kitsune's view at full size, which his camera and glow are sized to.
    const kitsuneFrame = () => {
      return { width: viewportWidth, height: viewportHeight };
    };
    // The pointer over the kitsune's view, -1 to 1 each way, or null when it's off the view.
    const kitsuneAt = (event) => {
      if (!kitsuneShown() || editor.editing()) return null;
      const view = kitsuneView(window.innerWidth, window.innerHeight);
      const x = (event.clientX - view.x) / view.width;
      const y = (window.innerHeight - event.clientY - view.y) / view.height;
      return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x: x * 2 - 1, y: y * 2 - 1 };
    };
    // The pointer (or a thumb, near enough) on the cat, and not on one of the page's cards. She's only
    // there with the camera that backs away: without it that part of the cliff is never seen.
    const onIreliaAt = (event, slop = 0) => {
      if (!irelia || !flight || event.target.closest?.('.gallery-page > *, .popup, .popup-backdrop, .navbar')) return false;
      return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].slice(0, slop ? 5 : 1).some(([x, y]) => {
        const at = kitsuneAt({ clientX: event.clientX + x * slop, clientY: event.clientY + y * slop });
        return at && irelia.hits(at.x, at.y);
      });
    };
    const hoverIrelia = (on) => {
      if (on === ireliaHovered) return;
      ireliaHovered = on;
      irelia?.setHovered(on);
      document.body.style.cursor = on || experienceStage.hovered >= 0 ? 'pointer' : '';
    };
    const kitsunePointer = (event) => {
      const at = kitsuneAt(event);
      if (!at) {
        kitsune?.pointer(null);
        return;
      }
      kitsune.pointer(at.x, at.y, event.timeStamp, experienceStage.hover);
    };
    // A tap on him, or near enough for a thumb once he's small, and not on one of the page's cards.
    const TAP_SLOP = 28; // px
    const tappedKitsune = (event) => {
      if (event.target.closest('.gallery-page > *')) return false;
      // (The role's card lets clicks through.)
      const card = document.querySelector('.kitsune-role:not(.kitsune-role-sizer)')?.getBoundingClientRect();
      if (card && event.clientX > card.left && event.clientX < card.right && event.clientY > card.top && event.clientY < card.bottom) return false;
      return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => {
        const at = kitsuneAt({ clientX: event.clientX + x * TAP_SLOP, clientY: event.clientY + y * TAP_SLOP });
        return at && kitsune.hits(at.x, at.y);
      });
    };
    // A click on the kitsune opens its lore; one on the store (or the rider in front of it) opens
    // the inspo. Clicks through the page's cards count; ones on anything that handles its own
    // click (links, buttons, fields, videos, photos that open) don't.
    const handleKitsuneClick = (event) => {
      if (event.target.closest('a, button, input, textarea, select, label, video, iframe, dialog, [role="button"], [role="dialog"], [contenteditable], .media-frame, .navbar, .scene-editor-panel, .kitsune-tuner, .scene-performance-control, .popup-backdrop')) return;
      // On phones there's no hover: a tap on the kitsune moves the role card on (Quests.jsx); the
      // lore opens from its own button.
      if (onIreliaAt(event, mobileLayout ? 14 : 0)) {
        openIrelia();
        return;
      }
      if (mobileLayout) {
        if (tappedKitsune(event)) tapKitsune();
        return;
      }
      const at = kitsuneAt(event);
      if (at && kitsune.hits(at.x, at.y)) openLore(event.clientX, event.clientY);
      else if (lawsonHit(event)) openInspo();
    };

    const pointer = new THREE.Vector2();
    const targetPointer = new THREE.Vector2();
    const petalWind = petalField.userData.wind;
    let lastWindFrameAt = performance.now();
    const handlePointerLeave = () => {
      petalWind.leave();
      hoverIrelia(false);
    };
    const startTime = performance.now();
    let animationFrame;
    let visible = !document.hidden;

    const handlePointerMove = (event) => {
      if (backgroundTap && Math.hypot(event.clientX - backgroundTap.x, event.clientY - backgroundTap.y) > 10) backgroundTap = null;
      if (mobileLayout || event.pointerType === 'touch') return;
      targetPointer.x = (event.clientX / window.innerWidth - 0.5) * 2;
      targetPointer.y = (event.clientY / window.innerHeight - 0.5) * 2;
      kitsune?.setSway(targetPointer.x, -targetPointer.y);
      if (event.pointerType === 'mouse') {
        kitsunePointer(event);
        hoverIrelia(onIreliaAt(event));
      }
      if (!reduceMotion && !editor.editing() && event.pointerType === 'mouse') {
        petalWind.move(targetPointer.x, -targetPointer.y, performance.now() / 1000, camera.aspect);
      }
    };
    let backgroundTap = null;
    const handleTapStart = (event) => {
      backgroundTap = null;
      if (!mobileLayout || reduceMotion || editor.editing() || !event.isPrimary || event.pointerType !== 'touch') return;
      if (event.target.closest('a, button, input, textarea, select, video, iframe, dialog, [role="button"], [contenteditable], .media-frame, .glass-effect, .glass-effect-2, .scene-editor-panel, .kitsune-tuner, .navbar')) return;
      backgroundTap = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), scroll: pageScrollY() };
    };
    const cancelTap = () => { backgroundTap = null; };
    const handleTapEnd = (event) => {
      const tap = backgroundTap;
      backgroundTap = null;
      if (!tap || event.pointerId !== tap.id || performance.now() - tap.at > 350 ||
          Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 10 || Math.abs(pageScrollY() - tap.scroll) > 5) return;
      // Use the actual canvas rectangle: Safari's toolbar can change the visible
      // area while the stable background canvas remains taller than the screen.
      const bounds = renderer.domElement.getBoundingClientRect();
      petalWind.burst((event.clientX - bounds.left) / bounds.width * 2 - 1,
        1 - (event.clientY - bounds.top) / bounds.height * 2, camera.aspect);
    };
    let lastScrollY = pageScrollY();
    let lastScrollAt = performance.now();
    let scrollPitch = 0;
    let targetScrollPitch = 0;
    // Whether the page is almost at its end, where the cat comes up.
    const NEAR_END = 0.86;
    let nearEnd = pageScrollShare() > NEAR_END;
    const handleScrollPitch = () => {
      nearEnd = pageScrollShare() > NEAR_END;
      if (!mobileLayout) return;
      const now = performance.now();
      const deltaY = pageScrollY() - lastScrollY;
      const deltaMs = Math.max(now - lastScrollAt, 1);
      lastScrollY = pageScrollY();
      lastScrollAt = now;
      targetScrollPitch = THREE.MathUtils.clamp(
        (deltaY / deltaMs) * (1000 / MOBILE_PITCH_SPEED),
        -1,
        1,
      );
    };
    const handleVisibility = () => {
      performanceMonitor.reset();
      visible = !document.hidden;
    };
    // svh/lvh remain stable while Safari expands/collapses its toolbar.
    const safeViewport = document.createElement('div');
    safeViewport.style.cssText = 'position:absolute;height:100svh;width:0;visibility:hidden;pointer-events:none';
    mount.appendChild(safeViewport);
    const measureStoreWidth = () => {
      if (!editableObjects.store) return;
      modelGroup.updateMatrixWorld(true);
      modelCamera.copy(camera);
      modelCamera.position.copy(baseCameraPosition);
      modelCamera.lookAt(baseCameraTarget);
      modelCamera.aspect = referenceAspect;
      modelCamera.updateProjectionMatrix();
      modelCamera.updateMatrixWorld(true);
      // Only the store's horizontal span in the authored frame matters: the
      // frame itself is what gets pinned, so its crop is preserved as-is.
      const projectedStore = new THREE.Box2();
      const { min, max } = street.shopBounds;
      for (const x of [min.x, max.x]) {
        for (const y of [min.y, max.y]) {
          for (const z of [min.z, max.z]) {
            const point = new THREE.Vector3(x, y, z).applyMatrix4(street.store.matrixWorld).project(modelCamera);
            projectedStore.expandByPoint(new THREE.Vector2(point.x, point.y));
          }
        }
      }
      modelBounds = { storeMinX: projectedStore.min.x, storeMaxX: projectedStore.max.x };
      // One box around the store and the rider in front of it, in the model group's frame as posed,
      // for clicks on them.
      const toModels = modelGroup.matrixWorld.clone().invert();
      const box = new THREE.Box3();
      box.union(street.shopBounds.clone().applyMatrix4(toModels.clone().multiply(street.store.matrixWorld)));
      street.rider.traverse((mesh) => {
        if (!mesh.isMesh) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        box.union(mesh.geometry.boundingBox.clone().applyMatrix4(toModels.clone().multiply(mesh.matrixWorld)));
      });
      modelBox = box.isEmpty() ? null : box;
    };
    let viewportWidth = mount.clientWidth;
    let viewportHeight = mount.clientHeight;
    let safeViewportHeight = safeViewport.clientHeight || viewportHeight;
    let modelBottomInset = 0;
    const modelView = { x: 0, y: 0, width: 0, height: 0, scale: 1, storeWidth: 0 };
    let modelViewSignature = '';
    const visualViewport = window.visualViewport;
    const updateModelAnchor = () => {
      const visibleBottom = visualViewport
        ? visualViewport.height + visualViewport.offsetTop
        : window.innerHeight;
      modelBottomInset = mobileLayout ? Math.max(0, viewportHeight - visibleBottom) : 0;
    };
    updateModelAnchor();
    const handleResize = () => {
      performanceMonitor.reset();
      updateModelAnchor();
      const width = mount.clientWidth;
      // Toolbar changes move only the model anchor, not the background or scale.
      if (mobileLayout && width === viewportWidth) return;
      if (mobileLayout) {
        mount.style.height = '';
        mount.style.height = `${mount.clientHeight}px`;
      }
      const height = Math.max(mount.clientHeight, 1);
      if (width === viewportWidth && height === viewportHeight) return;
      viewportWidth = width;
      viewportHeight = height;
      safeViewportHeight = safeViewport.clientHeight || height;
      updateModelAnchor();
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      yosemite?.setAspect(camera.aspect);
      petalField.material.uniforms.uAspect.value = camera.aspect;
      petalField.material.uniforms.uTanHalfFov.value = Math.tan(
        THREE.MathUtils.degToRad(camera.fov / 2),
      );
      kitsune?.setAspect(width / height);
      resizeBuffers();
    };
    // Every buffer, made again at the window's size and the resolution of the moment.
    const resizeBuffers = () => {
      renderer.setPixelRatio(pixelRatio());
      renderer.setSize(viewportWidth, viewportHeight);
      fitBuffers();
      const frame = kitsuneFrame();
      kitsuneGlow?.setSize(frame.width, frame.height, tuning.glowScale);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('click', handleKitsuneClick);
    window.addEventListener('pointerdown', handleTapStart, { passive: true });
    window.addEventListener('pointerup', handleTapEnd, { passive: true });
    window.addEventListener('pointercancel', cancelTap, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('blur', handlePointerLeave);
    const stopScrollPitch = onPageScroll(handleScrollPitch);
    window.addEventListener('resize', handleResize);
    visualViewport?.addEventListener('resize', updateModelAnchor, { passive: true });
    visualViewport?.addEventListener('scroll', updateModelAnchor, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    const stopScrollCancel = onPageScroll(cancelTap);

    let lastRenderedAt = 0;
    let lastPageScrollAt = -Infinity;
    let scrollFrame = 0;
    const stopScrollWatch = onPageScroll(() => { lastPageScrollAt = performance.now(); });
    // At most 60 frames a second (a 120 Hz display would otherwise draw the scene twice as often),
    // or 30 where this device has been found not to keep up (FRAME_JUDGE_*), or the preview's cap.
    let deviceCap = 60;
    try { if (localStorage.getItem(FRAME_CAP_KEY) === '30') deviceCap = 30; } catch { /* Storage unavailable: 60. */ }
    const capFor = () => tuning.frameCap ?? deviceCap;
    let judgeFrom = 0;
    let judgedFrames = 0;
    let lateFrames = 0;
    // Called with each drawn frame's gap from the last: drops this device to 30 if it can't keep 60.
    const judgeFrame = (now, gap) => {
      if (deviceCap !== 60 || tuning.frameCap != null || !warm() || gap > 250) return;
      judgeFrom ||= now + FRAME_JUDGE_SETTLE_MS;
      if (now < judgeFrom || judgedFrames >= FRAME_JUDGE_FRAMES) return;
      judgedFrames += 1;
      if (gap > 1.5 * (1000 / 60)) lateFrames += 1;
      if (judgedFrames < FRAME_JUDGE_FRAMES || lateFrames <= FRAME_LATE_SHARE * FRAME_JUDGE_FRAMES) return;
      deviceCap = 30;
      frameInterval = 1000 / 30;
      setTargetFps(30);
      try { localStorage.setItem(FRAME_CAP_KEY, '30'); } catch { /* As above. */ }
    };
    let frameInterval = capFor() ? 1000 / capFor() : 0;
    setTargetFps(capFor() || null);
    // The preview's render settings, live (antialiasing waits for a reload).
    const petalCount = petalField.geometry.instanceCount;
    const cloudsAsTuned = () => yosemite?.setClouds(tuning.cloudCount, tuning.cloudShape, tuning.cloudDensity);
    let tuned = '';
    const applyTuning = () => {
      cloudsAsTuned();
      // (The clouds' sliders shouldn't make every buffer anew.)
      const { cloudCount, cloudShape, cloudDensity, ...rest } = tuning;
      if (tuned === JSON.stringify(rest)) return;
      tuned = JSON.stringify(rest);
      resizeBuffers();
      petalField.geometry.instanceCount = Math.round(petalCount * tuning.petals);
      frameInterval = capFor() ? 1000 / capFor() : 0;
      setTargetFps(capFor() || null);
    };
    if (SHOW_FRAME_METER) applyTuning();
    const stopTuning = onTuningChange(applyTuning);
    const profiler = createFrameProfiler(renderer.getContext());
    // Where the camera is at a moment: swaying by itself (on phones) or with the pointer, and breathing.
    const placeCamera = (seconds) => {
      const x = mobileLayout ? (reduceMotion ? 0 : Math.sin((seconds * Math.PI * 2) / MOBILE_YAW_PERIOD)) : pointer.x;
      const y = mobileLayout ? scrollPitch : pointer.y;
      camera.position.set(
        baseCameraPosition.x + x * PARALLAX_CAMERA_SWAY.x,
        baseCameraPosition.y - y * PARALLAX_CAMERA_SWAY.y + Math.sin(seconds * 0.18) * PARALLAX_CAMERA_SWAY.bob,
        baseCameraPosition.z,
      );
      // Translate, then counter-rotate around the scene's saved focal point: depth without losing the subject.
      parallaxFocalPoint.set(
        baseCameraTarget.x - x * PARALLAX_FOCUS_SWAY.x,
        baseCameraTarget.y + y * PARALLAX_FOCUS_SWAY.y,
        baseCameraTarget.z,
      );
      camera.lookAt(parallaxFocalPoint);
    };
    // The same view as modelCamera's over the whole screen, and `margin` CSS pixels past it all round.
    const aimWorld = (view, near, far, margin = 0) => {
      worldCamera.copy(camera);
      worldCamera.near = near;
      worldCamera.far = far;
      worldCamera.setViewOffset(
        view.width, view.height,
        -view.x - margin, -(viewportHeight - view.y - view.height) - margin,
        viewportWidth + margin * 2, viewportHeight + margin * 2,
      );
      worldCamera.position.y += journey.view.lift;
      worldCamera.rotateX(journey.view.rise);
      worldCamera.updateMatrixWorld();
    };
    // Fuji's pictures (scene/fujiTerrain.js), drawn while loading, and again only if the window or the resolution
    // changes. From the middle of the camera's sway, with room round the edges for all of it.
    const stillCamera = new THREE.PerspectiveCamera();
    const PICTURE_ROOM = 0.10; // of the authored view's height: the sway turns it by up to 0.06
    const PICTURE_FINER = 1.4; // than the screen
    let pictured = '';
    const drawFuji = (view) => {
      const wanted = `${viewportWidth}|${viewportHeight}|${renderer.getPixelRatio()}|${modelBounds.storeMinX}`;
      if (!fuji || !modelsReady || wanted === pictured) return;
      pictured = wanted;
      const room = Math.round(view.height * PICTURE_ROOM);
      const width = viewportWidth + room * 2;
      stillCamera.copy(camera);
      stillCamera.position.copy(baseCameraPosition);
      stillCamera.lookAt(baseCameraTarget);
      stillCamera.near = 20;
      stillCamera.far = 9000;
      stillCamera.layers.set(0);
      const see = (top, height) => {
        stillCamera.setViewOffset(view.width, view.height, -view.x - room, -(viewportHeight - view.y - view.height) - room + top, width, height);
        stillCamera.updateMatrixWorld();
      };
      const whole = viewportHeight + room * 2;
      see(0, whole);
      // Nothing of it above its summit, nor below where the street begins.
      const top = Math.max(0, Math.floor((0.5 - fuji.topIn(stillCamera) / 2) * whole) - 4);
      const foot = Math.min(whole, whole - street.horizon(stillCamera, whole) + room * 2);
      see(top, Math.max(1, foot - top));
      const finer = renderer.getPixelRatio() * PICTURE_FINER;
      fuji.drawPicture(renderer, stillCamera, width * finer, (foot - top) * finer);
    };
    // The mountain and the sky.
    const drawWorld = (seconds) => {
      fuji?.setTime(seconds);
      worldCamera.layers.set(0);
      renderer.render(scene, worldCamera);
    };
    const animate = (now = performance.now()) => {
      animationFrame = window.requestAnimationFrame(animate);
      // A frame arriving a hair early (the display's timing wobbles) still counts: without the
      // slack, a 60 cap on a 60 Hz display would drop frames at random.
      if (!visible || now - lastRenderedAt < frameInterval - FRAME_SLACK_MS) return;
      // While the page scrolls (the preview's render settings): draw every other frame, or hold the
      // last one, leaving the GPU to the scrolling and the glass it moves over.
      if (tuning.scrolling !== 'full' && now - lastPageScrollAt < SCROLL_SETTLE_MS) {
        scrollFrame += 1;
        if (tuning.scrolling === 'paused' || scrollFrame % 2) return;
      }
      // Nobody sees it till it's all loaded: the graphics chip's better off with the loading.
      if (!warm() && !loaderHidden() && !loadedAll()) {
        lastRenderedAt = lastWindFrameAt = now;
        return;
      }
      judgeFrame(now, now - lastRenderedAt);
      lastRenderedAt = now;
      if (mount.dataset.sceneLoaded === 'true') updateFades(THREE.MathUtils.clamp((now - lastWindFrameAt) / 1000, 0, 0.05));
      const warming = !warm();
      warmUp();
      drawFrame(now);
      if (warming && warm()) warmedUp();
    };
    // One frame, at `now`. Everything that needs a buffer of its own is drawn first (the clouds, the
    // reflections, the other sky while it's coming in), then the whole view in one go into the stage
    // (scene/stage.js), then onto the canvas: and over that, on the ledge, the kitsune and his glow.
    const drawFrame = (now) => {
      const frameStart = performance.now();
      profiler.begin('update');

      // Watched only once warmed up: the warm-up's frames (behind the loading screen) are slow on purpose.
      if (mount.dataset.sceneLoaded === 'true' && warm() && !editor.editing() && !captureMode) {
        if (performanceMonitor.sample(now)) lowPerformanceRef.current?.();
      } else performanceMonitor.reset();
      const elapsed = (performance.now() - startTime) / 1000;
      const held = import.meta.env.DEV ? window.__cherryScene?.held : null; // a clock stopped, for tests
      const motionTime = reduceMotion ? 0.5 : held ?? elapsed;
      if (held == null) pointer.lerp(targetPointer, 0.035);
      if (captureMode) pointer.set(0, 0);
      const windDt = Math.max(0, now - lastWindFrameAt) / 1000;
      lastWindFrameAt = now;
      if (!reduceMotion && held == null) {
        if (petalWind.step(windDt, motionTime, camera.aspect)) {
          petalField.geometry.attributes.aWindMotion.needsUpdate = true;
        }
      }
      if (editor.editing()) {
        orbitControls.update();
      } else {
        if (mobileLayout) {
          if (reduceMotion) {
            targetScrollPitch = 0;
            scrollPitch = 0;
          } else {
            if (now - lastScrollAt > MOBILE_PITCH_SETTLE_MS) targetScrollPitch = 0;
            scrollPitch += (targetScrollPitch - scrollPitch) * (targetScrollPitch === 0 ? 0.06 : 0.18);
          }
        }
        placeCamera(motionTime);
      }
      petalField.material.uniforms.uTime.value = motionTime + journey.view.blown;
      petalField.material.uniforms.uAspect.value = camera.aspect;
      petalField.material.uniforms.uTanHalfFov.value = Math.tan(
        THREE.MathUtils.degToRad(camera.fov / 2),
      );
      profiler.end('update');
      renderer.setViewport(0, 0, viewportWidth, viewportHeight);
      renderer.autoClear = true;
      // (The editor looks from anywhere, and may move it: no picture will do.)
      if (editor.editing()) pictured = '';
      if (editor.editing()) {
        fuji?.setLive(true);
        camera.layers.enableAll();
        stage.begin(viewportWidth, viewportHeight);
        renderer.render(scene, camera);
        stage.end();
        renderer.setViewport(0, 0, viewportWidth, viewportHeight);
        stage.show();
      } else {
        const yosemiteShown = yosemiteAlpha();
        const { streaks } = journey.view;
        tintScene(yosemiteShown);
        // Only where the page still lays its own tint over, and only on that: set on the page, all of it would
        // be styled again every frame of the flight.
        if (!tinted) {
          const share = yosemiteShown.toFixed(3);
          for (const tint of tints) {
            if (tint.dataset.yosemite === share) continue;
            tint.dataset.yosemite = share;
            tint.style.setProperty('--yosemite-shown', share);
          }
        }
        if (yosemiteShown > 0) {
          // The alpenglow deepens over the first seconds on the page.
          if (kitsuneAlpha > 0) yosemiteGlow = Math.min(1, yosemiteGlow + Math.min(windDt, 0.05) / 7);
          // The camera on the ledge turns, and the mountains with it. The phone's slow yaw stands in
          // for the pointer.
          const swayX = mobileLayout ? (reduceMotion ? 0 : Math.sin((motionTime * Math.PI * 2) / MOBILE_YAW_PERIOD)) : reduceMotion ? 0 : pointer.x;
          let look = STILL_LOOK;
          let lens = 1;
          if (kitsune) {
            if (mobileLayout || reduceMotion) kitsune.setSway(swayX, mobileLayout ? -scrollPitch : 0);
            look = kitsune.turnCamera(Math.min(windDt, 0.05));
            lens = (kitsune.camera.projectionMatrix.elements[5] * kitsuneFrame().height) / (yosemite.camera.projectionMatrix.elements[5] * viewportHeight);
          }
          if (canFly && kitsune && !flight) {
            flight = createYosemiteFlight({ kitsune, yosemite, phone: mobileLayout });
            // The page leaves room for it (App.css).
            if (!reduceMotion) document.documentElement.dataset.yosemiteFlight = '';
            if (import.meta.env.DEV) window.__flight = flight;
          }
          if (flight) {
            kitsune.setAspect(viewportWidth / viewportHeight);
            yosemite.setAspect(viewportWidth / viewportHeight);
          }
          yosemite.update(renderer, look, lens, motionTime, reduceMotion ? 1 : yosemiteGlow);
          if (flight) {
            const scrolled = mobileLayout ? document.querySelector('.quests')?.scrollTop ?? 0 : pageScrollY();
            const covered = mobileLayout ? Math.max(0, viewportHeight - safeViewportHeight) / viewportHeight : 0;
            flight.update(reduceMotion ? 0 : scrolled / viewportHeight, look, Math.min(windDt, 0.05), covered);
          }
          // No higher than its sky was photographed: hardly at all through a phone's lens, which sees further up.
          yosemite.camera.rotateX(Math.min(journey.view.drop, journey.view.drop / 0.23 * THREE.MathUtils.degToRad(Math.max(0, 24.1 - yosemite.camera.fov / 2))));
          yosemite.camera.updateMatrixWorld();
        } else {
          yosemiteGlow = 0;
          flight?.reset();
        }
        // The store is framed with the authored camera and aspect in a viewport whose bottom-right
        // corner is pinned to the screen's, so the editor's framing and crop are reproduced exactly
        // and only scale down. That view, extended past its frame to the whole screen, draws the
        // mountain and sky, then (the depth cleared: they're kilometres off) the store's street.
        const inset = mobileLayout ? Math.max(0, viewportHeight - safeViewportHeight) : 0;
        const view = sceneViewport(
          viewportWidth,
          viewportHeight,
          referenceAspect,
          modelBounds,
          inset,
          modelBottomInset,
          mobileLayout ? 0.9 : 0.6,
          modelView,
        );
        // Up a little from the authored crop, for the kerb and the wet road before it.
        view.y += view.height * 0.04;
        modelCamera.copy(camera);
        modelCamera.aspect = referenceAspect;
        modelCamera.updateProjectionMatrix();
        // Not once the view's lifted clear of it.
        const drawHome = yosemiteShown < 1;
        const drawStreet = modelsReady && drawHome && journey.view.rise < 0.52 && !auditOff('store');
        // The store and rider, faded out while the kitsune shows. Clickable while mostly there.
        modelsDrawn = modelsReady && modelsAlpha > 0.5 && !journey.view.moving ? view : null;
        const background = scene.background;
        if (drawHome) duskSky?.update(renderer, motionTime);
        street?.setTime(motionTime);
        if (drawStreet) {
          profiler.begin('reflections');
          aimWorld(view, 2, 160);
          scene.background = null;
          street.drawReflection(scene, worldCamera, viewportWidth, viewportHeight, renderer.getPixelRatio() * (lowPower ? 0.35 : 0.4));
          scene.background = background;
          profiler.end('reflections');
        }
        const drawFade = drawHome && yosemiteShown > 0;
        if (drawHome) drawFuji(view);
        if (drawFade) yosemiteFade.draw(yosemite.scene, yosemite.camera);
        scene.background = null; // the sky covers it all
        aimWorld(view, 20, 9000);
        // Half as fine is plenty for what's about to be smeared.
        stage.begin(viewportWidth, viewportHeight, streaks > 0.5);
        renderer.autoClear = false;
        profiler.begin('sky');
        if (drawHome) {
          // No lower than where the street's own ground begins: all under that is painted over.
          const covered = drawStreet ? street.horizon(worldCamera, viewportHeight) * stage.share : 0;
          renderer.setScissorTest(covered > 0);
          if (covered > 0) renderer.setScissor(0, covered, viewportWidth, viewportHeight);
          drawWorld(motionTime);
          renderer.setScissorTest(false);
        }
        else renderer.render(yosemite.scene, yosemite.camera);
        profiler.end('sky');
        if (drawStreet) {
          renderer.clearDepth();
          aimWorld(view, 2, 400);
          worldCamera.layers.set(1);
          profiler.begin('store & rider');
          renderer.render(scene, worldCamera);
          profiler.end('store & rider');
        }
        if (drawFade) yosemiteFade.put(yosemiteShown, { streaks, flown: journey.view.flown });
        // No blossoms over Yosemite: they go as it comes.
        if (!auditOff('petals') && yosemiteShown < 1) {
          renderer.clearDepth();
          camera.layers.set(2);
          camera.rotateX(journey.view.rise * 0.7);
          camera.updateMatrixWorld();
          profiler.begin('falling petals');
          petalField.material.uniforms.uOpacity.value = 1 - yosemiteShown;
          renderer.render(scene, camera);
          profiler.end('falling petals');
        }
        stage.end();
        renderer.setViewport(0, 0, viewportWidth, viewportHeight);
        if (streaks > 0) streakBlur.render(streaks, journey.view.flown);
        else stage.show();
        // (He's never in sight while there are streaks: journey.js.)
        if (kitsuneShown() && streaks === 0 && !auditOff('kitsune')) {
          if (!experienceStage.hover) kitsune.clearHover();
          // The role card's cycling tail lights up and fades out over its turn.
          kitsune.setHighlight(experienceStage.cycleTail, cycleGlow(now));
          profiler.begin('kitsune: tails physics');
          kitsune.update(Math.min(windDt, 0.05), now, { turned: yosemiteShown > 0 });
          irelia?.update(windDt, now / 1000, mobileLayout || nearEnd);
          chimes?.update(kitsune, kitsuneAlpha, Math.min(windDt, 0.05));
          profiler.end('kitsune: tails physics');
          const shown = kitsuneView(viewportWidth, viewportHeight);
          profiler.begin('kitsune: draw & glow');
          kitsuneGlow.render(shown.x, shown.y - Math.round(viewportHeight * 0.7 * journey.view.sink), shown.width, shown.height, kitsuneAlpha);
          profiler.end('kitsune: draw & glow');
        }
        // The tails' chimes fade out as soon as the page heads off the quests page, and back in on return.
        chimes?.setPresent(experienceStage.show === 'kitsune');
        scene.background = background;
        if (import.meta.env.DEV) {
          const signature = `${view.x}|${view.y}|${view.width}|${view.height}`;
          if (signature !== modelViewSignature) {
            modelViewSignature = signature;
            mount.dataset.modelViewport = JSON.stringify(view);
          }
        }
      }
      // The frame into the page's copies of the backdrop, for its glass to blur (sceneMirror.jsx).
      profiler.begin('glass copy');
      drawSceneMirrors(renderer.domElement, mount.dataset.sceneLoaded === 'true', warmFrame > 0 && !warm());
      profiler.end('glass copy');
      profiler.endFrame(frameStart);
      markFrame(now);
      if (captureMode && captureRequested.current) {
        captureRequested.current = false;
        renderer.domElement.toBlob(async blob => {
          try {
            const response = await fetch(`/__scene-snapshot?kind=${mobileLayout ? 'mobile' : 'desktop'}`, { method: 'POST', body: blob });
            setCaptureStatus(response.ok ? 'Snapshot saved' : 'Snapshot failed');
          } catch { setCaptureStatus('Snapshot failed'); }
        }, 'image/webp', .88);
      }
    };

    if (import.meta.env.DEV && window.__cherryScene) window.__cherryScene.draw = animate; // scripts/perf/passes.mjs
    animate();

    return () => {
      disposed = true;
      experienceStage.supported = false;
      street?.dispose();
      duskSky?.dispose();
      fuji?.dispose();
      stage.dispose();
      yosemiteFade.dispose();
      streakBlur.dispose();
      delete document.documentElement.dataset.sceneTinted;
      yosemite?.dispose();
      for (const tint of tints) {
        delete tint.dataset.yosemite;
        tint.style.removeProperty('--yosemite-shown');
      }
      delete document.documentElement.dataset.yosemiteFlight;
      kitsuneGlow?.dispose();
      irelia?.dispose();
      kitsune?.dispose();
      chimes?.dispose();
      setTargetFps(null);
      stopTuning();
      stopScrollWatch();
      document.body.style.cursor = '';
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('click', handleKitsuneClick);
      closeLore();
      closeInspo();
      window.removeEventListener('pointerdown', handleTapStart);
      window.removeEventListener('pointerup', handleTapEnd);
      window.removeEventListener('pointercancel', cancelTap);
      document.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
      stopScrollPitch();
      window.removeEventListener('resize', handleResize);
      visualViewport?.removeEventListener('resize', updateModelAnchor);
      visualViewport?.removeEventListener('scroll', updateModelAnchor);
      document.removeEventListener('visibilitychange', handleVisibility);
      stopScrollCancel();
      editor.dispose();
      transformControls.detach();
      transformControls.dispose();
      orbitControls.dispose();
      editorApiRef.current = null;
      scene.traverse((object) => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => {
            Object.values(material).forEach((value) => {
              if (value?.isTexture) value.dispose();
            });
            material.dispose();
          });
        }
      });
      environmentTarget?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      safeViewport.remove();
      mount.style.height = '';
      delete mount.dataset.modelViewport;
      delete mount.dataset.sceneLoaded;
      if (import.meta.env.DEV) delete window.__cherryScene;
    };
  }, [mobileLayout]);

  const toggleEditing = () => {
    const nextEditing = !editing;
    setEditing(nextEditing);
    editorApiRef.current?.setEditing(nextEditing);
    setEditorStatus(nextEditing ? 'Orbit to move the camera' : 'Editor closed');
  };

  const chooseSelection = (name) => {
    setSelection(name);
    if (name === 'focus') setTransformMode('translate');
    editorApiRef.current?.select(name);
    setEditorStatus(
      name === 'camera'
        ? 'Orbit to move the camera'
        : name === 'focus'
          ? 'Drag the focal point to change the parallax orbit'
          : `Drag the ${name} gizmo`,
    );
  };

  const chooseTransformMode = (mode) => {
    setTransformMode(mode);
    editorApiRef.current?.setTransformMode(mode);
  };

  const updatePoseValue = (section, index, value) => {
    editorApiRef.current?.update(section, index, value);
  };

  const updateFogDensity = (value) => {
    editorApiRef.current?.setFogDensity(value);
  };

  const updateBackdropFogDensity = (value) => {
    editorApiRef.current?.setBackdropFogDensity(value);
  };

  const copyPose = async () => {
    const pose = editorApiRef.current?.getPose();
    if (!pose) return;
    await navigator.clipboard.writeText(JSON.stringify(pose, null, 2));
    setEditorStatus('Pose JSON copied');
  };

  const savePose = () => {
    editorApiRef.current?.save();
    setEditorStatus('Pose saved in this browser');
  };

  const resetPose = () => {
    editorApiRef.current?.reset();
    setEditorStatus('Default pose restored');
  };

  return (
    <>
      {captureMode && sceneReady && <button style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 3000 }} onClick={() => { captureRequested.current = true; setCaptureStatus('Saving snapshot…'); }}>{captureStatus}</button>}
      <div ref={mountRef} className="cherry-blossom-scene" aria-hidden="true" />
      {SCENE_EDITOR_ENABLED && sceneReady && !onQuests && <button
        type="button"
        className="scene-editor-toggle"
        aria-pressed={editing}
        onClick={toggleEditing}
      >
        {editing ? 'Exit scene edit' : 'Edit 3D scene'}
      </button>}
      {SCENE_EDITOR_ENABLED && sceneReady && onQuests && <button
        type="button"
        className="scene-editor-toggle"
        aria-pressed={kitsuneEditing}
        onClick={() => setKitsuneEditing(!kitsuneEditing)}
      >
        {kitsuneEditing ? 'Exit scene edit' : 'Edit 3D scene'}
      </button>}
      {SCENE_EDITOR_ENABLED && onQuests && kitsuneEditing && (
        <div className="kitsune-tuner kitsune-tuner--editor">
          <Suspense fallback={null}><TailPoseTuner /><TailLightTuner /></Suspense>
        </div>
      )}

      {SCENE_EDITOR_ENABLED && sceneReady && editing && !onQuests && (
        <aside className="scene-editor-panel" aria-label="3D scene editor">
          <header>
            <div>
              <span>Scene posing mode</span>
              <strong>{OBJECT_LABELS[selection]}</strong>
            </div>
            <button type="button" aria-label="Close scene editor" onClick={toggleEditing}>×</button>
          </header>

          <div className="scene-editor-tabs" role="group" aria-label="Object selection">
            {['camera', 'focus', 'backdrop', 'store', 'rider'].map((name) => (
              <button
                type="button"
                key={name}
                className={selection === name ? 'is-active' : ''}
                onClick={() => chooseSelection(name)}
              >
                {TAB_LABELS[name]}
              </button>
            ))}
          </div>

          {selection !== 'camera' && selection !== 'focus' && (
            <div className="scene-editor-modes" role="group" aria-label="Transform mode">
              {['translate', 'rotate', 'scale'].map((mode) => (
                <button
                  type="button"
                  key={mode}
                  className={transformMode === mode ? 'is-active' : ''}
                  onClick={() => chooseTransformMode(mode)}
                >
                  {mode}
                </button>
              ))}
            </div>
          )}

          <SceneVectorInput
            label="Position"
            values={poseReadout.position}
            step="0.05"
            onChange={(index, value) => updatePoseValue('position', index, value)}
          />

          {selection === 'camera' ? (
            <>
              <SceneVectorInput
                label="Center focal point"
                values={poseReadout.target}
                step="0.05"
                onChange={(index, value) => updatePoseValue('target', index, value)}
              />
              <label className="scene-editor-fov">
                <span>Field of view</span>
                <div>
                  <button
                    type="button"
                    className="scene-editor-stepper"
                    aria-label="Decrease field of view"
                    onClick={() => updatePoseValue('fov', 0, poseReadout.fov - 1)}
                  >
                    −
                  </button>
                  <input
                    type="range"
                    min="15"
                    max="100"
                    step="1"
                    value={poseReadout.fov}
                    onChange={(event) => updatePoseValue('fov', 0, Number(event.target.value))}
                  />
                  <output>{Math.round(poseReadout.fov)}°</output>
                  <button
                    type="button"
                    className="scene-editor-stepper"
                    aria-label="Increase field of view"
                    onClick={() => updatePoseValue('fov', 0, poseReadout.fov + 1)}
                  >
                    +
                  </button>
                </div>
              </label>
            </>
          ) : selection === 'focus' ? (
            <p className="scene-editor-help scene-editor-focus-help">
              This target controls where normal mouse parallax orbits and looks.
            </p>
          ) : (
            <>
              <SceneVectorInput
                label="Rotation (degrees)"
                values={poseReadout.rotation}
                step="1"
                onChange={(index, value) => updatePoseValue('rotation', index, value)}
              />
              <SceneVectorInput
                label="Scale"
                values={poseReadout.scale}
                step="0.05"
                onChange={(index, value) => updatePoseValue('scale', index, value)}
              />
            </>
          )}

          <label className="scene-editor-fov scene-editor-fog">
            <span>Scene fog</span>
            <div>
              <button
                type="button"
                className="scene-editor-stepper"
                aria-label="Decrease fog density"
                onClick={() => updateFogDensity(fogDensity - 0.002)}
              >
                −
              </button>
              <input
                type="range"
                min="0"
                max="0.12"
                step="0.001"
                aria-label="Fog density"
                value={fogDensity}
                onChange={(event) => updateFogDensity(Number(event.target.value))}
              />
              <output>{fogDensity.toFixed(3)}</output>
              <button
                type="button"
                className="scene-editor-stepper"
                aria-label="Increase fog density"
                onClick={() => updateFogDensity(fogDensity + 0.002)}
              >
                +
              </button>
            </div>
          </label>

          <label className="scene-editor-fov scene-editor-fog">
            <span>Backdrop fog</span>
            <div>
              <button
                type="button"
                className="scene-editor-stepper"
                aria-label="Decrease backdrop fog density"
                onClick={() => updateBackdropFogDensity(backdropFogDensity - 0.002)}
              >
                −
              </button>
              <input
                type="range"
                min="0"
                max="0.12"
                step="0.001"
                aria-label="Backdrop fog density"
                value={backdropFogDensity}
                onChange={(event) => updateBackdropFogDensity(Number(event.target.value))}
              />
              <output>{backdropFogDensity.toFixed(3)}</output>
              <button
                type="button"
                className="scene-editor-stepper"
                aria-label="Increase backdrop fog density"
                onClick={() => updateBackdropFogDensity(backdropFogDensity + 0.002)}
              >
                +
              </button>
            </div>
          </label>

          <p className="scene-editor-help">
            Left-drag orbits · right-drag pans · wheel zooms
          </p>
          <div className="scene-editor-actions">
            <button type="button" onClick={copyPose}>Copy JSON</button>
            <button type="button" onClick={savePose}>Save pose</button>
            <button type="button" onClick={resetPose}>Reset</button>
          </div>
          <p className="scene-editor-status" aria-live="polite">{editorStatus}</p>
        </aside>
      )}
    </>
  );
}
