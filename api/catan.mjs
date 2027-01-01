// POST /api/catan  {op, ...} : the one online table for tzhu.dev/catan. See docs/catan.md.
// Environment: MONGODB_URI, MONGODB_DB (shared with the rest of the site), PRIVATE_PASSPHRASE (the
// host's password, the same one as /analytics) and CATAN_PLAYER_PASSWORD (what friends type in).
// Neither password is in the repo, and each login fails closed while its variable is unset.
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { MongoClient } from 'mongodb';
import * as T from './_table.mjs';

const ROOM = 'table', FAILS = 8, WINDOW = 10 * 60_000;
const env = (k) => process.env[k] || '';
const sha = (x) => createHash('sha256').update(String(x)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let client;
async function col() {
  if (!env('MONGODB_URI') || !env('MONGODB_DB')) return null;
  client ||= new MongoClient(env('MONGODB_URI'), { maxPoolSize: 4, serverSelectionTimeoutMS: 6000 }).connect().catch((e) => { client = null; throw e; });
  return (await client).db(env('MONGODB_DB')).collection('tidewrought');
}

// The /analytics token (api/auth.py): "<expiry>.<hmac>". Already signed in there means host here.
function isPrivateToken(token) {
  const [exp, sig] = String(token || '').split('.'); const key = env('PRIVATE_PASSPHRASE');
  return !!key && /^\d+$/.test(exp) && +exp > Date.now() / 1000 && !!sig && same(sig, createHmac('sha256', key).update(`private-page:${exp}`).digest('hex'));
}

// Wrong passwords are counted per address (stored only as a keyed hash, and dropped after the window).
async function failures(c, req, add) {
  const ip = (req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  const _id = `fail:${createHmac('sha256', env('PRIVATE_PASSPHRASE') || 'x').update(ip).digest('hex').slice(0, 24)}:${Math.floor(Date.now() / WINDOW)}`;
  if (!add) return (await c.findOne({ _id }))?.n || 0;
  await c.updateOne({ _id }, { $inc: { n: 1 }, $setOnInsert: { expires: new Date(Date.now() + 2 * WINDOW) } }, { upsert: true });
  await c.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
}

const load = async (c) => (await c.findOne({ _id: ROOM })) || { ...T.freshRoom(), seen: {} };
// Change the room only if nobody else has since we read it, otherwise read again and retry. `seen` is
// written on its own, so people checking in never clash with moves.
async function change(c, fn) {
  for (let i = 0; i < 8; i++) {
    const room = await load(c); const was = room.v, before = room.members.map((m) => m.id);
    const r = await fn(room); if (!r.ok) return { r, room };
    const { _id, seen, v, ...rest } = room; const gone = before.filter((id) => !room.members.some((m) => m.id === id));
    const set = { ...rest, v: was + 1, at: Date.now() }; if (r.id) set[`seen.${r.id}`] = Date.now();
    const q = { $set: set }; if (gone.length) q.$unset = Object.fromEntries(gone.map((id) => [`seen.${id}`, '']));
    try {
      const u = await c.updateOne({ _id: ROOM, v: was }, q, { upsert: was === 0 });
      if (u.matchedCount || u.upsertedCount) { room.v = was + 1; room.at = set.at; return { r, room }; }
    } catch (e) { if (e.code !== 11000) throw e; } // two people opened the table at once
    await wait(15 + Math.random() * 40);
  }
  return { r: { ok: false, err: 'The table is busy. Try again.' }, room: null };
}

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

export async function POST(req) {
  let b; try { const t = await req.text(); if (t.length > 4096) throw 0; b = JSON.parse(t); } catch { b = null; }
  if (!b || typeof b !== 'object') return reply({ ok: false, err: 'Bad request.' }, 400);
  try {
    const c = await col(); if (!c) return reply({ ok: false, err: 'Online play is not set up yet.' }, 503);
    const now = Date.now();

    if (b.op === 'join') {
      if (await failures(c, req) >= FAILS) return reply({ ok: false, err: 'Too many tries. Wait ten minutes.' }, 429);
      const admin = isPrivateToken(b.token) || (!!env('PRIVATE_PASSPHRASE') && same(b.password ?? '', env('PRIVATE_PASSPHRASE')));
      if (!admin && !(env('CATAN_PLAYER_PASSWORD') && same(b.password ?? '', env('CATAN_PLAYER_PASSWORD')))) {
        if (b.token && !b.password) return reply({ ok: false, err: 'Your host sign-in has run out. Type your password.', token: 'expired' }, 401);
        await failures(c, req, true); await wait(800);
        return reply({ ok: false, err: 'Wrong password.' }, 401);
      }
      const { r, room } = await change(c, (x) => {
        // a full table first lets go of people who left the page and have no seat
        if (x.members.length >= T.MAX_MEMBERS) T.remove(x, x.members.filter((m) => !x.seats.includes(m.id) && now - (x.seen?.[m.id] || 0) > T.HERE_MS).map((m) => m.id));
        return T.join(x, { name: b.name, admin });
      });
      if (!r.ok) return reply(r);
      return reply({ ...T.view(room, T.whoIs(room, r.session), { now, seen: room.seen }), session: r.session, friends: admin ? !!env('CATAN_PLAYER_PASSWORD') : undefined });
    }

    let room = await load(c); const me = T.whoIs(room, b.session);
    if (!me) return reply({ ok: false, err: 'You are no longer at the table.', out: true }, 401);
    const look = { since: b.since, after: b.after };
    const show = (x, extra = {}) => reply({ ...T.view(x, T.whoIs(x, b.session), { now, seen: x.seen, ...look }), ...extra });

    if (b.op === 'bye') { await c.updateOne({ _id: ROOM }, { $set: { [`seen.${me.id}`]: 0 } }); return reply({ ok: true }); } // closed the page
    if (now - (room.seen?.[me.id] || 0) > 4000) await c.updateOne({ _id: ROOM, 'members.id': me.id }, { $set: { [`seen.${me.id}`]: now } });

    if (b.op === 'sync') {
      if (T.emptyToMove(room) != null && now - room.at > T.AUTO_MS) {
        const x = await change(c, (q) => { const p = T.emptyToMove(q); return p != null && Date.now() - q.at > T.AUTO_MS ? T.autoplay(q, p) : { ok: false }; });
        if (x.room && T.whoIs(x.room, b.session)) room = x.room;
      }
      return show(room);
    }
    if (b.op === 'leave') { await change(c, (x) => { T.remove(x, [me.id]); return { ok: true }; }); return reply({ ok: true, out: true }); }

    const host = (fn) => (x, m) => (m.admin ? fn(x, m) : { ok: false, err: 'Only the host can do that.' });
    const seated = (fn) => (x, m) => { const p = x.seats.indexOf(m.id); return p < 0 ? { ok: false, err: 'You are watching this game.' } : fn(x, p); };
    const OPS = {
      move: seated((x, p) => T.move(x, p, b.name, b.args)),
      offer: seated((x, p) => T.offer(x, p, b)),
      answer: seated((x, p) => T.answer(x, p, b)),
      color: (x, m) => T.setColor(x, m, b.color),
      start: host((x) => T.start(x, b.ids)),
      end: host((x) => T.endGame(x)),
      seat: host((x) => T.seat(x, b.seat, b.id)),
      kick: host((x, m) => (b.id === m.id ? { ok: false, err: 'Use Leave to step away.' } : (T.remove(x, [b.id]), { ok: true }))),
      kickAway: host((x, m) => { const ids = x.members.filter((q) => q.id !== m.id && Date.now() - (x.seen?.[q.id] || 0) >= T.HERE_MS).map((q) => q.id); T.remove(x, ids); return { ok: true, removed: ids.length }; }),
    };
    if (!Object.hasOwn(OPS, b.op)) return reply({ ok: false, err: 'Unknown request.' }, 400);
    const done = await change(c, (x) => { const m = T.whoIs(x, b.session); return m ? OPS[b.op](x, m) : { ok: false, err: 'You are no longer at the table.' }; });
    const at = done.room && T.whoIs(done.room, b.session) ? done.room : null;
    if (!at) return reply({ ok: false, err: done.r.err || 'Try again.', out: !!done.room });
    const { ok, err, ...result } = done.r;
    return show(at, { ok, err, result });
  } catch (e) {
    console.error('catan', e?.message); return reply({ ok: false, err: 'The server had a problem. Try again.' }, 500);
  }
}
