// Game flow + interface. Hot-seat: one device, a curtain between players hides each hand.
import * as R from './rules.js';
import { Board3D } from './scene.js';
import { ICON } from './textures.js';
import { sfx } from './sfx.js';

const $ = (q) => document.querySelector(q);
const SAVE = 'catan-save-v1';
const PALETTE = [0xc92f27, 0x2a66cf, 0xe4dfd0, 0xea7d14, 0x2a9150, 0x7d45c4];
const css = (c) => `#${c.toString(16).padStart(6, '0')}`;
const NAMES = { wood: 'Lumber', brick: 'Brick', sheep: 'Wool', wheat: 'Grain', ore: 'Ore' };
const BG = { wood: '#3b7a3a', brick: '#b4492d', sheep: '#79b04a', wheat: '#d9a42a', ore: '#6f7887' };
const DEV = { knight: 'Knight', road: 'Road Building', yop: 'Year of Plenty', mono: 'Monopoly', vp: 'Victory Point' };

// ---------------------------------------------------------------- tiny helpers
const icons = {};
function icon(res) {
  if (icons[res]) return icons[res];
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 58, 8, 64, 64, 64); g.addColorStop(0, '#fffaf0'); g.addColorStop(1, '#eadfc4');
  c.fillStyle = g; c.beginPath(); c.arc(64, 64, 60, 0, 7); c.fill();
  c.save(); c.scale(0.5, 0.5); ICON[res](c, 256); c.restore();
  return (icons[res] = cv.toDataURL());
}
const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; };
const sleep = (ms) => new Promise((r) => setTimeout(r, window.__fast ? 4 : ms));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

let hinted = false, s = null, board = null, mode = null, busy = false, lastViewer = null, stepId = 0, prevHand = null, started = false;
const pc = (p) => css(s.players[p].color);

// ---------------------------------------------------------------- persistence
function save() { try { localStorage.setItem(SAVE, JSON.stringify(s)); } catch { /* ignore */ } }
function loadSaved() { try { const j = JSON.parse(localStorage.getItem(SAVE)); return j && j.v === 1 && j.phase !== 'over' ? j : null; } catch { return null; } }

// ---------------------------------------------------------------- feedback
let toastTimer = 0;
function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('bad', bad); t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), bad ? 2600 : 2100);
  if (bad) sfx.bad();
}
function commit(res) { if (!res.ok) { toast(res.err, true); return false; } save(); return true; }

// ---------------------------------------------------------------- overlays
function overlay(node, cls = '') {
  const wrap = el(`<div class="scrim ${cls}"></div>`); wrap.appendChild(node); $('#overlay').appendChild(wrap); return wrap;
}
const closeOverlays = () => { $('#overlay').innerHTML = ''; };
function ask(build, cls = '') { // build(done) -> panel node; resolves with done(value)
  return new Promise((resolve) => {
    let wrap;
    const done = (v) => { wrap.remove(); resolve(v); };
    wrap = overlay(build(done), cls);
  });
}

function curtain(p, title, sub, btn = 'Ready') {
  return ask((done) => {
    const n = el(`<div class="panel" style="--c:${pc(p)}"><div class="swatch"></div><h1>${title}</h1><p>${sub}</p><div class="row"><button class="btn gold">${btn}</button></div></div>`);
    n.querySelector('button').onclick = () => { sfx.unlock(); sfx.turn(); done(); };
    return n;
  }, 'curtain');
}

