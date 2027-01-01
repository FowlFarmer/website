// Game flow + interface. Hot-seat: one device, a curtain between players hides each hand.
import * as R from './rules.js';
import { Board3D } from './scene.js';
import { RES_INFO, DEV_INFO, resIcon, uiIcon, drawResourceCard, drawDevCard } from './assets/cards.js';
import { sfx } from './sfx.js';

const $ = (q) => document.querySelector(q);
const SAVE = 'catan-save-v1';
const PALETTE = [0xc92f27, 0x2a66cf, 0xe4dfd0, 0xea7d14, 0x2a9150, 0x7d45c4];
const css = (c) => `#${c.toString(16).padStart(6, '0')}`;
const NAMES = Object.fromEntries(R.RES.map((r) => [r, RES_INFO[r].name]));
const DEV = Object.fromEntries(Object.keys(DEV_INFO).map((t) => [t, DEV_INFO[t].name]));
// What each thing is called, what it does, and what it costs: the one list behind the guide cards and the help.
const MAKE = {
  road: { name: 'Causeway', does: 'Reach new shores' },
  settlement: { name: 'Hamlet', does: '1 point, gathers 1' },
  city: { name: 'Town', does: '2 points, gathers 2' },
  dev: { name: 'Fortune card', does: 'A secret advantage' },
};

// ---------------------------------------------------------------- tiny helpers
const icon = (res) => resIcon(res, 96);
const faces = {};
const face = (kind, id) => (faces[kind + id] ||= (kind === 'res' ? drawResourceCard(id, 240) : drawDevCard(id, 300)).toDataURL());
const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; };
const sleep = (ms) => new Promise((r) => setTimeout(r, window.__fast ? 4 : ms));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

