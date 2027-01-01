// Rules engine: pure, JSON-serialisable state, no rendering. Every action returns {ok, ...} or {ok:false, err}.
export const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
export const COST = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { wheat: 2, ore: 3 },
  dev: { sheep: 1, wheat: 1, ore: 1 },
};
// Names shown to players. Keys are internal and stay as they are.
export const LABEL = { wood: 'timber', brick: 'clay', sheep: 'fleece', wheat: 'barley', ore: 'iron' };
const need = (c) => RES.filter((r) => c[r]).map((r) => `${c[r]} ${LABEL[r]}`).join(', ');
export const LIMITS = { s: 5, c: 4, r: 15 };
export const WIN_VP = 10;
const SQ3 = Math.sqrt(3);

// ---------------------------------------------------------------- static topology (same for every game)
export const HEX_COORDS = [];
for (let r = -2; r <= 2; r++) for (let q = -2; q <= 2; q++) if (Math.abs(q + r) <= 2) HEX_COORDS.push({ q, r });
export const hexCenter = ({ q, r }) => ({ x: SQ3 * (q + r / 2), z: 1.5 * r });

export const VERTS = []; // {id, x, z, hexes:[], edges:[], nbrs:[]}
export const EDGES = []; // {id, a, b, hexes:[], x, z, ang}
export const HEX_VERTS = []; // per hex, its 6 vertex ids in angular order
export const HEX_NBRS = []; // per hex, neighbouring hex indexes
{
  const key = (x, z) => `${Math.round(x * 1000)},${Math.round(z * 1000)}`;
  const vmap = new Map();
  const emap = new Map();
  HEX_COORDS.forEach((h, hi) => {
    const c = hexCenter(h);
    const ids = [];
    for (let k = 0; k < 6; k++) {
      const a = ((30 + 60 * k) * Math.PI) / 180;
      const x = c.x + Math.cos(a), z = c.z + Math.sin(a);
      const kk = key(x, z);
      if (!vmap.has(kk)) { vmap.set(kk, VERTS.length); VERTS.push({ id: VERTS.length, x, z, hexes: [], edges: [], nbrs: [] }); }
      const id = vmap.get(kk);
      VERTS[id].hexes.push(hi);
      ids.push(id);
    }
    HEX_VERTS.push(ids);
    for (let k = 0; k < 6; k++) {
      const a = ids[k], b = ids[(k + 1) % 6];
      const ek = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (!emap.has(ek)) {
        emap.set(ek, EDGES.length);
        const va = VERTS[a], vb = VERTS[b];
        EDGES.push({ id: EDGES.length, a, b, hexes: [], x: (va.x + vb.x) / 2, z: (va.z + vb.z) / 2, ang: Math.atan2(vb.z - va.z, vb.x - va.x) });
        VERTS[a].edges.push(EDGES.length - 1); VERTS[b].edges.push(EDGES.length - 1);
        VERTS[a].nbrs.push(b); VERTS[b].nbrs.push(a);
      }
      EDGES[emap.get(ek)].hexes.push(hi);
    }
  });
  const dirs = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  HEX_COORDS.forEach((h) => {
    HEX_NBRS.push(dirs.map(([dq, dr]) => HEX_COORDS.findIndex((o) => o.q === h.q + dq && o.r === h.r + dr)).filter((i) => i >= 0));
  });
}
export const COAST = EDGES.filter((e) => e.hexes.length === 1).sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x)).map((e) => e.id);

// ---------------------------------------------------------------- setup
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const emptyRes = () => ({ wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 });

function layoutHexes() {
  const terrain = shuffle([...Array(4).fill('wood'), ...Array(4).fill('sheep'), ...Array(4).fill('wheat'), ...Array(3).fill('brick'), ...Array(3).fill('ore'), 'desert']);
  const tokens = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  for (let tries = 0; tries < 500; tries++) {
    const t = shuffle(tokens);
    const nums = []; let k = 0;
    terrain.forEach((res, i) => { nums[i] = res === 'desert' ? null : t[k++]; });
    const bad = nums.some((n, i) => (n === 6 || n === 8) && HEX_NBRS[i].some((j) => nums[j] === 6 || nums[j] === 8));
    if (!bad) return terrain.map((res, i) => ({ res, num: nums[i] }));
  }
  let k = 0; const t = shuffle(tokens);
  return terrain.map((res) => ({ res, num: res === 'desert' ? null : t[k++] }));
}