// ---------------------------------------------------------------- setup screen
async function showSetup() {
  closeOverlays(); $('#hud').classList.add('hidden'); board.clearTargets(); board.hideDice();
  const demo = R.createGame(['a', 'b', 'c', 'd'], PALETTE); board.setGame(demo); board.orbit(true);
  board.flyTo(board.homeView().pos.clone().multiplyScalar(0.92).setY(8.5), board.homeView().target, 2000);
  const saved = loadSaved();
  let n = 4; const names = ['Player 1', 'Player 2', 'Player 3', 'Player 4']; const cols = [0, 1, 2, 3];
  const node = el(`<div class="panel glass"><h1>Catan</h1><p>Settle the island on a real board, hot-seat, one device.</p>
    <div class="sub">Players</div><div class="count"></div><div class="seats"></div>
    <div class="row"><button class="btn gold" id="go">Begin</button>${saved ? '<button class="btn" id="resume">Resume saved game</button>' : ''}</div></div>`);
  const count = node.querySelector('.count'), seats = node.querySelector('.seats');
  const draw = () => {
    count.innerHTML = [2, 3, 4].map((k) => `<button class="${k === n ? 'sel' : ''}" data-n="${k}">${k}</button>`).join('');
    seats.innerHTML = Array.from({ length: n }, (_, i) => `<div class="seat"><span class="dot" data-i="${i}" style="--c:${css(PALETTE[cols[i]])}"></span><input data-i="${i}" maxlength="14" value="${names[i].replace(/"/g, '&quot;')}" aria-label="Player ${i + 1} name"></div>`).join('');
    count.querySelectorAll('button').forEach((b) => { b.onclick = () => { n = +b.dataset.n; sfx.click(); draw(); }; });
    seats.querySelectorAll('input').forEach((inp) => { inp.oninput = () => { names[+inp.dataset.i] = inp.value; }; });
    seats.querySelectorAll('.dot').forEach((d) => { d.onclick = () => { const i = +d.dataset.i; let k = cols[i]; do { k = (k + 1) % PALETTE.length; } while (cols.slice(0, n).includes(k)); cols[i] = k; sfx.click(); draw(); }; });
  };
  draw();
  const wrap = overlay(node);
  node.querySelector('#go').onclick = () => {
    sfx.unlock(); sfx.click();
    const nm = names.slice(0, n).map((x, i) => x.trim() || `Player ${i + 1}`);
    wrap.remove(); newGame(nm, cols.slice(0, n).map((i) => PALETTE[i]));
  };
  const rb = node.querySelector('#resume');
  if (rb) rb.onclick = () => { sfx.unlock(); wrap.remove(); s = saved; beginPlaying(true); };
}

function newGame(names, colors) { s = R.createGame(names, colors); save(); beginPlaying(false); }

async function beginPlaying(resumed) {
  board.orbit(false); board.setGame(s); board.goHome(1600); $('#hud').classList.remove('hidden');
  lastViewer = resumed ? null : s.cur; prevHand = null; mode = null; busy = false; started = true;
  step();
}

// ---------------------------------------------------------------- HUD rendering
const viewerOf = () => (s.phase === 'discard' ? s.pending.discard[0].p : s.cur);

function render() {
  if (!s) return;
  renderPlayers(); renderBanner(); renderActions(); renderHand(); renderLog();
}

function renderPlayers() {
  if (!s.lens) s.lens = s.players.map((_, i) => R.roadLength(s, i));
  $('#players').innerHTML = s.players.map((pl, i) => {
    const vpv = R.vp(s, i, false);
    const chips = [s.longest.p === i ? `<span class="chip">Longest road ${s.longest.len}</span>` : '', s.army.p === i ? `<span class="chip">Largest army ${s.army.n}</span>` : ''].join('');
    return `<div class="pl glass ${i === s.cur && s.phase !== 'over' ? 'on' : ''} ${s.winner === i ? 'win' : ''}" style="--c:${css(pl.color)}">
      <div class="nm">${esc(pl.name)}</div><div class="vp">${vpv}<small>POINTS</small></div>
      <div class="st"><span>${R.total(pl)} cards</span><span>${pl.knights} knights</span><span>road ${s.lens[i] || 0}</span>${chips}</div></div>`;
  }).join('');
}
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function bannerText() {
  const nm = `<b>${esc(s.players[s.cur].name)}</b>`;
  switch (s.phase) {
    case 'setup-settlement': return `${nm} · place a settlement${s.step >= s.n ? ' (it yields its neighbouring resources)' : ''}`;
    case 'setup-road': return `${nm} · now a road beside it`;
    case 'roll': return `${nm} · roll the dice`;
    case 'discard': return `<b>${esc(s.players[s.pending.discard[0].p].name)}</b> · discard ${s.pending.discard[0].n} cards`;
    case 'robber': return `${nm} · move the robber`;
    case 'steal': return `${nm} · choose who to rob`;
    case 'roadbuilding': return `${nm} · Road Building · ${plural(s.pending.roads, 'road')} left`;
    case 'over': return `<b>${esc(s.players[s.winner].name)}</b> wins the island`;
    default:
      if (mode === 'road') return `${nm} · pick where the road goes`;
      if (mode === 'settlement') return `${nm} · pick a settlement spot`;
      if (mode === 'city') return `${nm} · pick a settlement to upgrade`;
      return `${nm} · build, trade, or end your turn`;
  }
}
function renderBanner() { $('#banner').innerHTML = bannerText(); }

