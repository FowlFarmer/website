// The browser's end of the online table (api/catan.mjs): signing in, checking in, sending moves.
// It knows nothing about the game or the page; main.js listens through `onView` and `onOut`.
const KEY = 'tidewrought-online';
const store = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* ignore */ } } };

export const hostToken = () => store.get('private_token'); // left by signing in at /analytics
export const savedSession = () => store.get(KEY);
export const savedName = () => store.get(`${KEY}-name`);

async function post(body) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12_000);
  try {
    const r = await fetch('/api/catan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    return await r.json();
  } catch { return { ok: false, err: 'No connection to the table.', offline: true }; } finally { clearTimeout(t); }
}

export async function join({ name, password, token }) {
  const r = await post({ op: 'join', name, password, token });
  if (r.ok) { store.set(KEY, r.session); store.set(`${KEY}-name`, name); }
  if (r.token === 'expired') store.set('private_token', '');
  return r;
}

// hold(): true while the page is mid-move or animating, when news has to wait.
export class Table {
  constructor(session, { onView, onOut, onLink, hold }) {
    Object.assign(this, { session, onView, onOut, onLink, hold, v: null, after: null, live: true, sending: 0, misses: 0 });
    this.seen = () => this.nudge(); this.bye = () => navigator.sendBeacon?.('/api/catan', JSON.stringify({ op: 'bye', session }));
    addEventListener('visibilitychange', this.seen); addEventListener('pagehide', this.bye); addEventListener('pageshow', this.seen);
    this.poll();
  }
  close(forget) {
    this.live = false; clearTimeout(this.timer); removeEventListener('visibilitychange', this.seen); removeEventListener('pagehide', this.bye); removeEventListener('pageshow', this.seen);
    if (forget) store.set(KEY, '');
  }
  nudge() { clearTimeout(this.timer); this.timer = setTimeout(() => this.poll(), 30); }
  async poll() {
    if (!this.live || this.polling) return; clearTimeout(this.timer);
    if (!this.sending && !this.hold()) {
      this.polling = true; const r = await post({ op: 'sync', session: this.session, since: this.v, after: this.after }); this.polling = false;
      if (!this.live) return;
      this.misses = r.offline ? this.misses + 1 : 0; this.onLink(this.misses < 2);
      if (r.out) return this.out(r);
      // a move went out, or an animation began, while this was on its way: ask again rather than mix them up
      if (r.ok && !this.sending && !this.hold()) this.take(r);
    }
    this.timer = setTimeout(() => this.poll(), document.hidden ? 10_000 : this.busy ? 1200 : 2000);
  }
  take(r, own) { if (this.v != null && r.v < this.v) return; /* an older answer, arriving late */ const fresh = r.v !== this.v; this.v = r.v; if (r.eventN != null) this.after = r.eventN; this.busy = !!r.gameId; this.onView(r, { fresh, own }); }
  out(r) { this.close(true); this.onOut(r.err); }
  // Send something. The answer carries the new state of the table, which is applied before this resolves.
  async send(op, body = {}) {
    this.sending++;
    const r = await post({ op, session: this.session, after: this.after, ...body });
    this.sending--;
    if (!this.live) return r;
    if (r.out) { this.out(r); return r; }
    if (r.members) this.take(r, true); else this.nudge();
    return r;
  }
}