function layoutPorts() {
  const types = shuffle(['any', 'any', 'any', 'any', ...RES]);
  const gaps = [3, 3, 4, 3, 3, 4, 3, 3, 4];
  let pos = Math.floor(Math.random() * COAST.length);
  return types.map((type, i) => { const edge = COAST[pos % COAST.length]; pos += gaps[i]; return { edge, type }; });
}

export function createGame(names, colors) {
  const n = names.length;
  const hexes = layoutHexes();
  const s = {
    v: 1, n,
    players: names.map((name, i) => ({
      name, color: colors[i], res: emptyRes(), dev: [], knights: 0, left: { ...LIMITS },
    })),
    hexes,
    robber: hexes.findIndex((h) => h.res === 'desert'),
    ports: layoutPorts(),
    build: {}, roads: {},
    bank: { wood: 19, brick: 19, sheep: 19, wheat: 19, ore: 19 },
    deck: shuffle([...Array(14).fill('knight'), ...Array(5).fill('vp'), ...Array(2).fill('road'), ...Array(2).fill('yop'), ...Array(2).fill('mono')]),
    cur: 0, phase: 'setup-settlement', order: [...Array(n).keys(), ...[...Array(n).keys()].reverse()], step: 0,
    lastSettle: null, dice: null, devPlayed: false, turnNo: 0, back: 'main',
    longest: { p: null, len: 0 }, army: { p: null, n: 0 },
    pending: {}, winner: null, log: [], stats: { rolls: Array(13).fill(0) },
  };
  s.cur = s.order[0];
  log(s, `${s.players[s.cur].name} places the first hamlet.`);
  return s;
}

function log(s, text) { s.log.push(text); if (s.log.length > 300) s.log.shift(); }
const P = (s, p = s.cur) => s.players[p];
// Online, other players' hands arrive as a count only.
export const total = (p) => p.count ?? RES.reduce((a, r) => a + p.res[r], 0);
export const canAfford = (p, cost) => RES.every((r) => p.res[r] >= (cost[r] || 0));
const pay = (s, p, cost) => RES.forEach((r) => { P(s, p).res[r] -= cost[r] || 0; s.bank[r] += cost[r] || 0; });

// ---------------------------------------------------------------- queries
export function vp(s, p, hidden = true) {
  const pl = P(s, p);
  let v = 0;
  for (const id in s.build) if (s.build[id].p === p) v += s.build[id].t === 'c' ? 2 : 1;
  if (s.longest.p === p) v += 2;
  if (s.army.p === p) v += 2;
  if (hidden) v += pl.dev.filter((d) => d.t === 'vp').length;
  return v;
}

export function tradeRatios(s, p) {
  const r = { wood: 4, brick: 4, sheep: 4, wheat: 4, ore: 4 };
  s.ports.forEach((port) => {
    const e = EDGES[port.edge];
    if ([e.a, e.b].some((v) => s.build[v] && s.build[v].p === p)) {
      if (port.type === 'any') RES.forEach((x) => { r[x] = Math.min(r[x], 3); });
      else r[port.type] = 2;
    }
  });
  return r;
}

export function legalSettlements(s, p, setup) {
  if (!setup && P(s, p).left.s <= 0) return [];
  return VERTS.filter((v) => {
    if (s.build[v.id]) return false;
    if (v.nbrs.some((n) => s.build[n])) return false;
    if (setup) return true;
    return v.edges.some((e) => s.roads[e] === p);
  }).map((v) => v.id);
}

export function legalCities(s, p) {
  if (P(s, p).left.c <= 0) return [];
  return Object.keys(s.build).filter((id) => s.build[id].p === p && s.build[id].t === 's').map(Number);
}

const blocked = (s, p, v) => s.build[v] && s.build[v].p !== p;
export function legalRoads(s, p, fromVertex) {
  if (P(s, p).left.r <= 0) return [];
  if (fromVertex != null) return VERTS[fromVertex].edges.filter((e) => s.roads[e] == null);
  return EDGES.filter((e) => {
    if (s.roads[e.id] != null) return false;
    return [e.a, e.b].some((v) => (s.build[v] && s.build[v].p === p) || (!blocked(s, p, v) && VERTS[v].edges.some((o) => o !== e.id && s.roads[o] === p)));
  }).map((e) => e.id);
}

