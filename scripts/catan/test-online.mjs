// End-to-end checks of the online table against a running server:
//   node scripts/catan/test-online.mjs http://localhost:5300 <host password> <friends password>
// It empties the table, so never point it at the live site.
import assert from 'node:assert/strict';
import * as R from '../../public/catan/rules.mjs';
const [, , base, HOST, FRIEND] = process.argv;
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(base + '/')) { console.error('Local servers only.'); process.exit(1); }
const post = async (b, ip = 'test') => (await fetch(`${base}/api/catan`, { method: 'POST', body: JSON.stringify(b), headers: { 'x-real-ip': ip } })).json();
const rnd = (a) => a[Math.floor(Math.random() * a.length)];
let n = 0; const ok = (name) => { n++; console.log('ok', name); };
const join = async (name, password = FRIEND) => { const r = await post({ op: 'join', name, password }); assert(r.ok, r.err); const me = { s: r.session, id: r.me }; me.do = (op, x = {}) => post({ op, session: me.s, ...x }); me.move = (m, ...args) => me.do('move', { name: m, args }); me.see = () => me.do('sync'); return me; };

const host = await join('Host', HOST); await host.do('end');
for (const m of (await host.see()).members) if (m.id !== host.id) await host.do('kick', { id: m.id });

// passwords
assert.equal((await post({ op: 'join', name: 'x', password: 'nope' }, 'a')).ok, false); assert.equal((await post({ op: 'join', name: 'x' }, 'a')).ok, false);
assert.equal((await post({ op: 'join', name: 'x', token: '99999999999.abc' }, 'a')).ok, false);
await Promise.all(Array.from({ length: 9 }, () => post({ op: 'join', password: 'guess' }, 'brute')));
assert.match((await post({ op: 'join', name: 'x', password: FRIEND }, 'brute')).err, /Too many/); ok('passwords, and guessing is cut off');

// four people arrive at the same instant
const [a, b, c] = await Promise.all([join('Ada'), join('Ada'), join('<b>Zed\u0001</b>')]);
let v = await host.see(); assert.equal(v.members.length, 4); assert.equal(new Set(v.members.map((m) => m.name)).size, 4); assert.equal(new Set(v.members.map((m) => m.color)).size, 4);
assert(!JSON.stringify(v).includes('<b>') && !JSON.stringify(v).includes('"key"')); ok('simultaneous joins, unique names and colours, no keys leaked');

// only the host runs the table
for (const op of ['start', 'end', 'kick', 'kickAway', 'seat']) assert.match((await a.do(op, { ids: [a.id, b.id], id: b.id })).err, /host/);
assert.equal((await host.do('start', { ids: [host.id] })).ok, false); ok('friends cannot use host controls');
const spectator = await join('Watcher');
v = await host.do('start', { ids: [host.id, a.id, b.id, c.id, spectator.id] }); assert.equal(v.ok, false);
v = await host.do('start', { ids: [host.id, a.id, b.id, c.id] }); assert(v.ok, v.err); assert.equal(v.seats.length, 4);
const people = { [host.id]: host, [a.id]: a, [b.id]: b, [c.id]: c }; const at = (w, i) => people[w.seats[i]];
assert.equal((await spectator.move('roll')).ok, false); ok('four play, others watch');