const COSTDOT = { wood: '#3b7a3a', brick: '#b4492d', sheep: '#8cc657', wheat: '#e0b23a', ore: '#7d8696' };
const costDots = (c) => `<span class="cost">${R.RES.flatMap((r) => Array(c[r] || 0).fill(`<i style="background:${COSTDOT[r]}"></i>`)).join('')}</span>`;
const SVG = {
  road: '<svg viewBox="0 0 24 24"><path d="M4 18L20 6"/><path d="M4 13L15 5M9 19L20 11" opacity=".5"/></svg>',
  settlement: '<svg viewBox="0 0 24 24"><path d="M5 19V11l7-5 7 5v8z"/><path d="M10 19v-4h4v4"/></svg>',
  city: '<svg viewBox="0 0 24 24"><path d="M3 20V12l5-4 5 4v8z"/><path d="M13 20V6l4-3 4 3v14z"/><path d="M6 20v-4h4v4"/></svg>',
  dev: '<svg viewBox="0 0 24 24"><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M12 8l1.6 3.2 3.4.5-2.5 2.4.6 3.4-3.1-1.6-3.1 1.6.6-3.4L7 11.7l3.4-.5z"/></svg>',
  trade: '<svg viewBox="0 0 24 24"><path d="M4 9h14l-3-3M20 15H6l3 3"/></svg>',
  end: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>',
  roll: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1"/><circle cx="15" cy="15" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/></svg>',
};