export function roadLength(s, p) {
  const inc = {};
  for (const id in s.roads) if (s.roads[id] === p) { const e = EDGES[id]; (inc[e.a] ||= []).push(+id); (inc[e.b] ||= []).push(+id); }
  let best = 0;
  const used = new Set();
  const dfs = (v, len) => {
    if (len > best) best = len;
    for (const e of inc[v] || []) {
      if (used.has(e)) continue;
      const E = EDGES[e], w = E.a === v ? E.b : E.a;
      used.add(e);
      if (blocked(s, p, w)) best = Math.max(best, len + 1);
      else dfs(w, len + 1);
      used.delete(e);
    }
  };
  Object.keys(inc).forEach((v) => dfs(+v, 0));
  return best;
}

function updateAwards(s) {
  const lens = s.players.map((_, i) => roadLength(s, i));
  const max = Math.max(...lens);
  let owner = null;
  if (max >= 5) {
    const top = lens.flatMap((l, i) => (l === max ? [i] : []));
    if (s.longest.p != null && top.includes(s.longest.p)) owner = s.longest.p;
    else if (top.length === 1) owner = top[0];
  }
  if (owner !== s.longest.p) {
    if (owner != null) log(s, `${P(s, owner).name} claims Longest Causeway (${max}).`);
    else if (s.longest.p != null) log(s, 'Nobody holds Longest Causeway now.');
  }
  s.longest = { p: owner, len: owner == null ? 0 : max };
  s.lens = lens;
}

function finish(s) {
  updateAwards(s);
  if (s.phase !== 'over' && vp(s, s.cur) >= WIN_VP) {
    s.phase = 'over'; s.winner = s.cur;
    log(s, `${P(s).name} wins the game with ${vp(s, s.cur)} points!`);
  }
}

// ---------------------------------------------------------------- setup actions
export function setupSettlement(s, v) {
  if (s.phase !== 'setup-settlement') return { ok: false, err: 'Not the time.' };
  if (!legalSettlements(s, s.cur, true).includes(v)) return { ok: false, err: 'Too close to another hamlet.' };
  s.build[v] = { p: s.cur, t: 's' }; P(s).left.s--; s.lastSettle = v; s.phase = 'setup-road';
  const gains = [];
  if (s.step >= s.n) {
    VERTS[v].hexes.forEach((h) => { const r = s.hexes[h].res; if (r !== 'desert' && s.bank[r] > 0) { P(s).res[r]++; s.bank[r]--; gains.push({ hex: h, res: r, n: 1 }); } });
  }
  log(s, `${P(s).name} places a hamlet.`);
  finish(s);
  return { ok: true, gains };
}

export function setupRoad(s, e) {
  if (s.phase !== 'setup-road') return { ok: false, err: 'Not the time.' };
  if (!legalRoads(s, s.cur, s.lastSettle).includes(e)) return { ok: false, err: 'Build next to the hamlet you just placed.' };
  s.roads[e] = s.cur; P(s).left.r--; s.lastSettle = null;
  log(s, `${P(s).name} lays a causeway.`);
  s.step++;
  finish(s);
  if (s.step >= s.order.length) {
    s.cur = 0; s.phase = 'roll'; s.turnNo = 1;
    log(s, `The island is settled. ${P(s).name} rolls first.`);
  } else { s.cur = s.order[s.step]; s.phase = 'setup-settlement'; log(s, `${P(s).name} places a hamlet.`); }
  return { ok: true };
}