// play on, checking what each person can see
const turn = async (w) => {
  const g = w.game, p = at(w, g.cur); const mine = (await p.see()).game; const pl = mine.players[g.cur];
  switch (g.phase) {
    case 'setup-settlement': return p.move('setupSettlement', rnd(R.legalSettlements(mine, g.cur, true)));
    case 'setup-road': return p.move('setupRoad', rnd(R.legalRoads(mine, g.cur, mine.lastSettle)));
    case 'roll': return p.move('roll');
    case 'discard': return Promise.all(g.pending.discard.map(async (d) => { const q = at(w, d.p), h = (await q.see()).game.players[d.p].res, out = {}; let k = d.n; for (const r of R.RES) { out[r] = Math.min(h[r], k); k -= out[r]; } const x = await q.move('discard', out); assert(x.ok, x.err); })).then(() => ({ ok: true }));
    case 'robber': return p.move('moveRobber', rnd([...Array(19).keys()].filter((h) => h !== g.robber)));
    case 'steal': return p.move('steal', g.pending.victims[0]);
    default: {
      const q = R.guide(mine, g.cur);
      if (!q.city.short && q.city.spots) return p.move('buildCity', R.legalCities(mine, g.cur)[0]);
      if (!q.settlement.short && q.settlement.spots) return p.move('buildSettlement', R.legalSettlements(mine, g.cur, false)[0]);
      if (!q.dev.short && q.dev.spots) return p.move('buyDev');
      if (!q.road.short && q.road.spots && Math.random() < 0.5) return p.move('buildRoad', rnd(R.legalRoads(mine, g.cur)), false);
      assert(pl); return p.move('endTurn');
    }
  }
};
let sawDev = 0;
const audit = async () => {
  const all = await Promise.all([host, a, b, c, spectator].map((p) => p.see()));
  const own = all.slice(0, 4).map((w) => w.game.players[w.seat]);
  for (const r of R.RES) assert.equal(own.reduce((t, p) => t + p.res[r], all[0].game.bank[r]), 19);
  all.forEach((w) => { w.game.players.forEach((p, i) => { if (i === w.seat) return; assert.equal(p.res, null); assert(Number.isInteger(p.count)); p.dev.filter((d) => !d.played).forEach((d) => { sawDev++; assert.equal(d.t, '?'); }); }); assert(w.game.deck.every((d) => d === '?')); });
};
v = await host.see();
for (let i = 0; i < 260 && v.game.phase !== 'over'; i++) {
  if (i === 20) { // cheating
    const cur = at(v, v.game.cur), other = at(v, (v.game.cur + 1) % 4);
    assert.match((await other.move('endTurn')).err, /turn/);
    for (const [m, ...x] of [['createGame'], ['constructor'], ['__proto__'], ['discard', { wood: -5, brick: 5 }], ['bankTrade', '__proto__', 'ore'], ['moveRobber', 99], ['moveRobber', '3'], ['steal', { a: 1 }], ['buildRoad', 1, 'free'], ['playYOP', 'ore', 'gold']]) assert.equal((await cur.move(m, ...x)).ok, false, m);
    if (v.game.phase === 'roll') { const both = await Promise.all([cur.move('roll'), cur.move('roll'), cur.move('roll')]); assert.equal(both.filter((x) => x.ok).length, 1); }
    ok('out of turn, forged and doubled moves are refused'); v = await host.see(); continue;
  }
  const r = await turn(v); assert(r.ok, `${v.game.phase}: ${r.err}`); if (i % 12 === 0) await audit(); v = await host.see();
}
await audit(); assert(sawDev > 0); ok(`hands, cards and the deck stay hidden (${v.game.turnNo} turns)`);

// trading
if (v.game.phase !== 'over') {
  while (v.game.phase !== 'main') { assert((await turn(v)).ok); v = await host.see(); }
  const p = v.game.cur, me = at(v, p), q = (p + 1) % 4, you = at(v, q);
  const mine = (await me.see()).game.players[p].res, yours = (await you.see()).game.players[q].res;
  const give = R.RES.find((r) => mine[r]), get = R.RES.find((r) => yours[r] && r !== give);
  if (give && get) {
    assert.equal((await me.do('offer', { to: q, give: { [give]: 99 }, get: { [get]: 1 } })).ok, false); assert.equal((await me.do('offer', { to: q, give: { [give]: -1 }, get: { [get]: 1 } })).ok, false);
    assert((await me.do('offer', { to: null, give: { [give]: 1 }, get: { [get]: 1 } })).ok); const o = (await you.see()).offer;
    const both = await Promise.all([you.do('answer', { id: o.id, accept: true }), you.do('answer', { id: o.id, accept: true })]); assert.equal(both.filter((x) => x.ok).length, 1);
    assert.equal((await me.see()).game.players[p].res[get], mine[get] + 1); await audit(); ok('offers: bounded, and accepted only once');
  } else console.log('-- no possible trade this time');
}

// kicking: the seat empties, the game goes on, someone else can sit down
const gone = at(v, v.game.cur === v.seats.indexOf(host.id) ? (v.game.cur + 1) % 4 : v.game.cur); const s = v.seats.indexOf(gone.id);
assert((await host.do('kick', { id: gone.id })).ok); assert.equal((await gone.see()).out, true); v = await host.see(); assert.equal(v.seats[s], null);
if (v.game.phase !== 'over') {
  for (let i = 0; i < 40 && !(v.game.cur === s); i++) { const t = await turn(v).catch(() => ({ ok: true })); assert(t.ok, t.err); v = await host.see(); }
  const was = v.game.turnNo; for (let i = 0; i < 24 && v.game.cur === s; i++) { await new Promise((r) => setTimeout(r, 500)); v = await host.see(); } assert.notEqual(v.game.cur, s, 'an empty seat must not stall the game'); assert(v.game.turnNo >= was); ok('an empty seat plays itself');
}
assert((await host.do('seat', { seat: s, id: spectator.id })).ok); assert.equal((await spectator.see()).seat, s); ok('a watcher can take the empty seat');
const leaver = [a, b, c, spectator].find((p) => p !== gone); await leaver.do('bye'); assert.equal((await host.see()).members.find((m) => m.id === leaver.id).here, false);
assert.equal((await host.do('kickAway')).result.removed, 1); assert.equal((await leaver.see()).out, true); ok('remove everyone who left the page');
await host.do('end'); await host.do('leave'); console.log(`${n} checks passed`);