function renderActions() {
  const box = $('#actions'); const p = s.players[s.cur]; const ph = s.phase;
  if (ph !== 'roll' && ph !== 'main') { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const can = (c) => R.canAfford(p, c) ? '' : 'off';
  const btn = (id, label, ic, cost, extra = '') => `<button class="act ${extra}" data-a="${id}" title="${cost ? costText(cost) : ''}">${SVG[ic]}<span>${label}</span>${cost ? costDots(cost) : '<span class="cost"></span>'}</button>`;
  const devOk = p.dev.some((d) => !d.played && d.t !== 'vp') || (R.canAfford(p, R.COST.dev) && s.deck.length);
  if (ph === 'roll') {
    box.innerHTML = btn('dev', 'Dev card', 'dev', null, devOk ? '' : 'off') + btn('roll', 'Roll dice', 'roll', null, 'primary');
  } else {
    box.innerHTML = btn('road', 'Road', 'road', R.COST.road, `${can(R.COST.road)} ${mode === 'road' ? 'on' : ''}`) +
      btn('settlement', 'Settlement', 'settlement', R.COST.settlement, `${can(R.COST.settlement)} ${mode === 'settlement' ? 'on' : ''}`) +
      btn('city', 'City', 'city', R.COST.city, `${can(R.COST.city)} ${mode === 'city' ? 'on' : ''}`) +
      btn('dev', 'Dev card', 'dev', R.COST.dev, devOk ? '' : 'off') +
      btn('trade', 'Trade', 'trade', null) + btn('end', 'End turn', 'end', null);
  }
  box.querySelectorAll('.act').forEach((b) => { b.onclick = () => { sfx.unlock(); onAction(b.dataset.a); }; });
}

function renderHand() {
  const v = viewerOf(); const pl = s.players[v]; const hide = $('#overlay').querySelector('.curtain');
  const prev = prevHand && prevHand.v === v ? prevHand.res : null;
  $('#hand').innerHTML = R.RES.map((r) => {
    const n = pl.res[r]; const gain = prev && n > prev[r];
    return `<div class="card ${n ? '' : 'zero'} ${gain ? 'gain' : ''}" style="--bg:${BG[r]}" title="${NAMES[r]}"><div class="in"><img src="${icon(r)}" alt="${NAMES[r]}"><div class="n">${n}</div></div></div>`;
  }).join('') + devHandHTML(pl);
  prevHand = { v, res: { ...pl.res } };
  $('#hand').style.visibility = hide ? 'hidden' : '';
}
function devHandHTML(pl) {
  const by = {};
  pl.dev.filter((d) => !d.played).forEach((d) => { (by[d.t] ||= { n: 0, fresh: 0 }); by[d.t].n++; if (d.turn >= s.turnNo) by[d.t].fresh++; });
  const parts = Object.keys(by).map((t) => `<div class="card dev ${by[t].fresh === by[t].n && t !== 'vp' ? 'zero' : ''}" title="${DEV[t]}"><div class="in"><div class="t">${DEV[t].split(' ')[0]}</div><div class="big">${{ knight: '⚔', road: '≈', yop: '✦', mono: '♛', vp: '★' }[t]}</div><div class="n">${by[t].n}</div></div></div>`);
  return parts.length ? `<div id="devhand">${parts.join('')}</div>` : '';
}

function renderLog() { $('#log').innerHTML = s.log.slice(-5).map((l) => `<div>${esc(l)}</div>`).join(''); }

// ---------------------------------------------------------------- the phase controller
async function step() {
  const id = ++stepId;
  board.clearTargets();
  if (!s) return;
  if (s.phase === 'over') { render(); return win(); }
  const v = viewerOf();
  if (v !== lastViewer) {
    lastViewer = v; render();
    const what = s.phase === 'discard' ? 'must discard' : s.phase.startsWith('setup') ? 'is placing' : 'is up';
    await curtain(v, `Pass to ${esc(s.players[v].name)}`, s.phase === 'discard' ? 'A seven was rolled, and you hold too many cards.' : `${esc(s.players[v].name)} ${what}. Everyone else look away.`);
    if (id !== stepId) return;
  }
  render();
  const color = s.players[s.cur].color;
  if (!hinted && matchMedia('(pointer: coarse)').matches && ['setup-settlement', 'main', 'robber'].includes(s.phase)) { hinted = true; toast('Tap a glowing spot to preview, tap it again to place.'); }
  switch (s.phase) {
    case 'setup-settlement': board.setTargets({ kind: 'vertex', ids: R.legalSettlements(s, s.cur, true), color, ghost: 's' }, pickSetupSettlement); break;
    case 'setup-road': board.setTargets({ kind: 'edge', ids: R.legalRoads(s, s.cur, s.lastSettle), color, ghost: 'r' }, pickSetupRoad); break;
    case 'discard': await discardFlow(); break;
    case 'robber': board.setTargets({ kind: 'hex', ids: s.hexes.map((_, i) => i).filter((i) => i !== s.robber), color: 0xff6a5a, ghost: 'robber' }, pickRobber); break;
    case 'steal': await stealFlow(); break;
    case 'roadbuilding': board.setTargets({ kind: 'edge', ids: R.legalRoads(s, s.cur), color, ghost: 'r' }, pickRoadFree); break;
    case 'main':
      if (mode === 'road') board.setTargets({ kind: 'edge', ids: R.legalRoads(s, s.cur), color, ghost: 'r' }, pickRoad);
      else if (mode === 'settlement') board.setTargets({ kind: 'vertex', ids: R.legalSettlements(s, s.cur, false), color, ghost: 's' }, pickSettlement);
      else if (mode === 'city') board.setTargets({ kind: 'vertex', ids: R.legalCities(s, s.cur), color, ghost: 'c' }, pickCity);
      break;
    default: break;
  }
}

function gainsToFx(gains) {
  board.popResources(gains.map((g) => { const p = board.hexPos(g.hex); return { x: p.x, z: p.z, res: g.res, n: g.n }; }));
}

// ---- setup picks
async function pickSetupSettlement(v) {
  if (busy) return; const res = R.setupSettlement(s, v); if (!commit(res)) return;
  busy = true; board.clearTargets(); sfx.place(); board.syncPieces(s); render();
  if (res.gains.length) { await sleep(500); sfx.gain(); gainsToFx(res.gains); await sleep(900); render(); } else await sleep(450);
  busy = false; step();
}
async function pickSetupRoad(e) {
  if (busy) return; const res = R.setupRoad(s, e); if (!commit(res)) return;
  busy = true; board.clearTargets(); sfx.road(); board.syncPieces(s); render(); await sleep(650); busy = false; step();
}

// ---- main-phase picks
async function built(kind, res) {
  if (!commit(res)) return; busy = true; mode = null; board.clearTargets();
  (kind === 'road' ? sfx.road : sfx.place)(); board.syncPieces(s); render(); await sleep(560); busy = false; step();
}
const pickRoad = (e) => !busy && built('road', R.buildRoad(s, e, false));
const pickRoadFree = (e) => !busy && built('road', R.buildRoad(s, e, true));
const pickSettlement = (v) => !busy && built('settlement', R.buildSettlement(s, v));
const pickCity = (v) => !busy && built('city', R.buildCity(s, v));

// ---- robber
async function pickRobber(h) {
  if (busy) return; const res = R.moveRobber(s, h); if (!commit(res)) return;
  busy = true; board.clearTargets(); sfx.robber(); render(); await board.placeRobber(h); busy = false; step();
}
async function stealFlow() {
  const vs = s.pending.victims; let victim = vs[0];
  if (vs.length > 1) {
    victim = await ask((done) => {
      const n = el(`<div class="panel glass"><h2>Who do you rob?</h2><p>A random card moves to your hand.</p><div class="rgrid">${vs.map((p) => `<button class="rsel" data-p="${p}" style="border-color:${pc(p)}"><b style="color:${pc(p)}">${esc(s.players[p].name)}</b><small>${plural(R.total(s.players[p]), 'card')}</small></button>`).join('')}</div></div>`);
      n.querySelectorAll('.rsel').forEach((b) => { b.onclick = () => { sfx.click(); done(+b.dataset.p); }; });
      return n;
    });
  }
  const res = R.steal(s, victim); if (!commit(res)) return;
  sfx.card(); toast(`You took 1 ${NAMES[res.res].toLowerCase()} from ${s.players[victim].name}.`); render(); await sleep(500); step();
}

// ---- discard
async function discardFlow() {
  const d = s.pending.discard[0]; const pl = s.players[d.p]; const pick = {}; R.RES.forEach((r) => { pick[r] = 0; });
  const cards = await ask((done) => {
    const n = el(`<div class="panel glass"><h2>Discard ${d.n} cards</h2><p>The bank takes them. Choose exactly ${d.n}.</p><div class="rgrid"></div><div class="row"><button class="btn gold" id="ok" disabled>Discard</button></div></div>`);
    const grid = n.querySelector('.rgrid'); const ok = n.querySelector('#ok');
    const draw = () => {
      const sum = R.RES.reduce((a, r) => a + pick[r], 0);
      grid.innerHTML = R.RES.map((r) => `<div class="rsel" style="background:${BG[r]}55"><img src="${icon(r)}"><b>${pl.res[r]}</b><div class="stepper"><button data-r="${r}" data-d="-1">−</button><b>${pick[r]}</b><button data-r="${r}" data-d="1">+</button></div></div>`).join('');
      grid.querySelectorAll('button').forEach((b) => { b.onclick = () => { const r = b.dataset.r, k = +b.dataset.d; const sm = R.RES.reduce((a, x) => a + pick[x], 0); if (k > 0 && (pick[r] >= pl.res[r] || sm >= d.n)) return; if (k < 0 && pick[r] <= 0) return; pick[r] += k; sfx.click(); draw(); }; });
      ok.disabled = sum !== d.n; ok.textContent = `Discard ${sum} / ${d.n}`;
    };
    draw(); ok.onclick = () => done({ ...pick });
    return n;
  });
  const res = R.discard(s, d.p, cards); if (!commit(res)) return discardFlow();
  sfx.card(); render(); step();
}

// ---------------------------------------------------------------- dock actions
async function onAction(a) {
  if (busy || !s) return;
  const p = s.players[s.cur];
  if (a === 'roll') return doRoll();
  if (a === 'end') { mode = null; const r = R.endTurn(s); if (!commit(r)) return; board.hideDice(); step(); return; }
  if (a === 'dev') return devModal();
  if (a === 'trade') return tradeModal();
  if (s.phase !== 'main') return toast('Roll the dice first.', true);
  const map = { road: ['road', R.COST.road, () => R.legalRoads(s, s.cur), 'No legal spot for a road.'], settlement: ['settlement', R.COST.settlement, () => R.legalSettlements(s, s.cur, false), 'Settlements must touch your road and keep two edges clear.'], city: ['city', R.COST.city, () => R.legalCities(s, s.cur), 'You have no settlement to upgrade.'] };
  const [m, cost, legal, none] = map[a];
  if (mode === m) { mode = null; sfx.click(); return step(); }
  if (!R.canAfford(p, cost)) return toast(`You need ${R.RES.filter((r) => cost[r]).map((r) => `${cost[r]} ${NAMES[r].toLowerCase()}`).join(', ')}.`, true);
  if (!legal().length) return toast(none, true);
  sfx.click(); mode = m; step();
}

let sumTimer = 0;
async function doRoll() {
  const res = R.roll(s); if (!commit(res)) return;
  busy = true; board.clearTargets(); render(); sfx.dice();
  const sm = $('#sum'); sm.classList.remove('show');
  await board.rollDice(res.a, res.b);
  sm.textContent = res.sum; sm.classList.toggle('seven', res.sum === 7); sm.classList.add('show');
  clearTimeout(sumTimer); sumTimer = setTimeout(() => sm.classList.remove('show'), 1900);
  if (res.sum !== 7) {
    board.pulseNumber(res.sum);
    const shown = res.raw.filter((g) => !res.short.includes(g.res));
    if (shown.length) { await sleep(700); sfx.gain(); gainsToFx(shown); }
    await sleep(900);
  } else await sleep(900);
  busy = false; render(); step();
}

// ---------------------------------------------------------------- development cards
async function devModal() {
  const p = s.players[s.cur];
  const node = el('<div class="panel glass"></div>');
  const wrap = overlay(node);
  const draw = () => {
    const by = {}; p.dev.filter((d) => !d.played).forEach((d) => { (by[d.t] ||= []).push(d); });
    const row = (t) => {
      const list = by[t] || []; const ready = list.filter((d) => d.turn < s.turnNo).length;
      const note = t === 'vp' ? 'Counts in secret until you win.' : { knight: 'Move the robber and steal. Three knights claim Largest Army.', road: 'Build two roads for free.', yop: 'Take any two resources from the bank.', mono: 'Name a resource; everyone hands over all they hold.' }[t];
      const playable = t !== 'vp' && R.canPlay(s, t);
      return `<tr><td><b>${DEV[t]}</b> × ${list.length}<br><small style="color:var(--dim)">${note}${ready < list.length && t !== 'vp' ? ` (${list.length - ready} bought this turn)` : ''}</small></td><td>${t === 'vp' ? '' : `<button class="btn" data-play="${t}" ${playable ? '' : 'disabled'}>Play</button>`}</td></tr>`;
    };
    const kinds = Object.keys(by);
    node.innerHTML = `<h2>Development cards</h2><p>One card per turn, and not the turn you bought it.</p>${kinds.length ? `<table class="tbl">${kinds.map(row).join('')}</table>` : '<p>You hold none.</p>'}
      <div class="row"><button class="btn gold" id="buy" ${s.phase === 'main' && R.canAfford(p, R.COST.dev) && s.deck.length ? '' : 'disabled'}>Buy one · ${costText(R.COST.dev)} (${s.deck.length} left)</button><button class="btn" id="x">Close</button></div>`;
    node.querySelector('#x').onclick = () => { sfx.click(); wrap.remove(); };
    node.querySelector('#buy').onclick = () => { const r = R.buyDev(s); if (!commit(r)) return; sfx.card(); toast(`You drew: ${DEV[r.card]}.`); render(); draw(); };
    node.querySelectorAll('[data-play]').forEach((b) => { b.onclick = () => { wrap.remove(); playDev(b.dataset.play); }; });
  };
  draw();
}
const costText = (c) => R.RES.filter((r) => c[r]).map((r) => `${c[r]} ${NAMES[r].toLowerCase()}`).join(' + ');

async function playDev(t) {
  if (t === 'knight') { const r = R.playKnight(s); if (!commit(r)) return; sfx.robber(); return step(); }
  if (t === 'road') { const r = R.playRoadBuilding(s); if (!commit(r)) return; return step(); }
  if (t === 'yop') {
    const picks = await pickResources(2, 'Year of Plenty', 'Choose two resources from the bank.', (r) => s.bank[r] > 0);
    if (!picks) return; const r = R.playYOP(s, picks[0], picks[1]); if (!commit(r)) return; sfx.gain(); return step();
  }
  if (t === 'mono') {
    const picks = await pickResources(1, 'Monopoly', 'Every other player gives you all of this resource.');
    if (!picks) return; const r = R.playMono(s, picks[0]); if (!commit(r)) return; sfx.gain(); toast(`You took ${r.got} ${NAMES[picks[0]].toLowerCase()}.`); return step();
  }
}

function pickResources(count, title, sub, enabled = () => true) {
  return ask((done) => {
    const picks = [];
    const n = el(`<div class="panel glass"><h2>${title}</h2><p>${sub}</p><div class="rgrid"></div><div class="row"><button class="btn" id="c">Cancel</button><button class="btn gold" id="ok" disabled>Confirm</button></div></div>`);
    const draw = () => {
      n.querySelector('.rgrid').innerHTML = R.RES.map((r) => `<button class="rsel ${picks.includes(r) ? 'sel' : ''}" data-r="${r}" ${enabled(r) ? '' : 'disabled'}><img src="${icon(r)}">${NAMES[r]}<small>${picks.filter((x) => x === r).length || ''}</small></button>`).join('');
      n.querySelectorAll('.rsel').forEach((b) => { b.onclick = () => { if (picks.length < count) picks.push(b.dataset.r); else { picks.shift(); picks.push(b.dataset.r); } sfx.click(); draw(); }; });
      n.querySelector('#ok').disabled = picks.length !== count;
    };
    draw();
    n.querySelector('#c').onclick = () => done(null); n.querySelector('#ok').onclick = () => done([...picks]);
    return n;
  });
}

// ---------------------------------------------------------------- trading
async function tradeModal(tab = 'bank') {
  const node = el('<div class="panel glass" style="width:min(640px,100%)"></div>');
  const wrap = overlay(node);
  let give = null; const offer = { give: {}, get: {} }; let partner = null;
  const p = s.players[s.cur];
  const draw = () => {
    const ratios = R.tradeRatios(s, s.cur);
    const tabs = `<div class="tabs"><button data-t="bank" class="${tab === 'bank' ? 'sel' : ''}">Bank & harbours</button><button data-t="players" class="${tab === 'players' ? 'sel' : ''}">Other players</button></div>`;
    let body;
    if (tab === 'bank') {
      body = `<div class="sub">You give</div><div class="rgrid">${R.RES.map((r) => `<button class="rsel ${give === r ? 'sel' : ''}" data-g="${r}" ${p.res[r] >= ratios[r] ? '' : 'disabled'}><img src="${icon(r)}">${NAMES[r]}<small>${ratios[r]} : 1 · you hold ${p.res[r]}</small></button>`).join('')}</div>
        <div class="sub">You get</div><div class="rgrid">${R.RES.map((r) => `<button class="rsel" data-b="${r}" ${give && give !== r && s.bank[r] > 0 ? '' : 'disabled'}><img src="${icon(r)}">${NAMES[r]}<small>bank ${s.bank[r]}</small></button>`).join('')}</div>`;
    } else {
      const others = s.players.map((_, i) => i).filter((i) => i !== s.cur);
      body = `<div class="sub">Trade with</div><div class="rgrid">${others.map((i) => `<button class="rsel ${partner === i ? 'sel' : ''}" data-p="${i}"><b style="color:${pc(i)}">${esc(s.players[i].name)}</b><small>${plural(R.total(s.players[i]), 'card')}</small></button>`).join('')}</div>
        <div class="sub">You give</div><div class="rgrid">${stepRow('give', (r) => p.res[r])}</div>
        <div class="sub">You get</div><div class="rgrid">${stepRow('get', (r) => (partner != null ? s.players[partner].res[r] : 0))}</div>`;
    }
    node.innerHTML = `<h2>Trade</h2>${tabs}${body}<div class="row">${tab === 'players' ? '<button class="btn gold" id="send" ' + (partner == null ? 'disabled' : '') + '>Make offer</button>' : ''}<button class="btn" id="x">Close</button></div>`;
    node.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => { tab = b.dataset.t; sfx.click(); draw(); }; });
    node.querySelector('#x').onclick = () => { sfx.click(); wrap.remove(); render(); };
    node.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { give = b.dataset.g; sfx.click(); draw(); }; });
    node.querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { const r = R.bankTrade(s, give, b.dataset.b); if (!commit(r)) return; sfx.card(); toast(`Traded ${r.ratio} ${NAMES[give].toLowerCase()} for 1 ${NAMES[b.dataset.b].toLowerCase()}.`); give = null; render(); draw(); }; });
    node.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { partner = +b.dataset.p; sfx.click(); draw(); }; });
    node.querySelectorAll('.stepper button').forEach((b) => { b.onclick = () => { const side = b.dataset.side, r = b.dataset.r, k = +b.dataset.d; const cap = side === 'give' ? p.res[r] : (partner != null ? s.players[partner].res[r] : 0); const v = Math.max(0, Math.min(cap, (offer[side][r] || 0) + k)); if (side === 'give' && v > 0) offer.get[r] = 0; if (side === 'get' && v > 0) offer.give[r] = 0; offer[side][r] = v; sfx.click(); draw(); }; });
    const send = node.querySelector('#send'); if (send) send.onclick = () => { wrap.remove(); sendOffer(partner, offer); };
  };
  const stepRow = (side, cap) => R.RES.map((r) => `<div class="rsel"><img src="${icon(r)}"><small>${cap(r)} available</small><div class="stepper"><button data-side="${side}" data-r="${r}" data-d="-1">−</button><b>${offer[side][r] || 0}</b><button data-side="${side}" data-r="${r}" data-d="1">+</button></div></div>`).join('');
  draw();
}