// ---------------------------------------------------------------- dice & production
export function roll(s, forced) {
  if (s.phase !== 'roll') return { ok: false, err: 'Already rolled.' };
  const a = forced ? forced[0] : 1 + Math.floor(Math.random() * 6), b = forced ? forced[1] : 1 + Math.floor(Math.random() * 6);
  const sum = a + b;
  s.dice = [a, b]; s.stats.rolls[sum]++;
  log(s, `${P(s).name} rolls ${a} + ${b} = ${sum}.`);
  if (sum === 7) {
    const need = [];
    for (let k = 0; k < s.n; k++) { const i = (s.cur + k) % s.n; const t = total(P(s, i)); if (t > 7) need.push({ p: i, n: Math.floor(t / 2) }); }
    s.back = 'main';
    if (need.length) { s.phase = 'discard'; s.pending = { discard: need }; log(s, `${need.map((d) => P(s, d.p).name).join(', ')} must discard.`); }
    else { s.phase = 'robber'; s.pending = {}; }
    return { ok: true, a, b, sum };
  }
  const due = emptyRes(); const by = s.players.map(() => emptyRes()); const raw = [];
  s.hexes.forEach((h, hi) => {
    if (h.num !== sum || hi === s.robber) return;
    HEX_VERTS[hi].forEach((v) => {
      const b = s.build[v]; if (!b) return;
      const n = b.t === 'c' ? 2 : 1;
      due[h.res] += n; by[b.p][h.res] += n; raw.push({ hex: hi, res: h.res, n, p: b.p, v });
    });
  });
  const short = [];
  RES.forEach((r) => {
    if (!due[r]) return;
    const takers = by.filter((x) => x[r] > 0).length;
    if (due[r] > s.bank[r]) {
      if (takers === 1) { by.forEach((x, i) => { if (x[r] > 0) x[r] = s.bank[r]; }); }
      else { by.forEach((x) => { x[r] = 0; }); }
      short.push(r);
    }
  });
  const gains = [];
  by.forEach((x, p) => RES.forEach((r) => { if (x[r] > 0) { P(s, p).res[r] += x[r]; s.bank[r] -= x[r]; gains.push({ p, res: r, n: x[r] }); } }));
  gains.forEach((g) => log(s, `${P(s, g.p).name} collects ${g.n} ${LABEL[g.res]}.`));
  if (!gains.length) log(s, 'Nobody collects anything.');
  s.phase = 'main';
  return { ok: true, a, b, sum, gains, raw, short };
}

export function discard(s, p, cards) {
  const at = s.phase === 'discard' ? s.pending.discard.findIndex((d) => d.p === p) : -1; // in any order
  if (at < 0) return { ok: false, err: 'Not your discard.' };
  const need = s.pending.discard[at].n;
  const sum = RES.reduce((a, r) => a + (cards[r] || 0), 0);
  if (sum !== need) return { ok: false, err: `Discard exactly ${need}.` };
  if (!RES.every((r) => (cards[r] || 0) <= P(s, p).res[r])) return { ok: false, err: 'You do not hold those cards.' };
  RES.forEach((r) => { P(s, p).res[r] -= cards[r] || 0; s.bank[r] += cards[r] || 0; });
  log(s, `${P(s, p).name} discards ${need}.`);
  s.pending.discard.splice(at, 1);
  if (!s.pending.discard.length) { s.phase = 'robber'; s.pending = {}; }
  return { ok: true };
}

export function victimsAt(s, hex) {
  const out = new Set();
  HEX_VERTS[hex].forEach((v) => { const b = s.build[v]; if (b && b.p !== s.cur && total(P(s, b.p)) > 0) out.add(b.p); });
  return [...out];
}

export function moveRobber(s, hex) {
  if (s.phase !== 'robber') return { ok: false, err: 'Not the time.' };
  if (hex === s.robber) return { ok: false, err: 'The Hollow must move to a new tile.' };
  s.robber = hex;
  const victims = victimsAt(s, hex);
  log(s, `${P(s).name} moves the Hollow.`);
  if (victims.length) { s.phase = 'steal'; s.pending = { victims }; } else { s.phase = s.back; s.pending = {}; }
  return { ok: true, victims };
}

export function steal(s, victim) {
  if (s.phase !== 'steal' || !s.pending.victims.includes(victim)) return { ok: false, err: 'Pick one of the highlighted players.' };
  const pool = []; RES.forEach((r) => { for (let i = 0; i < P(s, victim).res[r]; i++) pool.push(r); });
  const r = pool[Math.floor(Math.random() * pool.length)];
  P(s, victim).res[r]--; P(s).res[r]++;
  log(s, `${P(s).name} steals a card from ${P(s, victim).name}.`);
  s.phase = s.back; s.pending = {};
  return { ok: true, res: r, victim };
}

// ---------------------------------------------------------------- building
const needMain = (s) => (s.phase === 'main' ? null : { ok: false, err: s.phase === 'roll' ? 'Roll the dice first.' : 'Not the time.' });

