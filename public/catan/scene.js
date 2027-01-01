// The 3D table: board, pieces, dice, camera, picking. No game rules in here.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { VERTS, EDGES, HEX_COORDS, hexCenter, RES } from './rules.js';
import * as T from './textures.js';
import * as M from './models.js';

const { TILE_H } = M;
const ease = { out: (t) => 1 - (1 - t) ** 3, inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), bounce: (t) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; }, back: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2 };
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

export class Board3D {
  constructor(container) {
    this.el = container;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.shadowMap.enabled = !window.__lite; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.92;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);

    const s = (this.scene = new THREE.Scene());
    s.background = new THREE.Color(0x120b08); s.fog = new THREE.Fog(0x120b08, 22, 50);
    const pm = new THREE.PMREMGenerator(r);
    s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; s.environmentIntensity = 0.38;

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.5, 90);
    this.camera.position.set(0, 12.5, 10.5);
    const c = (this.controls = new OrbitControls(this.camera, r.domElement));
    c.enableDamping = true; c.dampingFactor = 0.07; c.minDistance = 5; c.maxDistance = 46; c.minPolarAngle = 0.15; c.maxPolarAngle = 1.32;
    c.enablePan = false; c.rotateSpeed = 0.7; c.zoomSpeed = 0.8; c.target.set(0, 0, 0);

    this.tweens = []; this.targets = null; this.pieces = new Map(); this.hexGroups = []; this.tokens = [];
    this.raycaster = new THREE.Raycaster(); this.mouse = new THREE.Vector2(); this.hover = null;
    this.buildTable(); this.buildLights();
    this.world = new THREE.Group(); s.add(this.world);
    this.fx = new THREE.Group(); s.add(this.fx);
    this.tex = { glow: T.glowTexture(), shadow: T.softShadowTexture() };
    this.buildDust();
    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(container); this.resize();
    r.setAnimationLoop(() => this.frame());
  }

  // ------------------------------------------------------------ static set dressing
  buildTable() {
    const { map, bump } = T.tableTextures();
    map.repeat.set(3, 3); bump.repeat.set(3, 3);
    const t = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.4, roughness: 0.62, metalness: 0, envMapIntensity: 0.5 }));
    t.rotation.x = -Math.PI / 2; t.receiveShadow = true; this.scene.add(t); this.table = t;
  }

  buildDust() {
    const n = 260; const pos = new Float32Array(n * 3); this.dust = { n, pos, seed: new Float32Array(n * 4) };
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 17; pos[i * 3 + 1] = 0.4 + Math.random() * 8; pos[i * 3 + 2] = (Math.random() - 0.5) * 15;
      for (let k = 0; k < 4; k++) this.dust.seed[i * 4 + k] = Math.random() * 6.28;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.Points(g, new THREE.PointsMaterial({ map: T.glowTexture(), size: 0.14, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffe3b8, sizeAttenuation: true, fog: false }));
    m.frustumCulled = false; this.scene.add(m); this.dustPts = m;
  }

  buildLights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xc9d8ff, 0x7a4d2c, 0.62));
    const key = (this.key = new THREE.SpotLight(0xffe1b8, 4.6, 0, 0.5, 1, 0));
    key.position.set(-3.5, 17, 7.5); key.target.position.set(0, 0, 0);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.00025; key.shadow.normalBias = 0.025; key.shadow.camera.near = 8; key.shadow.camera.far = 32; key.shadow.radius = 3.5;
    s.add(key, key.target);
    const rim = new THREE.DirectionalLight(0x9fc0ff, 0.5); rim.position.set(8, 6, -9); s.add(rim);
  }

  // ------------------------------------------------------------ board
  clearWorld() {
    const dispose = (o) => {
      if (o.geometry) o.geometry.dispose();
      [].concat(o.material || []).forEach((m) => { if (m.userData && m.userData.keep) return; ['map', 'bumpMap'].forEach((k) => m[k] && m[k].dispose()); m.dispose(); });
    };
    while (this.world.children.length) { const c = this.world.children[0]; c.traverse(dispose); this.world.remove(c); }
  }

  setGame(state) {
    this.state = state;
    this.clearWorld();
    this.pieces.clear(); this.tokens = []; this.hexGroups = [];
    // sea frame
    const RF = 6.0; const sh = new THREE.Shape();
    for (let k = 0; k < 6; k++) { const a = (60 * k * Math.PI) / 180; const x = Math.cos(a) * RF, y = Math.sin(a) * RF; k ? sh.lineTo(x, y) : sh.moveTo(x, y); }
    const fg = new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.16, bevelSegments: 4, curveSegments: 1 });
    fg.rotateX(Math.PI / 2); fg.translate(0, 0.06, 0);
    const sea = T.seaTexture(); sea.repeat.set(0.16, 0.16);
    const frame = new THREE.Mesh(fg, [new THREE.MeshPhysicalMaterial({ map: sea, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.35, color: 0xd7ecf5 }), new THREE.MeshStandardMaterial({ color: 0x8b5a33, roughness: 0.7 })]);
    frame.receiveShadow = true; frame.castShadow = true; this.world.add(frame);

    // shallow water: a pale halo around every land hex, so the coast reads like printed shoreline
    const shallow = new THREE.MeshBasicMaterial({ color: 0xa6ecff, transparent: true, opacity: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
    const shoal = new THREE.ShapeGeometry(M.hexShape(1.2)).rotateX(Math.PI / 2);
    const shoal2 = new THREE.ShapeGeometry(M.hexShape(1.09)).rotateX(Math.PI / 2);
    HEX_COORDS.forEach((hx) => { const c = hexCenter(hx); [shoal, shoal2].forEach((g, k) => { const m = new THREE.Mesh(g, shallow); m.position.set(c.x, 0.113 + k * 0.001, c.z); m.renderOrder = 0; this.world.add(m); }); });

    const tg = M.tileGeometry(); const card = T.cardboardTexture();
    const tops = {};
    state.hexes.forEach((h, i) => {
      const c = hexCenter(HEX_COORDS[i]); const g = new THREE.Group(); g.position.set(c.x, 0, c.z);
      const kind = h.res;
      if (!tops[kind]) { const tx = T.terrainTexture(kind, 3 + RES.indexOf(kind) + 1); tx.repeat.set(0.5, 0.5); tx.offset.set(0.5, 0.5); tops[kind] = new THREE.MeshStandardMaterial({ map: tx, roughness: 0.78 }); tops[kind].userData.side = new THREE.MeshStandardMaterial({ map: card, roughness: 0.85 }); }
      const tile = new THREE.Mesh(tg, [tops[kind], tops[kind].userData.side]); tile.castShadow = tile.receiveShadow = true; g.add(tile);
      g.add(M.terrainDeco(kind, i + 1));
      if (h.num) { const tk = M.makeToken(T.tokenTexture(h.num)); tk.position.set(0, TILE_H, 0); tk.userData = { hex: i, num: h.num }; g.add(tk); this.tokens.push(tk); }
      g.userData.hex = i; this.world.add(g); this.hexGroups[i] = g;
    });
    // harbours
    state.ports.forEach((p, idx) => {
      const e = EDGES[p.edge]; const hc = hexCenter(HEX_COORDS[e.hexes[0]]);
      const out = v3(e.x - hc.x, 0, e.z - hc.z).normalize();
      const color = p.type === 'any' ? 0xf0e8d2 : { wood: 0x3b7a3a, brick: 0xb4492d, sheep: 0xf4f1ea, wheat: 0xd9a421, ore: 0x6a7482 }[p.type];
      const tang = Math.atan2(out.x, out.z) - Math.PI / 2; const g = M.makeHarbour(T.portTexture(p.type), color, Math.atan2(-out.z, out.x) + Math.PI / 2);
      const D = v3(e.x, 0, e.z).addScaledVector(out, 1.02);
      g.position.set(D.x, 0.06, D.z);
      this.world.add(g);
      // piers from both vertices
      const wood = new THREE.MeshStandardMaterial({ color: 0x8f6238, roughness: 0.8 }); const postMat = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 0.85 }); const ropeMat = new THREE.MeshStandardMaterial({ color: 0xc9b58a, roughness: 0.95 });
      [e.a, e.b].forEach((vi) => {
        const V = VERTS[vi]; const dx = D.x - V.x, dz = D.z - V.z; const len = Math.hypot(dx, dz) - 0.3;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(len, 0.03, 0.07), wood); pier.castShadow = pier.receiveShadow = true;
        pier.position.set(V.x + (dx / Math.hypot(dx, dz)) * (len / 2), TILE_H * 0.55, V.z + (dz / Math.hypot(dx, dz)) * (len / 2)); pier.rotation.y = -Math.atan2(dz, dx);
        this.world.add(pier);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.046, 0.2, 10), postMat); post.position.set(V.x, TILE_H + 0.03, V.z); post.castShadow = true; this.world.add(post);
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.009, 6, 14), ropeMat); band.rotation.x = Math.PI / 2; band.position.set(V.x, TILE_H + 0.09, V.z); this.world.add(band);
      });
    });
    // robber
    this.robberMesh = M.makeRobber(); this.world.add(this.robberMesh); this.placeRobber(state.robber, false);
    this.buildProps(state);
    this.syncPieces(state, false);
  }

  // ------------------------------------------------------------ table props: the bank, the deck, the award cards
  buildProps(state) {
    const stripe = (() => { const cv = document.createElement('canvas'); cv.width = 8; cv.height = 32; const c = cv.getContext('2d'); c.fillStyle = '#f1e8d2'; c.fillRect(0, 0, 8, 32); c.fillStyle = 'rgba(70,50,25,.85)'; c.fillRect(0, 27, 8, 5); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; return t; })();
    const mkPile = (faceTex, x, z, rot) => {
      const side = stripe.clone(); side.needsUpdate = true;
      const sm = new THREE.MeshStandardMaterial({ map: side, roughness: 0.7 });
      const top = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.5 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1, 0.88), [sm, sm, top, sm, sm, sm]);
      m.castShadow = m.receiveShadow = true; m.position.set(x, 0, z); m.rotation.y = rot; this.world.add(m); return { m, side, shown: 0 };
    };
    this.props = { piles: {}, awards: {} };
    RES.forEach((r, i) => { this.props.piles[r] = mkPile(this.pileFace(r), -7.5, -1.3 + i * 1.12, (Math.random() - 0.5) * 0.12); });
    const dv = document.createElement('canvas'); dv.width = 160; dv.height = 224; const dc = dv.getContext('2d');
    dc.fillStyle = '#f7efdb'; dc.beginPath(); dc.roundRect(4, 4, 152, 216, 18); dc.fill(); const g = dc.createLinearGradient(0, 0, 160, 224); g.addColorStop(0, '#5a418a'); g.addColorStop(1, '#241640');
    dc.fillStyle = g; dc.beginPath(); dc.roundRect(14, 14, 132, 196, 12); dc.fill(); dc.fillStyle = '#f2c86a'; dc.font = '96px serif'; dc.textAlign = 'center'; dc.textBaseline = 'middle'; dc.fillText('✦', 80, 112);
    const dt = new THREE.CanvasTexture(dv); dt.colorSpace = THREE.SRGBColorSpace;
    this.props.deck = mkPile(dt, -7.5, 4.6, 0.06);
    // award cards
    const award = (title, sub, x, z) => {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 360; const c = cv.getContext('2d');
      c.fillStyle = '#f3e7c8'; c.beginPath(); c.roundRect(4, 4, 248, 352, 22); c.fill(); c.strokeStyle = 'rgba(90,60,20,.6)'; c.lineWidth = 6; c.beginPath(); c.roundRect(18, 18, 220, 324, 14); c.stroke();
      c.fillStyle = '#3a2410'; c.textAlign = 'center'; c.font = '700 34px Georgia,serif'; c.fillText(title[0], 128, 120); c.fillText(title[1], 128, 162);
      c.font = 'italic 24px Georgia,serif'; c.fillText(sub, 128, 240); c.font = '700 56px Georgia,serif'; c.fillText('2 VP', 128, 308);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x555555, transparent: true, opacity: 0.0, depthWrite: false }));
      const card = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.025, 0.98), [0, 1, 2, 3, 4, 5].map((i) => (i === 2 ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }) : new THREE.MeshStandardMaterial({ color: 0xe8dcc0 }))));
      card.castShadow = card.receiveShadow = true; const grp = new THREE.Group(); grp.position.set(x, 0.02, z); glow.position.y = 0.004; grp.add(glow, card); card.position.y = 0.0125;
      grp.rotation.y = (Math.random() - 0.5) * 0.15; this.world.add(grp); return { grp, card, glow, owner: null };
    };
    this.props.awards.longest = award(['Longest', 'Road'], 'five roads or more', 7.6, -4.6);
    this.props.awards.army = award(['Largest', 'Army'], 'three knights or more', 7.6, -3.1);
    this.updateProps(state, false);
  }

  pileFace(res) {
    const cv = document.createElement('canvas'); cv.width = 160; cv.height = 224; const c = cv.getContext('2d');
    const bg = { wood: '#3b7a3a', brick: '#b4492d', sheep: '#8cc657', wheat: '#e0b23a', ore: '#7d8696' }[res];
    c.fillStyle = '#f7efdb'; c.beginPath(); c.roundRect(4, 4, 152, 216, 18); c.fill(); c.fillStyle = bg; c.beginPath(); c.roundRect(14, 14, 132, 196, 12); c.fill();
    const g = c.createRadialGradient(80, 100, 6, 80, 112, 70); g.addColorStop(0, '#fffaf0'); g.addColorStop(1, '#eadfc4'); c.fillStyle = g; c.beginPath(); c.arc(80, 112, 58, 0, 7); c.fill();
    c.save(); c.translate(80 - 64, 112 - 64); c.scale(0.5, 0.5); T.ICON[res](c, 256); c.restore();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }

  updateProps(state, animate = true) {
    if (!this.props) return;
    const setPile = (pile, count, max) => {
      const target = Math.max(0.0001, count) * 0.0145;
      if (!animate) { pile.shown = target; pile.m.scale.y = target; pile.m.position.y = target / 2; pile.side.repeat.set(1, Math.max(1, count)); pile.m.visible = count > 0; return; }
      const from = pile.shown; pile.shown = target; pile.m.visible = true;
      this.anim(500, (t) => { const h = from + (target - from) * ease.out(t); pile.m.scale.y = Math.max(h, 0.0001); pile.m.position.y = Math.max(h, 0.0001) / 2; pile.side.repeat.set(1, Math.max(1, Math.round(h / 0.0145))); if (t >= 1 && count <= 0) pile.m.visible = false; });
    };
    RES.forEach((r) => setPile(this.props.piles[r], state.bank[r], 19));
    setPile(this.props.deck, state.deck.length, 25);
    [['longest', state.longest.p], ['army', state.army.p]].forEach(([k, owner]) => {
      const a = this.props.awards[k]; if (a.owner === owner) return; a.owner = owner;
      const col = owner == null ? 0x555555 : state.players[owner].color; a.glow.material.color.setHex(col);
      const to = owner == null ? 0 : 0.85; const from = a.glow.material.opacity;
      if (!animate) { a.glow.material.opacity = to; return; }
      this.anim(1100, (t) => { const k2 = Math.sin(t * Math.PI); a.card.position.y = 0.0125 + k2 * 0.9; a.card.rotation.y = ease.inOut(t) * Math.PI * 2; a.glow.material.opacity = from + (to - from) * ease.out(t); });
    });
  }

  hexPos(i) { const c = hexCenter(HEX_COORDS[i]); return v3(c.x, TILE_H, c.z); }

  placeRobber(hex, animate = true) {
    const p = this.hexPos(hex); p.x -= 0.24; p.z += 0.16;
    const r = this.robberMesh;
    if (!animate) { r.position.copy(p); return Promise.resolve(); }
    const from = r.position.clone();
    return this.anim(900, (t) => {
      r.position.lerpVectors(from, p, ease.inOut(t)); r.position.y = TILE_H + Math.sin(t * Math.PI) * 1.4;
      r.scale.set(1, 1, 1);
    }).then(() => this.anim(320, (t) => { const k = 1 - Math.sin(t * Math.PI) * 0.12; r.scale.set(1 + (1 - k) * 0.6, k, 1 + (1 - k) * 0.6); r.position.y = TILE_H; }));
  }

  // ------------------------------------------------------------ pieces
  syncPieces(state, animate = true) {
    this.state = state; this.updateProps(state, animate);
    const want = new Set();
    for (const id in state.roads) {
      const key = `e${id}`; want.add(key);
      if (!this.pieces.has(key)) this.addRoad(+id, state.players[state.roads[id]].color, animate);
    }
    for (const id in state.build) {
      const b = state.build[id]; const key = `v${id}`; want.add(key);
      const have = this.pieces.get(key);
      if (have && have.t === b.t) continue;
      if (have) this.removePiece(key);
      this.addBuilding(+id, b.t, state.players[b.p].color, animate, !!have);
    }
    [...this.pieces.keys()].forEach((k) => { if (!want.has(k)) this.removePiece(k); });
  }

  removePiece(key) { const p = this.pieces.get(key); if (!p) return; this.world.remove(p.obj); (p.extra || []).forEach((x) => this.world.remove(x)); this.pieces.delete(key); }

  contact(x, z, w, d, rot = 0, o = 0.5) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.tex.shadow, transparent: true, opacity: o, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.position.set(x, TILE_H + 0.004, z); m.rotation.y = rot; m.renderOrder = 1; this.world.add(m); return m;
  }

  dropIn(obj, animate, y0 = 1.6, done) {
    const base = obj.position.y;
    if (!animate) return;
    obj.position.y = base + y0; obj.scale.setScalar(0.85);
    this.anim(650, (t) => { obj.position.y = base + y0 * (1 - ease.bounce(t)); obj.scale.setScalar(0.85 + 0.15 * ease.out(Math.min(1, t * 2))); }).then(() => { obj.position.y = base; obj.scale.setScalar(1); this.puff(obj.position); done?.(); });
  }

  addRoad(id, color, animate) {
    const e = EDGES[id]; const obj = M.makeRoad(color, 0.6);
    obj.position.set(e.x, TILE_H, e.z); obj.rotation.y = -e.ang;
    this.world.add(obj); this.pieces.set(`e${id}`, { obj, t: 'r', extra: [this.contact(e.x, e.z, 0.95, 0.5, -e.ang, 0.55)] }); this.dropIn(obj, animate, 1.2);
  }

  addBuilding(id, t, color, animate, upgrade) {
    const v = VERTS[id]; const obj = t === 'c' ? M.makeCity(color) : M.makeSettlement(color);
    obj.position.set(v.x, TILE_H, v.z);
    // face the nearest land centre so houses line up naturally
    const ang = v.hexes.length ? Math.atan2(-(hexCenter(HEX_COORDS[v.hexes[0]]).z - v.z), hexCenter(HEX_COORDS[v.hexes[0]]).x - v.x) : 0;
    obj.rotation.y = Math.round(ang / (Math.PI / 3)) * (Math.PI / 3) + (hash(id) - 0.5) * 0.1;
    this.world.add(obj); this.pieces.set(`v${id}`, { obj, t, extra: [this.contact(v.x, v.z, t === 'c' ? 1.25 : 0.95, t === 'c' ? 0.85 : 0.7, obj.rotation.y, 0.6)] });
    this.dropIn(obj, animate, upgrade ? 1.0 : 1.5);
  }

  // ------------------------------------------------------------ targets (what you can click)
  clearTargets() {
    if (this.targets) {
      this.targets.group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        [].concat(o.material || []).forEach((m) => { if (!(m.userData && m.userData.keep)) m.dispose(); });
      });
      this.scene.remove(this.targets.group);
    }
    this.targets = null; this.hover = null; this.el.style.cursor = '';
  }

  // spec: {kind:'vertex'|'edge'|'hex', ids:[], color, ghost:'s'|'c'|'r'|'robber'}
  setTargets(spec, onPick) {
    this.clearTargets();
    const group = new THREE.Group(); const items = [];
    const col = new THREE.Color(spec.color ?? 0xffe9a8);
    const addMat = (o = 0.85) => new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
    const G = {
      ring: new THREE.RingGeometry(0.13, 0.2, 36).rotateX(-Math.PI / 2), under: new THREE.RingGeometry(0.2, 0.245, 36).rotateX(-Math.PI / 2), vhit: new THREE.SphereGeometry(0.3, 10, 8),
      bar: new THREE.PlaneGeometry(0.64, 0.19).rotateX(-Math.PI / 2), ehit: new THREE.BoxGeometry(0.66, 0.25, 0.3),
      hex: new THREE.ShapeGeometry(M.hexShape(0.93)).rotateX(Math.PI / 2), hhit: new THREE.CylinderGeometry(0.8, 0.8, 0.5, 6).rotateY(Math.PI / 6),
      line: new THREE.BufferGeometry().setFromPoints(M.hexShape(0.93).getPoints().map((q) => v3(q.x, 0, q.y))),
    };
    const invisible = new THREE.MeshBasicMaterial({ visible: false }); const shade = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false });
    spec.ids.forEach((id) => {
      let mark, hit, pos, rot = 0;
      if (spec.kind === 'vertex') {
        const v = VERTS[id]; pos = v3(v.x, TILE_H + 0.02, v.z);
        mark = new THREE.Mesh(G.ring, addMat());
        const under = new THREE.Mesh(G.under, shade); under.position.y = -0.002; mark.add(under);
        hit = new THREE.Mesh(G.vhit, invisible);
      } else if (spec.kind === 'edge') {
        const e = EDGES[id]; pos = v3(e.x, TILE_H + 0.02, e.z); rot = -e.ang;
        mark = new THREE.Mesh(G.bar, addMat(0.7));
        hit = new THREE.Mesh(G.ehit, invisible);
      } else {
        const p = this.hexPos(id); pos = v3(p.x, TILE_H + 0.03, p.z);
        mark = new THREE.Mesh(G.hex, addMat(0.0));
        const ring = new THREE.LineLoop(G.line, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.9 }));
        mark.add(ring); mark.userData.ring = ring;
        hit = new THREE.Mesh(G.hhit, invisible);
      }
      const holder = new THREE.Group(); holder.position.copy(pos); holder.rotation.y = rot; holder.add(mark); hit.userData.id = id; holder.add(hit);
      group.add(holder); items.push({ id, holder, mark, hit, phase: Math.random() * 6 });
    });
    let ghost = null;
    if (spec.ghost) {
      ghost = spec.ghost === 's' ? M.makeSettlement(spec.color) : spec.ghost === 'c' ? M.makeCity(spec.color) : spec.ghost === 'r' ? M.makeRoad(spec.color, 0.6) : M.makeRobber();
      ghost.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.userData = {}; o.material.transparent = true; o.material.opacity = 0.62; o.material.depthWrite = false; o.castShadow = false; } });
      ghost.visible = false; group.add(ghost);
    }
    this.scene.add(group);
    this.targets = { spec, group, items, ghost, onPick };
  }

  bindInput() {
    const el = this.renderer.domElement; let down = null;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    el.addEventListener('pointerup', (e) => {
      if (!down || !this.targets) { down = null; return; }
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); const dt = performance.now() - down.t; down = null;
      if (moved > 7 || dt > 600) return;
      const hit = this.pick(e);
      // touch has no hover: the first tap previews the piece, a second tap on the same spot places it
      if (e.pointerType === 'touch' && (!hit || this.hover !== hit.id)) { this.setHover(hit ? hit.id : null); return; }
      if (hit) this.targets.onPick(hit.id);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.targets || e.pointerType === 'touch' || e.buttons) { if (this.hover) this.setHover(null); return; }
      const hit = this.pick(e); this.setHover(hit ? hit.id : null);
    });
    el.addEventListener('pointerleave', () => this.setHover(null));
  }

  pick(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const hits = this.raycaster.intersectObjects(this.targets.items.map((i) => i.hit), false);
    return hits.length ? hits[0].object.userData : null;
  }

  setHover(id) {
    const tg = this.targets; if (!tg || this.hover === id) return;
    this.hover = id; this.el.style.cursor = id != null ? 'pointer' : '';
    if (!tg.ghost) return;
    if (id == null) { tg.ghost.visible = false; return; }
    const it = tg.items.find((i) => i.id === id); tg.ghost.visible = true;
    tg.ghost.position.copy(it.holder.position); tg.ghost.position.y = TILE_H; tg.ghost.rotation.y = it.holder.rotation.y;
    if (tg.spec.kind === 'hex') { tg.ghost.position.x -= 0.24; tg.ghost.position.z += 0.16; }
    if (tg.spec.ghost === 's' || tg.spec.ghost === 'c') { const v = VERTS[id]; const c0 = hexCenter(HEX_COORDS[v.hexes[0]]); tg.ghost.rotation.y = Math.round(Math.atan2(-(c0.z - v.z), c0.x - v.x) / (Math.PI / 3)) * (Math.PI / 3); }
  }

  // ------------------------------------------------------------ animation utils
  anim(ms, fn) {
    if (window.__fast) ms = 8; else if (window.__slowmo) ms *= window.__slowmo;
    return new Promise((res) => { this.tweens.push({ t0: performance.now(), ms, fn, res }); });
  }
  wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

  puff(p) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.16, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }));
    m.position.set(p.x, TILE_H + 0.015, p.z); this.fx.add(m);
    this.anim(500, (t) => { m.scale.setScalar(1 + t * 3); m.material.opacity = 0.5 * (1 - t); }).then(() => this.fx.remove(m));
  }

  // ------------------------------------------------------------ dice
  async rollDice(a, b) {
    if (!this.dice) { this.dice = [M.makeDie(), M.makeDie()]; this.dice.forEach((d) => this.scene.add(d)); }
    const d = this.dice;
    // land near the lower right of the view, in front of the board
    const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(0.56, -0.62), this.camera);
    const hit = v3(); rc.ray.intersectPlane(new THREE.Plane(v3(0, 1, 0), 0), hit);
    const land = hit.length() > 11 ? hit.setLength(11) : hit;
    const out = [a, b].map((val, i) => {
      const n = M.DICE_NORMALS[M.DICE_FACES.indexOf(val)];
      const q1 = new THREE.Quaternion().setFromUnitVectors(n, v3(0, 1, 0));
      const q2 = new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), Math.random() * 6.28);
      return { end: land.clone().add(v3((i ? 0.55 : -0.55) + (Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.7)), q: q2.multiply(q1) };
    });
    const start = v3(land.x + 4.5, 0, land.z + 2.5);
    d.forEach((die, i) => {
      die.visible = true; die.userData.axis = v3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(); die.userData.q0 = new THREE.Quaternion().random();
      die.userData.from = start.clone().add(v3(0, 0, i * 0.5));
    });
    const dur = 1500;
    await this.anim(dur, (t) => {
      d.forEach((die, i) => {
        const o = out[i]; const k = ease.out(t);
        die.position.lerpVectors(die.userData.from, o.end, k);
        const bounce = Math.abs(Math.sin(t * Math.PI * 3.2)) * (1 - t) ** 1.6 * 1.5 + 0.21;
        die.position.y = Math.max(0.21, bounce + (t < 0.12 ? (1 - t / 0.12) * 1.2 : 0));
        const spin = die.userData.q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(die.userData.axis, (1 - t) ** 1.4 * 16));
        die.quaternion.slerpQuaternions(spin, o.q, ease.inOut(Math.min(1, Math.max(0, (t - 0.5) / 0.5))));
      });
    });
    d.forEach((die, i) => { die.position.y = 0.21; die.quaternion.copy(out[i].q); });
  }
  hideDice() { if (this.dice) this.dice.forEach((d) => { d.visible = false; }); }

  // ------------------------------------------------------------ effects
  pulseNumber(num) {
    this.tokens.filter((t) => t.userData.num === num).forEach((tk) => {
      const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xffe08a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      g.scale.setScalar(1.6); g.position.set(0, 0.25, 0); tk.add(g);
      this.anim(1600, (t) => { const k = Math.sin(t * Math.PI); tk.position.y = TILE_H + k * 0.22; tk.rotation.y = t * Math.PI * 2; g.material.opacity = k * 0.9; }).then(() => { tk.position.y = TILE_H; tk.rotation.y = 0; tk.remove(g); });
    });
  }

  resourceCard(res, n) {
    const cv = document.createElement('canvas'); cv.width = 160; cv.height = 224; const c = cv.getContext('2d');
    const bg = { wood: '#3b7a3a', brick: '#b4492d', sheep: '#8cc657', wheat: '#e0b23a', ore: '#7d8696' }[res];
    const rr = (x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
    rr(4, 4, 152, 216, 18); c.fillStyle = '#f7efdb'; c.fill(); rr(14, 14, 132, 196, 12); c.fillStyle = bg; c.fill();
    c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 3; c.stroke();
    c.save(); c.translate(12, 16); c.scale(0.5, 0.5); T.ICON[res](c, 256); c.restore();
    c.fillStyle = '#fff'; c.font = '700 54px Georgia,serif'; c.textAlign = 'center'; c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 6;
    if (n > 1) { c.strokeText(`×${n}`, 80, 190); c.fillText(`×${n}`, 80, 190); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  popResources(items) {
    items.forEach((it, i) => {
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.resourceCard(it.res, it.n), transparent: true, depthTest: false, opacity: 0 }));
      spr.renderOrder = 20; spr.scale.set(0.5, 0.7, 1); spr.position.set(it.x, TILE_H + 0.4, it.z); this.fx.add(spr);
      setTimeout(() => this.anim(1500, (t) => {
        spr.position.y = TILE_H + 0.4 + ease.out(t) * 1.5; spr.material.opacity = t < 0.15 ? t / 0.15 : t > 0.75 ? (1 - t) / 0.25 : 1;
        const sc = 0.5 * (0.6 + 0.4 * ease.back(Math.min(1, t * 3))); spr.scale.set(sc, sc * 1.4, 1);
      }).then(() => { this.fx.remove(spr); spr.material.map.dispose(); spr.material.dispose(); }), i * 110);
    });
  }

  // ------------------------------------------------------------ camera
  flyTo(pos, target, ms = 1200) {
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    return this.anim(ms, (t) => { const k = ease.inOut(t); this.camera.position.lerpVectors(p0, pos, k); this.controls.target.lerpVectors(t0, target, k); });
  }
  homeView() { const asp = this.camera.aspect; const d = asp < 1 ? 21 : 17.2; return { pos: v3(0, d * 0.78, d * 0.66), target: v3(0, 0, 0) }; }
  goHome(ms = 1200) { const h = this.homeView(); return this.flyTo(h.pos, h.target, ms); }
  orbit(on) { this.controls.autoRotate = on; this.controls.autoRotateSpeed = 0.55; }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';
    this.camera.aspect = w / h; this.camera.fov = w / h < 0.8 ? 46 : 36;
    // lift the board a little so the hand and action dock sit below it
    this.camera.setViewOffset(w, h, 0, h * (w / h < 0.8 ? 0.09 : 0.04), w, h);
    this.camera.updateProjectionMatrix();
    if (!this._homed) { const hv = this.homeView(); this.camera.position.copy(hv.pos); this._homed = true; }
    this.camera.updateProjectionMatrix();
  }

  frame() {
    const now = performance.now(); const time = now / 1000;
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i]; const t = Math.min(1, (now - tw.t0) / tw.ms); tw.fn(t);
      if (t >= 1) { this.tweens.splice(i, 1); tw.res(); }
    }
    if (this.targets) {
      this.targets.items.forEach((it) => {
        const hov = this.hover === it.id; const k = 1 + Math.sin(time * 3 + it.phase) * 0.12 + (hov ? 0.3 : 0);
        if (this.targets.spec.kind === 'vertex') { it.mark.scale.setScalar(k); it.mark.material.opacity = hov ? 1 : 0.65 + Math.sin(time * 3 + it.phase) * 0.2; }
        else if (this.targets.spec.kind === 'edge') { it.mark.scale.set(1, 1, hov ? 1.6 : 1 + Math.sin(time * 3 + it.phase) * 0.15); it.mark.material.opacity = hov ? 1 : 0.55 + Math.sin(time * 3 + it.phase) * 0.2; }
        else { it.mark.material.opacity = hov ? 0.4 : 0.1 + Math.sin(time * 3) * 0.05; it.mark.userData.ring.material.opacity = hov ? 1 : 0.55 + Math.sin(time * 3) * 0.2; }
      });
    }
    if (this.dust) {
      const { n, pos, seed } = this.dust;
      for (let i = 0; i < n; i++) {
        pos[i * 3] += Math.sin(time * 0.25 + seed[i * 4]) * 0.0022; pos[i * 3 + 1] += 0.0018 + Math.sin(time * 0.4 + seed[i * 4 + 1]) * 0.0012; pos[i * 3 + 2] += Math.cos(time * 0.22 + seed[i * 4 + 2]) * 0.0022;
        if (pos[i * 3 + 1] > 8.6) pos[i * 3 + 1] = 0.3;
      }
      this.dustPts.geometry.attributes.position.needsUpdate = true;
    }
    if (window.__lite && ((this._n = (this._n || 0) + 1) % 40)) return; // tests: render rarely, logic stays live
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