async function sendOffer(other, offer) {
  const cur = s.cur; const lines = (o) => R.RES.filter((r) => o[r]).map((r) => `${o[r]} ${NAMES[r].toLowerCase()}`).join(', ');
  const sumOf = (o) => R.RES.reduce((a, r) => a + (o[r] || 0), 0);
  if (!sumOf(offer.give) || !sumOf(offer.get)) { toast('Both sides of an offer need at least one card.', true); return tradeModal('players'); }
  await curtain(other, `Pass to ${esc(s.players[other].name)}`, `${esc(s.players[cur].name)} has an offer for you.`);
  const ok = await ask((done) => {
    const can = R.RES.every((r) => (offer.get[r] || 0) <= s.players[other].res[r]);
    const n = el(`<div class="panel" style="--c:${pc(other)}"><h2>${esc(s.players[cur].name)} offers</h2><p><b style="color:var(--gold)">${lines(offer.give)}</b> for your <b style="color:var(--gold)">${lines(offer.get)}</b></p><div class="row"><button class="btn" id="n">Decline</button><button class="btn gold" id="y" ${can ? '' : 'disabled'}>Accept</button></div></div>`);
    n.querySelector('#n').onclick = () => done(false); n.querySelector('#y').onclick = () => done(true);
    return n;
  }, 'curtain');
  await curtain(cur, `Pass back to ${esc(s.players[cur].name)}`, ok ? 'The trade was accepted.' : 'The offer was declined.');
  if (ok) { const r = R.playerTrade(s, other, offer.give, offer.get); if (commit(r)) { sfx.card(); toast('Trade complete.'); } }
  else toast(`${s.players[other].name} declined.`, true);
  render(); tradeModal('players');
}

