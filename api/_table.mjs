// The online table for /catan, as plain functions over one room document. No network, no database:
// api/catan.mjs loads the room, calls one of these, and saves it. The server plays by the same rules
// file as the browser, rolls the dice, and decides what each person may see.
import { randomBytes, createHash } from 'node:crypto';
import * as R from '../public/catan/rules.mjs';

export const MAX_SEATS = 4, MAX_MEMBERS = 12;
export const HERE_MS = 25_000; // on the page: heard from within this (a background tab checks in every 10 s)
export const AUTO_MS = 1_400; // pause between the moves of an empty seat, so people can follow them
export const COLORS = [0xc92f27, 0x2a66cf, 0xe4dfd0, 0xea7d14, 0x2a9150, 0x7d45c4];

export const freshRoom = () => ({ v: 0, members: [], game: null, gameId: null, seats: [], offer: null, events: [], eventN: 0, at: 0 });
const hash = (x) => createHash('sha256').update(x).digest('hex');
const no = (err) => ({ ok: false, err });
const yes = (x = {}) => ({ ok: true, ...x });
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
const sumOf = (c) => R.RES.reduce((a, r) => a + c[r], 0);

// ---------------------------------------------------------------- people
export function join(room, { name, admin }) {
  if (room.members.length >= MAX_MEMBERS) return no('The table is full.');
  const base = String(name || '').replace(/[\u0000-\u001f\u007f<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Guest';
  const taken = new Set([...room.members.map((m) => m.name), ...(room.game ? room.game.players.map((p) => p.name) : [])]);
  let nm = base; for (let i = 2; taken.has(nm); i++) nm = `${base.slice(0, 12)} ${i}`;
  const id = randomBytes(6).toString('hex'), secret = randomBytes(24).toString('hex');
  const used = new Set(room.members.map((m) => m.color));
  room.members.push({ id, key: hash(secret), name: nm, admin: !!admin, color: COLORS.find((c) => !used.has(c)) ?? COLORS[0] });
  return yes({ id, session: `${id}.${secret}` });
}
export function whoIs(room, session) {
  const [id, secret] = String(session || '').split('.');
  return (secret && room?.members.find((m) => m.id === id && m.key === hash(secret))) || null;
}
// Taking someone off the table leaves their seat empty: the server then plays it, passively.
export function remove(room, ids) {
  room.members = room.members.filter((m) => !ids.includes(m.id));
  room.seats = room.seats.map((x) => (ids.includes(x) ? null : x));
  const o = room.offer; if (o && (room.seats[o.from] == null || (o.to != null && room.seats[o.to] == null))) room.offer = null;
}
export function setColor(room, me, color) {
  if (room.game) return no('Colours are set once the game starts.');
  if (!COLORS.includes(color)) return no('Pick one of the colours shown.');
  if (room.members.some((m) => m.id !== me.id && m.color === color)) return no('Someone has that colour.');
  me.color = color; return yes();
}

// ---------------------------------------------------------------- the host
export function start(room, ids) {
  if (room.game && room.game.phase !== 'over') return no('End the current game first.');
  const list = [...new Set(Array.isArray(ids) ? ids : [])].map((id) => room.members.find((m) => m.id === id)).filter(Boolean);
  if (list.length < 2 || list.length > MAX_SEATS) return no('Pick two to four players.');
  const order = shuffle(list); const used = new Set();
  const colors = order.map((m) => { const c = used.has(m.color) ? COLORS.find((x) => !used.has(x) && !order.some((o) => o.color === x)) : m.color; used.add(c); m.color = c; return c; });
  room.game = R.createGame(order.map((m) => m.name), colors);
  Object.assign(room, { gameId: randomBytes(4).toString('hex'), seats: order.map((m) => m.id), offer: null, events: [] });
  return yes();
}
export function endGame(room) { Object.assign(room, { game: null, gameId: null, seats: [], offer: null, events: [] }); return yes(); }
export function seat(room, i, id) {
  if (!room.game || !Number.isInteger(i) || i < 0 || i >= room.seats.length || room.seats[i] != null) return no('That seat is not empty.');
  const m = room.members.find((x) => x.id === id); if (!m || room.seats.includes(id)) return no('They cannot take that seat.');
  room.seats[i] = id; room.game.players[i].name = m.name; m.color = room.game.players[i].color; return yes();
}

// ---------------------------------------------------------------- moves
const int = (x, max) => Number.isInteger(x) && x >= 0 && x < max;
const res = (x) => R.RES.includes(x);
const counts = (c) => { if (!c || typeof c !== 'object') return null; const o = {}; for (const r of R.RES) { const n = c[r] ?? 0; if (!int(n, 100)) return null; o[r] = n; } return o; };
const V = R.VERTS.length, E = R.EDGES.length, H = R.HEX_COORDS.length;
// name -> [are these arguments well formed?, run it]. Nothing else can be called from outside.
const MOVES = {
  setupSettlement: [(v) => int(v, V), (s, p, v) => R.setupSettlement(s, v)],
  setupRoad: [(e) => int(e, E), (s, p, e) => R.setupRoad(s, e)],
  roll: [() => true, (s) => R.roll(s)],
  discard: [(c) => !!counts(c), (s, p, c) => R.discard(s, p, counts(c))],
  moveRobber: [(h) => int(h, H), (s, p, h) => R.moveRobber(s, h)],
  steal: [(v) => int(v, MAX_SEATS), (s, p, v) => R.steal(s, v)],
  buildRoad: [(e, free) => int(e, E) && typeof free === 'boolean', (s, p, e, free) => R.buildRoad(s, e, free)],
  buildSettlement: [(v) => int(v, V), (s, p, v) => R.buildSettlement(s, v)],
  buildCity: [(v) => int(v, V), (s, p, v) => R.buildCity(s, v)],
  buyDev: [() => true, (s) => R.buyDev(s)],
  playKnight: [() => true, (s) => R.playKnight(s)],
  playRoadBuilding: [() => true, (s) => R.playRoadBuilding(s)],
  playYOP: [(a, b) => res(a) && res(b), (s, p, a, b) => R.playYOP(s, a, b)],
  playMono: [(r) => res(r), (s, p, r) => R.playMono(s, r)],
  bankTrade: [(a, b) => res(a) && res(b), (s, p, a, b) => R.bankTrade(s, a, b)],
  endTurn: [() => true, (s) => R.endTurn(s)],
};

function note(room, p, t, data = {}, secret) {
  room.events.push({ n: ++room.eventN, p, t, ...data, ...(secret ? { secret } : {}) });
  if (room.events.length > 24) room.events.shift();
}

export function move(room, p, name, args = []) {
  const s = room.game; if (!s) return no('There is no game on.');
  const m = Object.hasOwn(MOVES, name) ? MOVES[name] : null;
  if (!m || !Array.isArray(args) || !m[0](...args)) return no('That move makes no sense.');
  if (s.phase === 'over') return no('The game is over.');
  if (name !== 'discard' && s.cur !== p) return no('Wait for your turn.');
  const r = m[1](s, p, ...args); if (!r.ok) return r;
  const show = { roll: () => ({ a: r.a, b: r.b, sum: r.sum, raw: r.raw, short: r.short }), setupSettlement: () => ({ gains: r.gains }), moveRobber: () => ({ hex: args[0] }), playMono: () => ({ res: args[0], got: r.got }) }[name];
  if (name === 'steal') note(room, p, name, { victim: args[0] }, { to: [p, args[0]], res: r.res });
  else note(room, p, name, show ? show() : {});
  room.offer = null; // any move by the player whose turn it is takes their offer off the table
  return r;
}

// ---------------------------------------------------------------- trades between players
export function offer(room, p, { to, give, get }) {
  const s = room.game; if (!s || s.phase !== 'main' || s.cur !== p) return no('You can offer trades on your turn, after rolling.');
  const g = counts(give), w = counts(get); if (!g || !w || !sumOf(g) || !sumOf(w)) return no('Both sides of an offer need at least one card.');
  if (R.RES.some((r) => g[r] && w[r])) return no('You cannot swap a resource for itself.');
  if (R.RES.some((r) => g[r] > s.players[p].res[r])) return no('You do not have those cards.');
  if (to != null && (!int(to, s.n) || to === p)) return no('Pick another player.');
  if (to != null ? room.seats[to] == null : !room.seats.some((x, i) => x != null && i !== p)) return no('Nobody is in that seat.');
  room.offer = { id: ++room.eventN, from: p, to: to ?? null, give: g, get: w, declined: [] }; return yes();
}
export function answer(room, p, { id, accept }) {
  const o = room.offer, s = room.game; if (!o || o.id !== id) return no('That offer is gone.');
  if (p === o.from) { room.offer = null; return yes(); } // taken back
  if (o.to != null && o.to !== p) return no('That offer is for someone else.');
  if (accept !== true) {
    if (!o.declined.includes(p)) o.declined.push(p);
    const asked = o.to != null ? [o.to] : room.seats.flatMap((x, i) => (x != null && i !== o.from ? [i] : []));
    if (asked.every((i) => o.declined.includes(i))) { room.offer = null; note(room, p, 'declined', { from: o.from }); }
    return yes();
  }
  if (R.RES.some((r) => o.get[r] > s.players[p].res[r])) return no('You do not have those cards.');
  const r = R.playerTrade(s, p, o.give, o.get); if (!r.ok) return r;
  room.offer = null; note(room, p, 'trade', { from: o.from }); return yes();
}

// ---------------------------------------------------------------- empty seats
const pips = (s, h) => (s.hexes[h].num ? 6 - Math.abs(7 - s.hexes[h].num) : 0);
// Whose move is the game waiting for, if that seat is empty? (null: someone real, or nobody)
export function emptyToMove(room) {
  const s = room.game; if (!s || s.phase === 'over' || !room.seats.some((x) => x != null)) return null;
  if (s.phase === 'discard') { const d = s.pending.discard.find((x) => room.seats[x.p] == null); return d ? d.p : null; }
  return room.seats[s.cur] == null ? s.cur : null;
}
// One legal move for an empty seat. It keeps the game going and no more: it never builds or trades.
export function autoplay(room, p) {
  const s = room.game; const best = (list, f) => shuffle(list).sort((a, b) => f(b) - f(a))[0];
  const spot = (v) => R.VERTS[v].hexes.reduce((a, h) => a + pips(s, h), 0);
  switch (s.phase) {
    case 'setup-settlement': return move(room, p, 'setupSettlement', [best(R.legalSettlements(s, p, true), spot)]);
    case 'setup-road': return move(room, p, 'setupRoad', [pick(R.legalRoads(s, p, s.lastSettle))]);
    case 'roll': return move(room, p, 'roll');
    case 'discard': {
      const d = s.pending.discard.find((x) => x.p === p), c = counts({}), h = { ...s.players[p].res };
      for (let i = 0; i < d.n; i++) { const r = best(R.RES, (x) => h[x]); h[r]--; c[r]++; }
      return move(room, p, 'discard', [c]);
    }
    case 'robber': {
      const own = (h) => R.HEX_VERTS[h].some((v) => s.build[v]?.p === p);
      return move(room, p, 'moveRobber', [best(s.hexes.map((_, i) => i).filter((i) => i !== s.robber), (h) => (own(h) ? -9 : pips(s, h)))]);
    }
    case 'steal': return move(room, p, 'steal', [pick(s.pending.victims)]);
    case 'roadbuilding': return move(room, p, 'buildRoad', [pick(R.legalRoads(s, p)), true]);
    default: return move(room, p, 'endTurn');
  }
}

// ---------------------------------------------------------------- what one person may see
function gameFor(s, p) {
  const open = s.phase === 'over';
  return {
    ...s, log: s.log.slice(-12), deck: s.deck.map(() => '?'),
    players: s.players.map((pl, i) => (i === p || open ? pl : { ...pl, res: null, count: R.total(pl), dev: pl.dev.map((d) => (d.played ? d : { t: '?', turn: d.turn, played: false })) })),
  };
}
export function view(room, me, { now, seen, since, after }) {
  const p = room.seats.indexOf(me.id);
  const out = {
    ok: true, v: room.v, me: me.id, admin: me.admin, seat: p, seats: room.seats, gameId: room.gameId,
    members: room.members.map((m) => ({ id: m.id, name: m.name, color: m.color, admin: m.admin, here: m.id === me.id || now - (seen?.[m.id] || 0) < HERE_MS })),
  };
  if (since === room.v) return out; // nothing new but who is here
  return {
    ...out, game: room.game && gameFor(room.game, p), offer: room.offer, eventN: room.eventN,
    events: room.events.filter((e) => e.n > (after ?? Infinity)).map(({ secret, ...e }) => (secret?.to.includes(p) ? { ...e, res: secret.res } : e)),
  };
}