export function buildRoad(s, e, free) {
  const bad = free ? (s.phase === 'roadbuilding' ? null : { ok: false, err: 'Not the time.' }) : needMain(s); if (bad) return bad;
  if (!free && !canAfford(P(s), COST.road)) return { ok: false, err: `You need ${need(COST.road)}.` };
  if (!legalRoads(s, s.cur).includes(e)) return { ok: false, err: 'Causeways must connect to your own.' };
  if (!free) pay(s, s.cur, COST.road);
  s.roads[e] = s.cur; P(s).left.r--;
  log(s, `${P(s).name} lays a causeway.`);
  finish(s);
  if (free) {
    s.pending.roads--;
    if (s.pending.roads <= 0 || !legalRoads(s, s.cur).length) { s.phase = s.back; s.pending = {}; }
  }
  return { ok: true };
}

export function buildSettlement(s, v) {
  const bad = needMain(s); if (bad) return bad;
  if (!canAfford(P(s), COST.settlement)) return { ok: false, err: `You need ${need(COST.settlement)}.` };
  if (P(s).left.s <= 0) return { ok: false, err: 'You have no hamlets left to place.' };
  if (!legalSettlements(s, s.cur, false).includes(v)) return { ok: false, err: 'It must touch your causeway, two edges clear of other homes.' };
  pay(s, s.cur, COST.settlement);
  s.build[v] = { p: s.cur, t: 's' }; P(s).left.s--;
  log(s, `${P(s).name} founds a hamlet.`);
  finish(s);
  return { ok: true };
}

export function buildCity(s, v) {
  const bad = needMain(s); if (bad) return bad;
  if (!canAfford(P(s), COST.city)) return { ok: false, err: `You need ${need(COST.city)}.` };
  if (!legalCities(s, s.cur).includes(v)) return { ok: false, err: 'Pick one of your hamlets.' };
  pay(s, s.cur, COST.city);
  s.build[v] = { p: s.cur, t: 'c' }; P(s).left.c--; P(s).left.s++;
  log(s, `${P(s).name} raises a town.`);
  finish(s);
  return { ok: true };
}

export function buyDev(s) {
  const bad = needMain(s); if (bad) return bad;
  if (!s.deck.length) return { ok: false, err: 'The fortune deck is empty.' };
  if (!canAfford(P(s), COST.dev)) return { ok: false, err: `You need ${need(COST.dev)}.` };
  pay(s, s.cur, COST.dev);
  const t = s.deck.pop();
  P(s).dev.push({ t, turn: s.turnNo, played: false });
  log(s, `${P(s).name} buys a fortune card.`);
  finish(s);
  return { ok: true, card: t };
}

// ---------------------------------------------------------------- development cards
export function canPlay(s, t) {
  if (s.winner != null || (s.phase !== 'main' && !(s.phase === 'roll' && t === 'knight'))) return false;
  if (s.devPlayed) return false;
  return P(s).dev.some((d) => d.t === t && !d.played && d.turn < s.turnNo);
}
const consume = (s, t) => { P(s).dev.find((d) => d.t === t && !d.played && d.turn < s.turnNo).played = true; s.devPlayed = true; };

export function playKnight(s) {
  if (!canPlay(s, 'knight')) return { ok: false, err: 'No Warden you can play now.' };
  consume(s, 'knight'); P(s).knights++;
  s.back = s.phase; // return to roll or main
  s.phase = 'robber'; s.pending = {};
  if (P(s).knights >= 3 && (s.army.p == null || P(s).knights > s.army.n)) {
    if (s.army.p !== s.cur) log(s, `${P(s).name} claims the Great Watch.`);
    s.army = { p: s.cur, n: P(s).knights };
  }
  log(s, `${P(s).name} calls a Warden.`);
  finish(s);
  return { ok: true };
}

export function playRoadBuilding(s) {
  if (!canPlay(s, 'road')) return { ok: false, err: 'Cannot play that now.' };
  const n = Math.min(2, P(s).left.r);
  if (!n || !legalRoads(s, s.cur).length) return { ok: false, err: 'You have nowhere to build.' };
  consume(s, 'road'); s.back = s.phase; s.phase = 'roadbuilding'; s.pending = { roads: n };
  log(s, `${P(s).name} plays Causeway Crew.`);
  return { ok: true };
}