// ---------------------------------------------------------------- reference card
function helpModal() {
  const imgs = (c) => R.RES.flatMap((r) => Array(c[r] || 0).fill(`<img src="${icon(r)}" alt="${NAMES[r]}" title="${NAMES[r]}">`)).join('');
  const row = (name, c, note) => `<div class="cost-row"><b>${name}</b><span>${imgs(c)}</span><em>${note}</em></div>`;
  ask((done) => {
    const n = el(`<div class="panel glass" style="width:min(600px,100%)"><h2>Building costs</h2><p>The card every player keeps beside the board.</p>
      ${row('Road', R.COST.road, '')}${row('Settlement', R.COST.settlement, '1 point')}${row('City', R.COST.city, '2 points')}${row('Development card', R.COST.dev, '')}
      <div class="sub">Points · first to ${R.WIN_VP} wins</div>
      <p style="margin:6px 0 2px">Settlement 1 · City 2 · Longest Road (5+ roads) 2 · Largest Army (3+ knights) 2 · Victory Point card 1</p>
      <div class="sub">Trading</div>
      <p style="margin:6px 0 2px">4 : 1 with the bank, 3 : 1 at a general harbour, 2 : 1 at a matching harbour, or bargain with the other players.</p>
      <div class="sub">A seven</div>
      <p style="margin:6px 0 10px">Anyone holding more than seven cards discards half. The roller moves the robber and steals a card.</p>
      <div class="row"><button class="btn gold" id="ok">Got it</button></div></div>`);
    n.querySelector('#ok').onclick = () => { sfx.click(); done(); };
    return n;
  });
}