let hinted = false, s = null, board = null, mode = null, busy = false, lastViewer = null, stepId = 0, prevHand = null, started = false;
const pc = (p) => css(s.players[p].color);
const pale = (p) => `color-mix(in srgb, ${pc(p)} 62%, #fff)`; // player colour, readable as text on dark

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
  const node = el(`<div class="panel glass"><h1>Tidewrought</h1><p>Settle the islands. Two to four players, one screen, pass it round.</p>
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
    const on = i === s.cur && s.phase !== 'over'; const len = s.lens[i] || 0;
    const stat = (ic, n, label, held) => `<span class="stat ${held ? 'held' : ''}" title="${label}">${uiIcon(ic)}<b>${n}</b></span>`;
    return `<div class="pl glass ${on ? 'on' : ''} ${s.winner === i ? 'win' : ''}" style="--c:${css(pl.color)}">
      <div class="nm">${esc(pl.name)}</div><div class="vp" title="${R.vp(s, i, false)} of ${R.WIN_VP} points">${R.vp(s, i, false)}<small>/${R.WIN_VP}</small></div>
      <div class="st">${stat('cards', R.total(pl), 'Cards in hand')}${stat('dev', pl.dev.filter((d) => !d.played).length, 'Fortune cards')}${stat('causeway', len, s.longest.p === i ? 'Holds Longest Causeway, +2 points' : 'Longest causeway', s.longest.p === i)}${stat('warden', pl.knights, s.army.p === i ? 'Holds the Great Watch, +2 points' : 'Wardens called', s.army.p === i)}</div></div>`;
  }).join('');
}
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function bannerText() {
  const nm = `<b>${esc(s.players[s.cur].name)}</b>`;
  switch (s.phase) {
    case 'setup-settlement': return `${nm} · place a hamlet${s.step >= s.n ? '. It pays out its tiles' : ''}`;
    case 'setup-road': return `${nm} · now a causeway beside it`;
    case 'roll': return `${nm} · roll the dice`;
    case 'discard': return `<b>${esc(s.players[s.pending.discard[0].p].name)}</b> · discard ${s.pending.discard[0].n} cards`;
    case 'robber': return `${nm} · move the Hollow to a new tile`;
    case 'steal': return `${nm} · choose who loses a card`;
    case 'roadbuilding': return `${nm} · ${plural(s.pending.roads, 'free causeway')} to lay`;
    case 'over': return `<b>${esc(s.players[s.winner].name)}</b> wins`;
    default:
      if (mode === 'road') return `${nm} · choose where the causeway goes`;
      if (mode === 'settlement') return `${nm} · choose where the hamlet goes`;
      if (mode === 'city') return `${nm} · choose a hamlet to raise into a town`;
      return `${nm} · build, trade or end your turn`;
  }
}
function renderBanner() { $('#banner').innerHTML = bannerText(); }

// The guide: one card for each thing you can make. Owned resources are lit, missing ones are outlined,
// and the last line says what stands in the way, or which bank trade would fix it.
const costText = (c) => R.RES.filter((r) => c[r]).map((r) => `${c[r]} ${NAMES[r].toLowerCase()}`).join(', ');
function chips(kind, missing) {
  return R.RES.flatMap((r) => { const n = R.COST[kind][r] || 0, gap = missing[r] || 0; return Array.from({ length: n }, (_, i) => `<img class="${i >= n - gap ? 'gap' : ''}" src="${icon(r)}" alt="${NAMES[r]}${i >= n - gap ? ' (missing)' : ''}">`); }).join('');
}
const NOSPOT = { road: 'No room to extend', settlement: 'No open spot on your causeways', city: 'Needs one of your hamlets', dev: 'The deck is empty' };
function advice(kind, g) {
  if (!g.spots) return { cls: 'no', text: NOSPOT[kind] };
  if (!g.short) return { cls: 'yes', text: kind === 'dev' ? 'Ready to buy' : 'Ready to build' };
  if (g.trades && g.trades.length) return { cls: 'deal', text: `Trade ${g.trades.map((t) => `${t.ratio} ${NAMES[t.give].toLowerCase()}`).join(' + ')} for it` };
  return { cls: 'no', text: `Needs ${costText(g.missing)}` };
}

function renderActions() {
  const box = $('#actions'); const p = s.players[s.cur]; const ph = s.phase;
  if (ph !== 'roll' && ph !== 'main') { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const g = R.guide(s); const main = ph === 'main';
  const cards = Object.keys(MAKE).map((k) => {
    const a = advice(k, g[k]);
    return `<button class="gc ${main ? a.cls : 'no wait'} ${mode === k ? 'on' : ''}" data-a="${k === 'dev' ? 'buy' : k}" data-uses="${Object.keys(R.COST[k]).join(' ')}" aria-label="${MAKE[k].name}: ${costText(R.COST[k])}. ${a.text}">
      <span class="gi">${uiIcon(k === 'road' ? 'causeway' : k)}</span><span class="gt"><b>${MAKE[k].name}</b><small>${MAKE[k].does}</small></span><span class="gcost">${chips(k, g[k].missing)}</span><span class="gs">${mode === k ? 'Choose a spot, or tap to cancel' : a.text}</span></button>`;
  }).join('');
  const held = p.dev.filter((d) => !d.played).length; const play = Object.keys(DEV).some((t) => R.canPlay(s, t));
  const foot = `<div class="foot">${held ? `<button class="act ${play ? 'hot' : ''}" data-a="dev">${uiIcon('cards')}<span>Cards</span></button>` : ''}${main ? `<button class="act" data-a="trade">${uiIcon('trade')}<span>Trade</span></button>` : ''}</div>`;
  const go = main ? `<button class="act primary" data-a="end">${uiIcon('end')}<span>End turn</span></button>` : `<button class="act primary" data-a="roll">${uiIcon('dice')}<span>Roll dice</span></button>`;
  box.innerHTML = `<div class="gh">What this hand can make</div><div class="gl">${cards}</div>${foot}${go}`;
  box.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => { sfx.unlock(); onAction(b.dataset.a); }; });
}

function renderHand() {
  const v = viewerOf(); const pl = s.players[v]; const ratios = R.tradeRatios(s, v);
  const prev = prevHand && prevHand.v === v ? prevHand.res : null;
  $('#hand').innerHTML = R.RES.map((r) => {
    const n = pl.res[r]; const gain = prev && n > prev[r];
    const uses = Object.keys(MAKE).filter((k) => R.COST[k][r]).map((k) => MAKE[k].name);
    return `<button class="card ${n ? '' : 'zero'} ${gain ? 'gain' : ''}" data-r="${r}" data-stack="${Math.min(n, 4)}" aria-label="${n} ${NAMES[r]}"><img src="${face('res', r)}" alt=""><b class="n">${n}</b><span class="tip"><b>${NAMES[r]}</b>Makes: ${uses.join(', ')}<br>Bank: ${ratios[r]} for 1 of anything</span></button>`;
  }).join('') + devHandHTML(pl);
  prevHand = { v, res: { ...pl.res } };
  // pointing at a resource lights up everything it can go into
  $('#hand').querySelectorAll('[data-r]').forEach((c) => {
    const lit = (on) => $('#actions').querySelectorAll('.gc').forEach((g) => g.classList.toggle('lit', on && g.dataset.uses.split(' ').includes(c.dataset.r)));
    c.onpointerenter = c.onfocus = () => lit(true); c.onpointerleave = c.onblur = () => lit(false);
  });
  $('#hand').querySelectorAll('[data-d]').forEach((c) => { c.onclick = () => onAction('dev'); });
}
function devHandHTML(pl) {
  const by = {};
  pl.dev.filter((d) => !d.played).forEach((d) => { (by[d.t] ||= { n: 0, fresh: 0 }); by[d.t].n++; if (d.turn >= s.turnNo) by[d.t].fresh++; });
  const parts = Object.keys(by).map((t) => `<button class="card dev ${by[t].fresh === by[t].n && t !== 'vp' ? 'fresh' : ''}" data-d="${t}" data-stack="${Math.min(by[t].n, 4)}" aria-label="${by[t].n} ${DEV[t]}"><img src="${face('dev', t)}" alt="">${by[t].n > 1 ? `<b class="n">${by[t].n}</b>` : ''}<span class="tip"><b>${DEV[t]}</b>${DEV_INFO[t].text}${by[t].fresh && t !== 'vp' ? '<br>Playable from your next turn.' : ''}</span></button>`);
  return parts.length ? `<div id="devhand">${parts.join('')}</div>` : '';
}

// names in the log wear their player's colour
const logLine = (l) => s.players.map((pl, i) => ({ i, n: esc(pl.name) })).sort((a, b) => b.n.length - a.n.length)
  .reduce((t, { i, n }) => t.split(n).join(`\u0001${i}\u0002`), esc(l)).replace(/\u0001(\d)\u0002/g, (_, i) => `<b style="--c:${pc(i)}">${esc(s.players[i].name)}</b>`);
function renderLog() { $('#log').innerHTML = s.log.slice(-5).map((l) => `<div>${logLine(l)}</div>`).join(''); }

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
      const n = el(`<div class="panel glass"><h2>Who loses a card?</h2><p>A random card moves to your hand.</p><div class="rgrid">${vs.map((p) => `<button class="rsel" data-p="${p}" style="border-color:${pc(p)}"><b style="color:${pale(p)}">${esc(s.players[p].name)}</b><small>${plural(R.total(s.players[p]), 'card')}</small></button>`).join('')}</div></div>`);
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
      grid.innerHTML = R.RES.map((r) => `<div class="rsel" style="--r:${RES_INFO[r].color}"><img src="${icon(r)}"><b>${pl.res[r]}</b><div class="stepper"><button data-r="${r}" data-d="-1">−</button><b>${pick[r]}</b><button data-r="${r}" data-d="1">+</button></div></div>`).join('');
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
  if (busy || !s || $('#overlay').children.length) return;
  if (a === 'roll') return s.phase === 'roll' && doRoll();
  if (a === 'end') { mode = null; const r = R.endTurn(s); if (!commit(r)) return; board.hideDice(); step(); return; }
  if (a === 'dev') return devModal();
  if (s.phase !== 'main') return toast('Roll the dice first.', true);
  if (a === 'trade') return tradeModal();
  const kind = a === 'buy' ? 'dev' : a;
  if (mode === kind) { mode = null; sfx.click(); return step(); }
  const g = R.guide(s)[kind];
  if (!g.spots) return toast(`${NOSPOT[kind]}.`, true);
  if (g.short) {
    if (!g.trades) return toast(`${MAKE[kind].name}: needs ${costText(g.missing)}.`, true);
    if (!(await swapModal(kind, g))) return;
  }
  sfx.click();
  if (kind === 'dev') { const r = R.buyDev(s); if (!commit(r)) return; sfx.card(); board.syncPieces(s); mode = null; if (s.phase !== 'over') await drawnModal(r.card); return step(); }
  mode = kind; step();
}

// The guide spotted bank trades that cover what's missing: confirm, then make them.
async function swapModal(kind, g) {
  const ok = await ask((done) => {
    const n = el(`<div class="panel glass slim"><h2>Trade for it?</h2><p>The bank can cover what your ${MAKE[kind].name.toLowerCase()} is missing.</p>
      ${g.trades.map((t) => `<div class="swap"><span>${`<img src="${icon(t.give)}" alt="">`.repeat(t.ratio)}</span>${uiIcon('trade')}<img src="${icon(t.get)}" alt=""><em>${t.ratio} ${NAMES[t.give].toLowerCase()} for 1 ${NAMES[t.get].toLowerCase()}</em></div>`).join('')}
      <div class="row"><button class="btn" id="n">Not now</button><button class="btn gold" id="y">Trade</button></div></div>`);
    n.querySelector('#n').onclick = () => done(false); n.querySelector('#y').onclick = () => done(true); return n;
  });
  if (!ok) return false;
  for (const t of g.trades) if (!commit(R.bankTrade(s, t.give, t.get))) return false;
  sfx.card(); board.syncPieces(s); render(); return true;
}

function drawnModal(t) {
  return ask((done) => {
    const n = el(`<div class="reveal"><img src="${face('dev', t)}" alt="${DEV[t]}: ${DEV_INFO[t].text}"><p>${t === 'vp' ? 'It counts for you already. Only you can see it.' : 'You can play it from your next turn.'}</p><button class="btn gold">Keep it</button></div>`);
    n.querySelector('button').onclick = () => { sfx.click(); done(); }; return n;
  });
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
  const by = {}; s.players[s.cur].dev.filter((d) => !d.played).forEach((d) => { (by[d.t] ||= []).push(d); });
  const why = (t) => {
    if (t === 'vp') return 'Already counted';
    if (R.canPlay(s, t)) return '';
    if (by[t].every((d) => d.turn >= s.turnNo)) return 'Next turn';
    if (s.devPlayed) return 'One card per turn';
    return 'After you roll';
  };
  const t = await ask((done) => {
    const kinds = Object.keys(by);
    const n = el(`<div class="panel glass wide"><h2>Your fortune cards</h2><p>Play one each turn, from the turn after you buy it.</p>
      <div class="dgrid">${kinds.map((k) => `<div class="dcard ${why(k) ? 'dim' : ''}"><img src="${face('dev', k)}" alt="${DEV[k]}: ${DEV_INFO[k].text}">${by[k].length > 1 ? `<b class="n">${by[k].length}</b>` : ''}<button class="btn ${why(k) ? '' : 'gold'}" data-play="${k}" ${why(k) ? 'disabled' : ''}>${why(k) || 'Play'}</button></div>`).join('') || '<p>You hold none yet.</p>'}</div>
      <div class="row"><button class="btn" id="x">Close</button></div></div>`);
    n.querySelector('#x').onclick = () => { sfx.click(); done(null); };
    n.querySelectorAll('[data-play]').forEach((b) => { b.onclick = () => done(b.dataset.play); });
    return n;
  });
  if (t) playDev(t);
}

async function playDev(t) {
  if (t === 'knight') { const r = R.playKnight(s); if (!commit(r)) return; sfx.robber(); return step(); }
  if (t === 'road') { const r = R.playRoadBuilding(s); if (!commit(r)) return; return step(); }
  if (t === 'yop') {
    const picks = await pickResources(2, DEV.yop, 'Choose two resources from the bank.', (r) => s.bank[r] > 0);
    if (!picks) return; const r = R.playYOP(s, picks[0], picks[1]); if (!commit(r)) return; sfx.gain(); return step();
  }
  if (t === 'mono') {
    const picks = await pickResources(1, DEV.mono, 'Every other player hands you all they hold of it.');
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
    const tabs = `<div class="tabs"><button data-t="bank" class="${tab === 'bank' ? 'sel' : ''}">Bank &amp; harbours</button><button data-t="players" class="${tab === 'players' ? 'sel' : ''}">Other players</button></div>`;
    let body;
    if (tab === 'bank') {
      body = `<div class="sub">You give</div><div class="rgrid">${R.RES.map((r) => `<button class="rsel ${give === r ? 'sel' : ''}" data-g="${r}" ${p.res[r] >= ratios[r] ? '' : 'disabled'}><img src="${icon(r)}">${NAMES[r]}<small>${ratios[r]} : 1 · you hold ${p.res[r]}</small></button>`).join('')}</div>
        <div class="sub">You get</div><div class="rgrid">${R.RES.map((r) => `<button class="rsel" data-b="${r}" ${give && give !== r && s.bank[r] > 0 ? '' : 'disabled'}><img src="${icon(r)}">${NAMES[r]}<small>bank ${s.bank[r]}</small></button>`).join('')}</div>`;
    } else {
      const others = s.players.map((_, i) => i).filter((i) => i !== s.cur);
      body = `<div class="sub">Trade with</div><div class="rgrid">${others.map((i) => `<button class="rsel ${partner === i ? 'sel' : ''}" data-p="${i}"><b style="color:${pale(i)}">${esc(s.players[i].name)}</b><small>${plural(R.total(s.players[i]), 'card')}</small></button>`).join('')}</div>
        <div class="sub">You give</div><div class="rgrid">${stepRow('give', (r) => p.res[r])}</div>
        <div class="sub">You get</div><div class="rgrid">${stepRow('get')}</div>`;
    }
    node.innerHTML = `<h2>Trade</h2>${tabs}${body}<div class="row">${tab === 'players' ? '<button class="btn gold" id="send" ' + (partner == null || !R.RES.some((r) => offer.give[r]) || !R.RES.some((r) => offer.get[r]) ? 'disabled' : '') + '>Make offer</button>' : ''}<button class="btn" id="x">Close</button></div>`;
    node.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => { tab = b.dataset.t; sfx.click(); draw(); }; });
    node.querySelector('#x').onclick = () => { sfx.click(); wrap.remove(); render(); };
    node.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { give = b.dataset.g; sfx.click(); draw(); }; });
    node.querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { const r = R.bankTrade(s, give, b.dataset.b); if (!commit(r)) return; sfx.card(); toast(`Traded ${r.ratio} ${NAMES[give].toLowerCase()} for 1 ${NAMES[b.dataset.b].toLowerCase()}.`); give = null; board.syncPieces(s); render(); draw(); }; });
    node.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { partner = +b.dataset.p; sfx.click(); draw(); }; });
    node.querySelectorAll('.stepper button').forEach((b) => { b.onclick = () => { const side = b.dataset.side, r = b.dataset.r, k = +b.dataset.d; const cap = side === 'give' ? p.res[r] : 9; const v = Math.max(0, Math.min(cap, (offer[side][r] || 0) + k)); if (side === 'give' && v > 0) offer.get[r] = 0; if (side === 'get' && v > 0) offer.give[r] = 0; offer[side][r] = v; sfx.click(); draw(); }; });
    const send = node.querySelector('#send'); if (send) send.onclick = () => { wrap.remove(); sendOffer(partner, offer); };
  };
  const stepRow = (side, cap) => R.RES.map((r) => `<div class="rsel"><img src="${icon(r)}"><small>${NAMES[r]}</small>${cap ? `<small>have ${cap(r)}</small>` : ''}<div class="stepper"><button data-side="${side}" data-r="${r}" data-d="-1">−</button><b>${offer[side][r] || 0}</b><button data-side="${side}" data-r="${r}" data-d="1">+</button></div></div>`).join('');
  draw();
}

async function sendOffer(other, offer) {
  const cur = s.cur; const lines = (o) => R.RES.filter((r) => o[r]).map((r) => `${o[r]} ${NAMES[r].toLowerCase()}`).join(', ');
  const sumOf = (o) => R.RES.reduce((a, r) => a + (o[r] || 0), 0);
  if (!sumOf(offer.give) || !sumOf(offer.get)) { toast('Both sides of an offer need at least one card.', true); return tradeModal('players'); }
  lastViewer = other;
  await curtain(other, `Pass to ${esc(s.players[other].name)}`, `${esc(s.players[cur].name)} has an offer for you.`);
  const ok = await ask((done) => {
    const can = R.RES.every((r) => (offer.get[r] || 0) <= s.players[other].res[r]);
    const n = el(`<div class="panel" style="--c:${pc(other)}"><h2>${esc(s.players[cur].name)} offers</h2><p><b style="color:var(--gold)">${lines(offer.give)}</b> for your <b style="color:var(--gold)">${lines(offer.get)}</b></p><div class="row"><button class="btn" id="n">Decline</button><button class="btn gold" id="y" ${can ? '' : 'disabled'}>${can ? 'Accept' : 'You lack the cards'}</button></div></div>`);
    n.querySelector('#n').onclick = () => done(false); n.querySelector('#y').onclick = () => done(true);
    return n;
  }, 'curtain');
  await curtain(cur, `Pass back to ${esc(s.players[cur].name)}`, ok ? 'The trade was accepted.' : 'The offer was declined.');
  if (ok) { const r = R.playerTrade(s, other, offer.give, offer.get); if (commit(r)) { sfx.card(); toast('Trade complete.'); } }
  else toast(`${s.players[other].name} declined.`, true);
  lastViewer = cur; render();
}

// ---------------------------------------------------------------- reference card
function helpModal() {
  const row = (k) => `<div class="ref"><span class="gi">${uiIcon(k === 'road' ? 'causeway' : k)}</span><div><b>${MAKE[k].name}</b><small>${MAKE[k].does}</small></div><span class="gcost">${chips(k, {})}</span></div>`;
  return ask((done) => {
    const n = el(`<div class="panel glass wide"><h2>How to play</h2><p>First to ${R.WIN_VP} points wins.</p>
      <div class="cols"><section><h3>What to make</h3>${Object.keys(MAKE).map(row).join('')}</section>
      <section><h3>Each turn</h3><ol><li><b>Roll.</b> Tiles with that number pay every home beside them.</li><li><b>Trade</b> with the bank, a harbour or each other.</li><li><b>Build</b> what your hand allows, then end your turn.</li></ol>
      <h3>Rolling 7</h3><p>Anyone with more than 7 cards discards half. You move the Hollow, which blocks a tile, and take a card from someone beside it.</p>
      <h3>Bonus points</h3><p><b>Longest Causeway</b>, 5 or more in a row: 2 points. <b>Great Watch</b>, 3 or more Wardens called: 2 points.</p>
      <h3>Bank trades</h3><p>4 of a kind for 1. Homes on a harbour trade 3 for 1, or 2 for 1 of the kind shown.</p></section></div>
      <div class="row"><button class="btn gold" id="ok">Back to the table</button></div></div>`);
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
  const n = el(`<div class="panel glass" style="--c:${pc(w)}"><h1 style="color:${pale(w)}">${esc(s.players[w].name)}</h1><p>has settled the islands.</p><table class="tbl">${rows.map((r) => `<tr><td style="color:${pale(r.i)}">${esc(r.pl.name)}</td><td>${r.v} points</td></tr>`).join('')}</table>
    <div class="row"><button class="btn" id="look">Look at the board</button><button class="btn gold" id="again">Play again</button></div></div>`);
  const wrap = overlay(n);
  n.querySelector('#look').onclick = () => { wrap.remove(); $('#actions').classList.add('hidden'); };
  n.querySelector('#again').addEventListener('click', () => board.orbit(false));
  n.querySelector('#again').onclick = () => { wrap.remove(); try { localStorage.removeItem(SAVE); } catch { /* ignore */ } showSetup(); };
}

// ---------------------------------------------------------------- boot
function boot() {
  board = new Board3D($('#stage')); window.__board = board;
  [['#bHelp', 'help'], ['#bView', 'view'], ['#bMenu', 'menu']].forEach(([q, n]) => { $(q).innerHTML = uiIcon(n); });
  $('#bHelp').onclick = () => { sfx.click(); helpModal(); };
  $('#bView').onclick = () => { sfx.click(); board.goHome(900); };
  const snd = $('#bSound'); const paint = () => { snd.innerHTML = uiIcon(sfx.muted ? 'mute' : 'sound'); snd.title = sfx.muted ? 'Sound is off' : 'Sound is on'; }; paint();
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
  const GROUND = { wood: 'Pinewood', brick: 'Clay banks', sheep: 'Heath', wheat: 'Barley terraces', ore: 'Iron crags', desert: 'Tidal flat' };
  board.onTile = (i, x, y) => {
    const t = $('#tile'); if (i == null || !started) { t.classList.remove('show'); return; }
    const h = s.hexes[i]; const ways = h.num ? 6 - Math.abs(7 - h.num) : 0;
    t.innerHTML = `<b>${GROUND[h.res]}</b>${h.num ? `<span><img src="${icon(h.res)}" alt="">${NAMES[h.res]} on a ${h.num}</span><small>${ways} in 36 rolls${i === s.robber ? ' · blocked by the Hollow' : ''}</small>` : '<small>Yields nothing</small>'}`;
    t.style.transform = `translate(${Math.min(x + 18, innerWidth - 210)}px, ${Math.min(y + 18, innerHeight - 110)}px)`; t.classList.add('show');
  };
  showSetup();
}
boot();