export function playYOP(s, a, b) {
  if (!canPlay(s, 'yop')) return { ok: false, err: 'Cannot play that now.' };
  const want = emptyRes(); want[a]++; want[b]++;
  if (!RES.every((r) => s.bank[r] >= want[r])) return { ok: false, err: 'The bank is out of that resource.' };
  consume(s, 'yop');
  RES.forEach((r) => { P(s).res[r] += want[r]; s.bank[r] -= want[r]; });
  log(s, `${P(s).name} plays Good Harvest: ${LABEL[a]} and ${LABEL[b]}.`);
  return { ok: true, want };
}

export function playMono(s, r) {
  if (!canPlay(s, 'mono')) return { ok: false, err: 'Cannot play that now.' };
  consume(s, 'mono');
  let got = 0;
  s.players.forEach((pl, i) => { if (i !== s.cur) { got += pl.res[r]; P(s).res[r] += pl.res[r]; pl.res[r] = 0; } });
  log(s, `${P(s).name} plays Levy and takes ${got} ${LABEL[r]}.`);
  return { ok: true, got };
}

// ---------------------------------------------------------------- trading
export function bankTrade(s, give, get) {
  const bad = needMain(s); if (bad) return bad;
  if (give === get) return { ok: false, err: 'Pick two different resources.' };
  const ratio = tradeRatios(s, s.cur)[give];
  if (P(s).res[give] < ratio) return { ok: false, err: `You need ${ratio} ${LABEL[give]}.` };
  if (s.bank[get] < 1) return { ok: false, err: 'The bank has none left.' };
  P(s).res[give] -= ratio; s.bank[give] += ratio; P(s).res[get]++; s.bank[get]--;
  log(s, `${P(s).name} trades ${ratio} ${LABEL[give]} for 1 ${LABEL[get]}.`);
  return { ok: true, ratio };
}

export function playerTrade(s, other, give, get) {
  const bad = needMain(s); if (bad) return bad;
  const sum = (x) => RES.reduce((a, r) => a + (x[r] || 0), 0);
  if (!sum(give) || !sum(get)) return { ok: false, err: 'Both sides must offer something.' };
  if (!RES.every((r) => (give[r] || 0) <= P(s).res[r])) return { ok: false, err: 'You do not have that.' };
  if (!RES.every((r) => (get[r] || 0) <= P(s, other).res[r])) return { ok: false, err: `${P(s, other).name} does not have that.` };
  RES.forEach((r) => { P(s).res[r] += (get[r] || 0) - (give[r] || 0); P(s, other).res[r] += (give[r] || 0) - (get[r] || 0); });
  log(s, `${P(s).name} trades with ${P(s, other).name}.`);
  return { ok: true };
}

export function endTurn(s) {
  const bad = needMain(s); if (bad) return bad;
  s.cur = (s.cur + 1) % s.n; s.phase = 'roll'; s.dice = null; s.devPlayed = false; s.turnNo++;
  log(s, `${P(s).name}'s turn.`);
  return { ok: true };
}

// ---------------------------------------------------------------- the guide: what can this hand do?
// For each thing you can make: what's missing, how many places it could go, and, when bank trades
// alone would cover the gap, those trades in order.
export function guide(s, p = s.cur) {
  const hand = P(s, p).res, ratios = tradeRatios(s, p);
  const spots = { road: () => legalRoads(s, p).length, settlement: () => legalSettlements(s, p, false).length, city: () => legalCities(s, p).length, dev: () => s.deck.length };
  const out = {};
  for (const kind of Object.keys(COST)) {
    const cost = COST[kind], missing = {}, spare = {}, stock = { ...s.bank }; let short = 0;
    RES.forEach((r) => { const d = (cost[r] || 0) - hand[r]; if (d > 0) { missing[r] = d; short += d; } spare[r] = Math.max(0, -d); });
    let trades = [];
    for (const r of Object.keys(missing)) for (let i = 0; i < missing[r] && trades; i++) {
      const give = RES.filter((x) => spare[x] >= ratios[x]).sort((a, b) => ratios[a] - ratios[b] || spare[b] - spare[a])[0];
      if (!give || stock[r] < 1) { trades = null; break; }
      spare[give] -= ratios[give]; stock[r]--; trades.push({ give, get: r, ratio: ratios[give] });
    }
    out[kind] = { missing, short, spots: spots[kind](), trades: short ? trades : [] };
  }
  out.swaps = RES.filter((r) => hand[r] >= ratios[r]).map((r) => ({ give: r, ratio: ratios[r] }));
  return out;
}