// ---------------------------------------------------------------- the end
async function win() {
  sfx.win(); board.clearTargets(); busy = true; board.orbit(true);
  const cf = el('<div class="confetti"></div>'); document.body.appendChild(cf);
  for (let i = 0; i < 120; i++) { const c = document.createElement('i'); c.style.cssText = `left:${Math.random() * 100}%;background:${css(PALETTE[i % PALETTE.length])};animation-duration:${2.5 + Math.random() * 3}s;animation-delay:${Math.random() * 1.5}s;transform:rotate(${Math.random() * 360}deg)`; cf.appendChild(c); }
  setTimeout(() => cf.remove(), 8000);
  await sleep(1200);
  const w = s.winner; const rows = s.players.map((pl, i) => ({ pl, i, v: R.vp(s, i, true) })).sort((a, b) => b.v - a.v);
  const n = el(`<div class="panel glass" style="--c:${pc(w)}"><h1 style="color:${pc(w)}">${esc(s.players[w].name)}</h1><p>settles the island.</p><table class="tbl">${rows.map((r) => `<tr><td style="color:${css(r.pl.color)}">${esc(r.pl.name)}</td><td>${r.v} points</td></tr>`).join('')}</table>
    <div class="row"><button class="btn" id="look">Look at the board</button><button class="btn gold" id="again">Play again</button></div></div>`);
  const wrap = overlay(n);
  n.querySelector('#look').onclick = () => { wrap.remove(); $('#actions').classList.add('hidden'); };
  n.querySelector('#again').addEventListener('click', () => board.orbit(false));
  n.querySelector('#again').onclick = () => { wrap.remove(); try { localStorage.removeItem(SAVE); } catch { /* ignore */ } showSetup(); };
}

// ---------------------------------------------------------------- boot
function boot() {
  board = new Board3D($('#stage')); window.__board = board;
  $('#bHelp').onclick = () => { sfx.click(); helpModal(); };
  $('#bView').onclick = () => { sfx.click(); board.goHome(900); };
  const snd = $('#bSound'); const paint = () => { snd.style.opacity = sfx.muted ? 0.45 : 1; }; paint();
  snd.onclick = () => { sfx.setMuted(!sfx.muted); sfx.unlock(); sfx.click(); paint(); };
  $('#bMenu').onclick = async () => {
    const ok = await ask((done) => { const n = el('<div class="panel glass"><h2>Leave this game?</h2><p>The current game will be lost.</p><div class="row"><button class="btn" id="n">Keep playing</button><button class="btn gold" id="y">New game</button></div></div>'); n.querySelector('#n').onclick = () => done(false); n.querySelector('#y').onclick = () => done(true); return n; });
    if (ok) { try { localStorage.removeItem(SAVE); } catch { /* ignore */ } stepId++; showSetup(); }
  };
  addEventListener('keydown', (e) => {
    if (!s || !started || e.target.tagName === 'INPUT') return;
    if (e.code === 'Space' && s.phase === 'roll' && !$('#overlay').children.length) { e.preventDefault(); onAction('roll'); }
    if (e.code === 'Escape' && mode) { mode = null; step(); }
  });
  window.__game = { get s() { return s; }, R, board, step, render, newGame, debugRoll: (a, b) => { const r = R.roll(s, [a, b]); save(); return r; } };
  showSetup();
}
boot();
