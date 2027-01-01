// From the game (humanityGPT web/mob-sim.js), unchanged: copy it again to update.
// The mob, without any drawing: who is where, doing what. Kept free of the page so it can be tested
// by itself (test/mob.test.ts plays thousands of random rounds against it).
//
// x runs right, y runs up from the floor. Nothing ever teleports: everyone runs, climbs, hops or
// falls to where they're going.
//
// Height is the only thing that carries meaning: how close a word is to winning, against a line that
// never moves. How many people it takes to get there, and the size of the ball, say nothing.
//
// Only the leading words get a place on the podium. Overtaken, a tower collapses and the newcomer
// takes its place. If your word isn't up there you carry it yourself, off to the side.
//
// A tower is a human pyramid. Its cells are (row, column), each row half a person along from the one
// below, so columns are whole numbers on even rows and halves on odd ones, and everybody stands on
// the shoulders of two others. It grows by a row by adding people down one side and one on top, so
// nobody already in it changes place; the whole thing only shuffles half a step to stay centred.
// When there aren't enough people to go round, pyramids get steeper, never shorter.
//
// Take someone out and the people above drop into the gap, one from each row.

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

const SIDE = -1; // the place off the podium, for you alone
const STAY = 2.5; // seconds a tower is safe after going up, so places don't flicker
export const WIN = { knock: 0.25, toss: 1.0, land: 1.65, type: 2.3, done: 3.9 }; // seconds after a word wins

/** How far a row reaches either side of the middle, `k` rows from the top. The top is always a true pyramid. */
export const reach = (k, steep) => (k <= 3 ? k / 2 : 1.5 + (k - 3) / steep);
/** Every place in a pyramid this high, from the ground up and the middle out. */
export function pyramid(rows, steep = 2) {
  const cells = [], mid = middleOf(rows);
  for (let r = 0; r < rows; r++) {
    const k = rows - 1 - r, far = reach(k, steep) + 1e-6;
    for (let o = (k % 2) / 2; o <= far; o++) { cells.push({ r, c: mid + o }); if (o) cells.push({ r, c: mid - o }); }
  }
  return cells;
}
const middleOf = (rows) => ((rows - 1) % 2) / 2;
const STEEP = [2, 3, 5, 12];

export class MobSim {
  /**
   * `home(word)`: where a word lives in the word bank, in stage coordinates, and how big its ball is there (`r`). A ball leaves from there and goes back there: it is the same one. `goal()`: just under the mouth of the typewriter's pipe.
   * `heard(what)`: something worth a noise happened: a "cheer".
   */
  constructor({ home, goal, heard = () => {}, random = Math.random, calm = false }) {
    Object.assign(this, { home, goal, heard, random, calm });
    this.W = 1000; this.H = 340; this.S = 1;
    this.words = []; this.sizes = new Map(); this.shown = new Map();
    this.towers = []; this.balls = [];
    this.yours = null; this.crossed = null; // crossed: your own word, while you're pointing at it to put it down
    this.winner = null; this.wonFor = 0; this.landed = false; this.asleep = false;
    this.crowd = this.folk = this.wanted = 64; this.sign = null; this.steep = 2; this.time = 0; this.nextFall = 4 + this.random() * 8; this.dropped = new Map();
    // The word machine: rolls in between rounds, gets cranked until new words come out.
    this.machine = { on: false, broken: false, x: 1400, vx: 0, crank: 0, spit: 0, ready: false };
    this.men = Array.from({ length: 150 }, (_, i) => this.newMan(i));
    this.you = this.men[0];
  }

  newMan(i) {
    const r = this.random;
    return { id: i, x: r() * this.W, y: 0, vx: 0, vy: 0, rot: 0, spin: 0, face: r() < 0.5 ? -1 : 1, stride: r() * 6, build: i ? 0.95 + r() * 0.1 : 1,
      state: "idle", act: "stand", t: 0, wait: r() * 4, to: null, cell: null, seed: r() * 100, load: 0 };
  }

  // ------------------------------------------------------------ told by the page

  resize(w, h, small) {
    if (!w || !h) return;
    const k = w / this.W;
    this.W = w; this.H = h; this.small = small; this.S = small ? 0.92 : 1.22;
    for (const m of this.men) { m.x = clamp(m.x * k, 10, w - 10); m.to = null; }
    for (const b of this.balls) b.x *= k;
    // The number of places can change: anyone out of place starts over.
    for (const t of [...this.towers]) if (t.place >= this.room()) this.disband(t);
    for (const t of this.towers) t.x = this.placeX(t.place);
  }
  setWords(words) {
    for (const t of [...this.towers]) this.disband(t, true);
    for (const b of this.balls) if (b.state !== "fade") { b.state = "fade"; b.t = 0; b.tower = null; }
    this.words = [...words]; this.sizes = new Map(); this.shown = new Map(words.map((w) => [w, 0]));
    this.yours = this.winner = null; this.landed = false; this.dropped.clear();
  }
  setSizes(sizes) { this.sizes = new Map(sizes); }
  pick(word) {
    if (word === this.yours || this.winner) return;
    const old = this.towers.find((t) => t.word === this.yours);
    // Let go of a word you were carrying alone and it drops, there and then. The news that nobody
    // wants it takes the server a few seconds; until then don't let anyone else pick it up.
    if (old && old.rows <= 1 && old.men.every((m) => m === this.you)) this.dropped.set(old.word, { size: this.sizes.get(old.word) ?? 0, until: this.time + 12 });
    this.dropped.delete(word);
    const there = this.balls.find((b) => b.word === word && b.state === "up"); // already carried: it only bounces, as there is just the one ball
    if (there && !this.calm) { there.squash = 0.55; there.vy = Math.min(there.vy, -170); }
    this.yours = word;
    const at = this.you.cell;
    if (at && at.tower.word !== word) this.leave(this.you, "hop");
  }
  win(word) {
    if (this.winner) return;
    this.winner = word; this.wonFor = 0; this.landed = false; this.knocked = false;
    if (this.calm) this.wonFor = WIN.toss;
  }
  sleep(on) {
    if (on === this.asleep) return;
    this.asleep = on;
    if (on) for (const t of [...this.towers]) this.disband(t);
    for (const m of this.men) if (m.state === "sleep" || m.state === "idle") { m.state = on ? "sleep" : "rise"; m.t = on ? 0 : -this.random() * 0.8; m.vx = 0; }
  }
  /** Bring the word machine on, or send it off once it has done its job. */
  crank(on) {
    if (on && !this.machine.on) for (const m of this.men) // make way
      if (m.state === "idle" && Math.abs(m.x - this.W / 2) < 90 * this.S) { m.to = clamp(this.W / 2 + (m.x < this.W / 2 ? -1 : 1) * (95 + this.random() * 160) * this.S, 16, this.W - 16); }
    if (on && !this.machine.on && !this.present()) this.machine.x = this.W + 90; // always comes from the right
    if (!on && this.machine.on) this.machine.spit = 1;
    this.machine.on = on;
  }
  present() { return this.machine.x > -80 && this.machine.x < this.W + 80; }
  people(n) { this.folk = clamp(Math.round(n), this.small ? 26 : 48, this.small ? 40 : 90); }

  // ------------------------------------------------------------ places and rows

  get ROW() { return 25 * this.S; }
  get COL() { return 17 * this.S; }
  room() { return this.small ? 3 : 5; } // places on the podium
  get podium() { return this.small ? 82 : 170; } // where it starts; left of that is the side
  placeX(i) { return i === SIDE ? this.podium * 0.46 : this.podium + ((i + 0.5) * (this.W - this.podium)) / this.room(); }
  columnX(t, c) { return (c - t.mid) * this.COL; }
  radius(word) { return Math.min(60, Math.max(20, word.length * 4.7 + 11)) * (this.small ? 0.9 : 1.12); }

  /** The words with a claim to the podium, most popular first. */
  leaders() {
    if (this.asleep) return [];
    if (this.winner) return this.words.includes(this.winner) ? [this.winner] : [];
    const up = (w) => this.towers.some((t) => t.word === w);
    // Words already up get a head start, so two close ones don't keep trading places.
    for (const [w, d] of this.dropped) if (this.time > d.until || (this.sizes.get(w) ?? 0) > d.size + 0.03) this.dropped.delete(w);
    const score = (w) => (this.dropped.has(w) ? 0 : this.shown.get(w) + (up(w) ? 0.05 : 0));
    const young = (w) => this.towers.some((t) => t.word === w && t.place !== SIDE && this.time - t.since < STAY && this.shown.get(w) > 0.07);
    const rank = (w) => score(w) + (young(w) ? 1 : 0);
    const list = this.words.filter((w) => score(w) > 0.07).sort((a, b) => rank(b) - rank(a)).slice(0, this.room());
    return list;
  }

  /** Rows in a tower that has enough votes to win. */
  get top() { return clamp(Math.floor((this.H - 88 * this.S) / this.ROW), 2, 9); }
  /** Where the bottom of a ball is when its word has enough votes. */
  get line() { return this.top * this.ROW + 9 * this.S; }
  /** How steep pyramids have to be, for the people and the room there are. More people wander in if they're needed. */
  steepness(list) {
    const rows = list.map((w) => Math.max(1, Math.round((this.shown.get(w) ?? 0) * this.top))), room = (this.W - this.podium) / this.room() / this.COL + 1;
    const need = (steep) => rows.reduce((n, h) => n + pyramid(h, steep).length, 0);
    const fits = (steep, spare = 20) => need(steep) <= this.men.length - spare && rows.every((h) => reach(h - 1, steep) * 2 + 1 <= room);
    const best = STEEP.find((s) => fits(s, s < this.steep ? 34 : 20)) ?? STEEP.at(-1), steep = this.steep = best, extra = this.small ? 10 : 20;
    this.wanted = Math.max(this.folk, Math.min(this.men.length, need(steep) + extra));
    return steep;
  }
  /** People wander in from the sides when they're needed, and run off again as soon as they aren't. */
  turnout() {
    if (this.tossed || this.landed) this.wanted = this.folk; // the show's over
    else if (this.knocked && this.winner) this.wanted = Math.max(this.folk, 8 + (this.towers.find((t) => t.word === this.winner)?.men.length ?? 0)); // the losers go first
    if (this.crowd < this.wanted) { const m = this.men[this.crowd++]; if (this.free(m)) m.x = this.random() < 0.5 ? 4 : this.W - 4; return; }
    let over = this.crowd - this.wanted;
    for (let i = this.crowd - 1; i > 1; i--) { // never you, nor whoever works the machine
      const m = this.men[i];
      if (!m.leaving) continue;
      if (over <= 0 || !this.free(m)) { m.leaving = false; if (this.free(m)) { m.to = null; m.hurry = false; } continue; }
      over--;
      if (this.calm || Math.abs(m.x - m.to) < 4) { m.leaving = false; m.to = null; m.hurry = false; this.men[i] = this.men[--this.crowd]; this.men[this.crowd] = m; }
    }
    for (let i = this.crowd - 1, n = 3; i > 1 && over > 0 && n > 0; i--) {
      const m = this.men[i];
      if (m.leaving || !this.free(m)) continue;
      m.leaving = true; m.to = m.x < this.W / 2 ? 4 : this.W - 4; m.hurry = true; over--; n--;
    }
  }

  // ------------------------------------------------------------ towers

  at(t, r, c) { return t.men.find((m) => m.cell.r === r && m.cell.c === c); }

  join(m, tower, r, c) {
    m.cell = { tower, r, c }; tower.men.push(m); m.leaving = false;
    m.state = "run"; m.t = 0;
  }
  /** The one or two people standing on this spot, outermost first; and the one or two holding it up. */
  above(t, r, c) { return [this.at(t, r + 1, c - 0.5), this.at(t, r + 1, c + 0.5)].filter(Boolean).sort((a, b) => Math.abs(b.cell.c - t.mid) - Math.abs(a.cell.c - t.mid)); }
  below(t, r, c) { return [this.at(t, r - 1, c - 0.5), this.at(t, r - 1, c + 0.5)].filter(Boolean); }
  /** Off the tower. Someone above drops into the gap, and so on up, unless it's being filled. */
  leave(m, how, filled = false) {
    const { tower, r, c } = m.cell;
    tower.men.splice(tower.men.indexOf(m), 1);
    m.cell = null;
    for (let gap = { r, c }; !filled; ) {
      const next = this.above(tower, gap.r, gap.c)[0];
      if (!next) break;
      const was = { r: next.cell.r, c: next.cell.c };
      Object.assign(next.cell, gap); gap = was;
    }
    if (m.y > 3 || how === "fall") this.jump(m, how); else this.stand(m);
  }
  jump(m, how) {
    const r = this.random;
    if (how === "fall" && !this.mayFall()) how = "hop"; // everyone else lands on their feet
    m.state = this.calm ? "idle" : how; m.t = 0;
    if (this.calm) return this.stand(m);
    const side = m.x < 40 ? 1 : m.x > this.W - 40 ? -1 : r() < 0.5 ? -1 : 1;
    if (how === "hop") { m.vx = side * (70 + r() * 70); m.vy = 90 + r() * 50; m.face = side; }
    else { m.vx = side * (40 + r() * 190); m.vy = 40 + r() * 190; m.spin = -side * (3 + r() * 8); }
  }
  /** One person falls over about every 15 seconds, whatever the reason. More than that and it stops being funny. */
  mayFall() {
    if (this.time < this.nextFall) return false;
    this.nextFall = this.time + 12 + this.random() * 6;
    return true;
  }
  disband(t, quick) {
    this.towers.splice(this.towers.indexOf(t), 1);
    for (const m of t.men.splice(0)) { m.cell = null; if (m.y > 3) this.jump(m, "hop"); else this.stand(m); }
    const b = this.balls.find((b) => b.tower === t);
    if (b) { b.tower = null; if (b.state !== "toss") { b.state = quick ? "fade" : "home"; b.t = 0; b.from = { x: b.x, y: b.y }; } }
  }

  /** Kicked off the podium: down it all comes. */
  topple(t) {
    this.towers.splice(this.towers.indexOf(t), 1);
    for (const m of t.men.splice(0)) { m.cell = null; if (m.y > 3) this.jump(m, "fall"); else this.stand(m); }
    const b = this.balls.find((b) => b.tower === t);
    if (b) { b.tower = null; if (b.state !== "toss") { b.state = this.calm ? "home" : "spill"; b.t = 0; b.from = { x: b.x, y: b.y }; b.vx = (this.random() < 0.5 ? -1 : 1) * 40; } }
  }

  manage() {
    const podium = this.leaders(), top = this.top;
    const aside = this.yours && !this.winner && !this.asleep && this.words.includes(this.yours) && !podium.includes(this.yours) ? this.yours : null;
    const list = aside ? [...podium, aside] : podium, steep = this.steepness(podium);
    if (!this.winner) for (const t of [...this.towers]) {
      if (t.place === SIDE ? !list.includes(t.word) : !podium.includes(t.word)) {
        // Nobody wants it any more, or somebody wants something else more?
        if (t.place !== SIDE && podium.length === this.room() && this.shown.get(t.word) > 0.07) this.topple(t); else this.disband(t);
      }
    }

    for (const w of list) {
      let t = this.towers.find((t) => t.word === w);
      // A place is only free once whatever stood there has cleared off.
      const taken = new Set([...this.towers.map((t) => t.place), ...this.balls.filter((b) => b.state === "home" || b.state === "spill").map((b) => b.place)]);
      const open = () => [...Array(this.room()).keys()].filter((i) => !taken.has(i));
      if (t && t.place === SIDE && w !== aside) { // yours just made the podium: carry it on
        const to = open().sort((a, b) => a - b)[0];
        if (to !== undefined) { t.place = to; t.since = this.time; }
      }
      if (!t) {
        const from = this.home(w) ?? { x: this.W / 2, y: -40 };
        const free = w === aside ? (taken.has(SIDE) ? [] : [SIDE]) : open().sort((a, b) => Math.abs(this.placeX(a) - from.x) - Math.abs(this.placeX(b) - from.x));
        if (!free.length || this.balls.some((b) => b.word === w)) continue;
        t = { word: w, place: free[0], x: this.placeX(free[0]), rows: 0, steep, reach: 0, plan: [], mid: 0, men: [], sway: 0, since: this.time, seed: this.random() * 9 };
        this.towers.push(t);
        this.balls.push({ word: w, tower: t, place: t.place, state: this.calm ? "up" : "enter", t: 0, from, x: from.x, y: from.y, vx: 0, vy: 0, r: from.r ?? this.radius(w), squash: 0, tilt: 0, fade: 1 });
      }
      const alone = t.place === SIDE && !this.winner; // even if it's earned a place but none is clear yet
      const want = this.winner === w ? top : alone ? 1 : this.shown.get(w) * top;
      const was = t.rows;
      if (Math.abs(want - t.rows) > 0.62 || !t.rows) t.rows = Math.max(1, Math.round(want));
      if (alone) t.rows = 1; // just you
      if (t.rows !== was || t.steep !== steep) { t.steep = steep; t.plan = pyramid(t.rows, steep); }
      t.reach = clamp(want - t.rows, -0.4, 0.4); // the last bit is how far the top one stretches
    }

    for (const t of this.towers) {
      if (this.winner && t.word !== this.winner) continue;
      const mine = t.word === this.yours && !this.winner;
      if (mine && this.you.cell?.tower !== t && this.free(this.you)) {
        // You stand right underneath. Whoever was there moves over when you arrive.
        const there = this.at(t, 0, 0);
        if (!there) this.join(this.you, t, 0, 0);
        else if (this.near(this.you, t.x)) { const { x } = there; this.leave(there, "hop", true); this.join(this.you, t, 0, 0); if (Math.abs(this.you.x - x) < 6) this.you.state = "hold"; }
        else { this.you.to = t.x; this.you.hurry = true; }
      }
      // Too many: whoever has nobody on their shoulders hops off first.
      const extra = t.men.filter((m) => m !== this.you && !t.plan.some((p) => p.r === m.cell.r && p.c === m.cell.c) && !this.above(t, m.cell.r, m.cell.c).length);
      for (const m of extra.slice(0, 2)) this.leave(m, "hop");
    }

    // Too few: call over the nearest, a couple at a time, from the ground up.
    for (const t of this.towers) {
      if ((this.winner && t.word !== this.winner) || t.moving) continue;
      const mine = t.word === this.yours && !this.winner;
      let calls = 2;
      for (const { r, c } of t.plan) {
        if (!calls) break;
        if (this.at(t, r, c) || (r === 0 && c === 0 && mine)) continue; // that spot is yours
        const m = this.nearest(t.x) ?? (Math.abs(c - middleOf(t.rows)) < 0.6 ? this.spare(t) : null);
        if (!m) break;
        if (this.free(m)) this.join(m, t, r, c); else this.leave(m, "hop"); // on their way
        calls--;
      }
    }
  }
  nearest(x) {
    let best = null;
    for (let i = 1; i < this.crowd; i++) { const m = this.men[i]; if (this.free(m) && (!best || Math.abs(m.x - x) < Math.abs(best.x - x))) best = m; }
    return best;
  }
  /** Someone on the flank of another pyramid, who can be missed. */
  spare(not) {
    for (const t of this.towers) if (t !== not) for (const m of t.men)
      if (m !== this.you && Math.abs(m.cell.c - middleOf(t.rows)) > 0.6 && !this.above(t, m.cell.r, m.cell.c).length) return m;
    return null;
  }
  moveMachine(dt) {
    const M = this.machine, S = this.S, mid = this.W / 2;
    M.broken = this.asleep && M.on;
    M.spit = Math.max(0, M.spit - dt * 1.4);
    const to = M.on ? mid : M.spit > 0 ? M.x : -120;
    if (this.calm) { M.x = M.on ? mid : -120; M.vx = 0; }
    else if (this.present() || M.on) {
      const want = clamp((to - M.x) * 5, -620 * S, 620 * S);
      M.vx += clamp(want - M.vx, -2400 * dt, 2400 * dt); M.x += M.vx * dt;
    }
    M.ready = M.on && Math.abs(M.x - mid) < 6;
    // One of them works the handle.
    const man = this.men[1], spot = mid + 47 * S;
    if (M.on && !M.broken && this.free(man)) {
      if (Math.abs(man.x - spot) < 4 && M.ready) { man.state = "crank"; man.t = 0; man.vx = 0; man.x = spot; man.face = -1; }
      else { man.to = spot; man.hurry = true; }
    }
    if (man.state === "crank") { if (!M.on || M.broken) this.stand(man); else M.crank += dt * 7; }
  }
  free(m) { return !m.cell && m.state === "idle"; }
  near(m, x) { return m.state === "idle" && Math.abs(m.x - x) < 20 * this.S; }

  /** One person, one ball. */
  solo(t) { return t.men.length === 1 && t.rows === 1 && !this.winner && t.men[0].state === "hold"; }
  /** Staggers about to stay under it, and every so often very nearly drops it. */
  struggle(m, t, x, dt) {
    const S = this.S, k = this.time + t.seed;
    t.slip = (t.slip ?? 2.5 + this.random() * 3) - dt; // counts down to a slip; below zero it's happening
    if (t.slip < -1.5) t.slip = 4 + this.random() * 5;
    t.sag = t.slip < 0 ? Math.sin(Math.min(1, -t.slip / 1.5) * Math.PI) ** 0.7 : 0;
    const reel = (Math.sin(k * 1.9) + Math.sin(k * 3.1 + 1) * 0.6) * 11 * S + (t.slip < 0 ? Math.sin(k * 13) * 5 * S * t.sag : 0);
    const was = m.x;
    m.x += (clamp(x + reel, 8, this.W - 8) - m.x) * Math.min(1, dt * 7);
    m.stride += (Math.abs(m.x - was) / (5 * S)) * 1.4; m.y = 0; m.vy = 0; m.load = 0;
    m.tilt = clamp(((m.x - was) / Math.max(dt, 0.001)) * 0.05, -4, 4);
  }

  /** Whoever is level at the top shares the ball. */
  under(t, n) { return n > 0 ? t.men.filter((m) => m.cell.r === n - 1 && m.state === "hold") : []; }
  middle(t, n) { const u = this.under(t, n); return u.length ? u.reduce((x, m) => x + this.columnX(t, m.cell.c), 0) / u.length : 0; }
  /** How many rows are properly in place under the ball. */
  support(t) {
    const mid = middleOf(t.rows);
    let n = 0;
    while (t.men.some((m) => m.cell.r === n && m.state === "hold" && Math.abs(m.cell.c - mid) < 1.1)) n++;
    return n;
  }

  // ------------------------------------------------------------ moving

  walk(m, x, speed, dt) {
    const d = x - m.x, want = clamp(d * 6, -speed, speed);
    m.vx += clamp(want - m.vx, -900 * dt, 900 * dt);
    if (Math.abs(d) < 1.5 && Math.abs(m.vx) < 30) { m.vx = 0; m.x = x; return true; }
    m.x += m.vx * dt; m.stride += Math.abs(m.vx) * dt / (8.5 * this.S);
    if (Math.abs(m.vx) > 8) m.face = Math.sign(m.vx);
    return Math.abs(d) < 2.5;
  }

  moveMan(m, dt) {
    const S = this.S, r = this.random;
    m.t += dt;
    if (m.cell) {
      const { tower: t, r: row, c } = m.cell, y = row * this.ROW;
      const x = t.x + this.columnX(t, c);
      if (this.calm) { m.x = clamp(x, 4, this.W - 4); m.y = y; m.state = "hold"; return; }
      if (m.state === "run") {
        if (this.walk(m, x, m === this.you ? 330 * S : 250 * S, dt)) { m.vx = 0; m.state = row === 0 ? "hold" : "ready"; m.t = 0; }
      } else if (m.state === "ready") {
        const under = this.below(t, row, c), planned = t.plan.filter((p) => p.r === row - 1 && Math.abs(p.c - c) === 0.5).length;
        if (row === 0) m.state = "hold";
        else if (under.length && under.length >= planned && under.every((u) => u.state === "hold" && Math.abs(u.y - (row - 1) * this.ROW) < 4)) { m.state = "climb"; m.t = 0; }
      } else if (m.state === "climb") {
        m.y += 105 * S * dt; m.x += (x + this.lean(t, m.y) - m.x) * Math.min(1, dt * 12);
        if (m.y >= y) { m.y = y; m.vy = 0; m.state = "hold"; m.t = 0; }
      } else if (this.solo(t)) this.struggle(m, t, x, dt);
      else { // hold: settle into place, dropping if the row below went away
        m.vy += ((y - m.y) * 260 - m.vy * 24) * dt; m.y = Math.max(0, m.y + m.vy * dt);
        m.x += (x + this.lean(t, m.y) - m.x) * Math.min(1, dt * (t.moving ? 40 : 14));
        m.load = t.men.reduce((n, o) => n + (o.cell.r > row && Math.abs(o.cell.c - c) <= (o.cell.r - row) / 2 ? 0.4 : 0), 0);
        m.up = [-0.5, 0.5].map((side) => ["hold", "climb"].includes(this.at(t, row + 1, c + side)?.state)); // whose feet to hold
      }
      m.x = clamp(m.x, 4, this.W - 4);
      return;
    }
    switch (m.state) {
      case "idle":
        if (this.asleep && m.t > 0.2) { m.state = "sleep"; m.t = 0; break; }
        if (m.to !== null && m.hurry) { this.walk(m, m.to, (m.leaving ? 430 : 330) * S, dt); break; }
        if (m.to !== null) {
          if (this.walk(m, m.to, (m.brisk ? 105 : 44) * S * m.build, dt)) { m.to = null; this.occupy(m); }
          else if (!this.calm && this.time >= this.nextFall && r() < dt * 0.3 && this.mayFall()) { m.vy = 60; m.spin = -m.face * 5; m.state = "fall"; m.t = 0; m.vx = m.face * 90; m.y = 1; } // over his own feet
          break;
        }
        m.vx = 0;
        if (m.wait > 0.4 && m.t > 0.3 && this.crowded(m)) m.wait = this.random() * 0.4;
        if ((m.wait -= dt) < 0) { m.act = "stand"; m.to = this.elbowRoom(m); m.brisk = r() < 0.15; }
        break;
      case "hop": case "fall":
        m.vy -= 720 * dt; m.x = clamp(m.x + m.vx * dt, 10, this.W - 10); m.y += m.vy * dt;
        if (m.state === "fall") m.rot += m.spin * dt;
        if (m.y <= 0) {
          m.y = 0;
          if (m.state === "fall" && m.vy < -170) { m.vy *= -0.32; m.vx *= 0.55; m.spin *= 0.5; break; }
          m.down = Math.sign(m.spin || 1); m.vx = m.vy = 0; m.t = 0;
          m.state = m.state === "fall" ? "down" : "land"; m.rot = 0;
        }
        break;
      case "land": if (m.t > 0.16) this.stand(m); break;
      case "down": if (m.t > 0.5 + (m.id % 7) * 0.09) { m.state = this.asleep ? "sleep" : "rise"; m.t = 0; } break;
      case "rise": if (m.t > 0.4) this.stand(m); break;
      case "cheer": if (m.t > m.wait && m.y < 2 * S) this.stand(m); break;
      case "sleep": if (!this.asleep) { m.state = "rise"; m.t = -r() * 0.6; } break;
    }
    m.x = clamp(m.x, 4, this.W - 4);
    if (m.state === "cheer") { const hop = (m.t * 2.1 + m.seed) % 1; m.y = this.calm ? 0 : Math.max(0, 4 * hop * (1 - hop)) * (9 + (m.id % 5) * 3) * S; }
  }
  /** Finds something to do for a while. */
  occupy(m) {
    const r = this.random, near = this.men.find((o, i) => i < this.crowd && o !== m && o.state === "idle" && o.to === null && Math.abs(o.x - m.x) < 34 * this.S);
    const lead = this.towers.filter((t) => t.rows > 2).sort((a, b) => b.rows - a.rows)[0];
    m.t = 0; m.wait = 1.5 + r() * 5; m.act = "stand";
    if (m === this.you) return;
    if (lead && r() < 0.4) { m.act = r() < 0.6 ? "point" : "cheeron"; m.face = Math.sign(lead.x - m.x) || 1; m.wait = 2 + r() * 3; }
    else if (near && r() < 0.6) { m.act = near.act = "chat"; m.face = Math.sign(near.x - m.x) || 1; near.face = -m.face; m.wait = near.wait = 3 + r() * 4; }
    else { const all = ["stretch", "sit", "dance", "hips", "phone", "squat", "scratch", "wave", "stand", "stand"]; m.act = all[Math.floor(r() * all.length)]; if (m.act === "sit") m.wait += 4; }
  }
  crowded(m) {
    if (this.towers.some((t) => Math.abs(t.x - m.x) < this.COL * (this.solo(t) ? 3.4 : reach(t.rows - 1, t.steep) + 1.1))) return true; // give them room
    for (let k = 0; k < this.crowd; k++) { const o = this.men[k]; if (o.id < m.id && o.state === "idle" && Math.abs(o.x - m.x) < 9 * this.S) return true; }
    return false;
  }
  /** Somewhere nearby with nobody already standing there, and clear of the machine. */
  elbowRoom(m) {
    let best = m.x, most = -1;
    for (let i = 0; i < 6; i++) {
      const x = clamp(m.x + (this.random() - 0.5) * 420 * this.S, 16, this.W - 16);
      let gap = 60;
      for (let k = 0; k < this.crowd; k++) { const o = this.men[k]; if (o !== m) gap = Math.min(gap, Math.abs((o.to ?? o.x) - x)); }
      if (this.machine.on && Math.abs(x - this.W / 2) < 80 * this.S) gap = 0;
      if (this.towers.some((t) => Math.abs(t.x - x) < Math.max(this.solo(t) ? 3.6 : 0, reach(t.rows - 1, t.steep) + 1.7) * this.COL)) gap *= 0.1; // not in front of a tower
      if (m === this.you && this.sign && Math.abs(x - this.sign.x) < this.sign.half + 26 * this.S) gap *= 0.05; // "you" is written where the sign is
      if (gap > most) { most = gap; best = x; }
    }
    return best;
  }
  stand(m) { m.state = "idle"; m.t = 0; m.y = 0; m.vy = 0; m.rot = 0; m.to = null; m.hurry = false; m.act = "stand"; m.wait = 0.4 + this.random() * 3; }
  /** Towers sway, more the higher you are. */
  lean(t, y) { return this.calm ? 0 : t.sway * (y / 100) ** 1.6; }

  moveBall(b, dt) {
    const home = b.state === "home" ? this.home(b.word) : null, r = this.radius(b.word);
    b.t += dt;
    const arc = (to, secs, height) => {
      const k = Math.min(1, b.t / secs), e = ease(k), x = b.x;
      b.x = b.from.x + (to.x - b.from.x) * e; b.y = b.from.y + (to.y - b.from.y) * e + Math.sin(Math.PI * k) * height;
      b.tilt = clamp((b.x - x) * 0.03, -0.3, 0.3);
      return k === 1;
    };
    b.r += ((home?.r ?? r) - b.r) * Math.min(1, dt * (home ? 12 : 6));
    if (b.state === "enter") { if (arc({ x: b.tower.x, y: r }, 0.5, 70)) { b.state = "up"; b.vy = -160; b.squash = 0.5; } }
    else if (b.state === "home") { if (!home || arc(home, 0.45, 50)) b.state = "gone"; }
    else if (b.state === "spill") { // bounces about, then goes home
      b.vy -= 900 * dt; b.y += b.vy * dt; b.x = clamp(b.x + b.vx * dt, r, this.W - r); b.tilt += (b.vx * dt) / r;
      if (b.y < r) { b.squash = Math.min(0.5, -b.vy / 700); b.y = r; b.vy *= -0.45; }
      b.squash *= Math.exp(-dt * 7);
      if (b.t > 0.8) { b.state = "home"; b.t = 0; b.from = { x: b.x, y: b.y }; }
    }
    else if (b.state === "fade") { b.fade = 1 - b.t / 0.3; if (b.t > 0.3) b.state = "gone"; }
    else if (b.state === "toss") {
      const g = this.goal() ?? { x: this.W / 2, y: this.H };
      arc(g, WIN.land - WIN.toss, 46); // and is swallowed
      b.squash = 0;
    } else {
      const n = b.tower ? this.support(b.tower) : 0, rest = (n ? n * this.ROW + 9 * this.S + (this.solo(b.tower) ? (1 - (b.tower.sag ?? 0) * 12) * this.S : n === b.tower.rows ? b.tower.reach * this.ROW : 0) : 0) + r;
      if (this.calm) { b.y = rest; b.x = b.tower?.x ?? b.x; return; }
      b.vy += (n ? (rest - b.y) * 170 - b.vy * 15 : -900) * dt; b.vy = clamp(b.vy, -700, 500); b.y += b.vy * dt;
      if (b.y < r) { if (b.vy < -60) b.squash = Math.min(0.6, -b.vy / 700); b.y = r; b.vy *= -0.35; if (Math.abs(b.vy) < 40) b.vy = 0; }
      const solo = b.tower && this.solo(b.tower) ? b.tower : null;
      const x = solo ? solo.men[0].x : b.tower ? b.tower.x + this.lean(b.tower, b.y) + this.middle(b.tower, n) : b.x, was = b.x;
      b.x += (x - b.x) * Math.min(1, dt * (b.tower?.moving ? 30 : solo ? 5 : 12)); // a lone ball rolls about on top b.tilt += ((b.x - was) * 0.1 - b.tilt) * Math.min(1, dt * 8);
      b.squash *= Math.exp(-dt * 7);
    }
  }

  finish(dt) {
    if (!this.winner) return;
    this.wonFor += dt;
    if (!this.knocked && this.wonFor >= WIN.knock) {
      this.knocked = true; // the others lose their grip
      for (const t of [...this.towers]) if (t.word !== this.winner) {
        const ball = this.balls.find((b) => b.tower === t);
        for (const m of t.men.splice(0)) { m.cell = null; this.jump(m, "fall"); }
        this.towers.splice(this.towers.indexOf(t), 1);
        if (ball) { ball.tower = null; ball.state = "up"; ball.vy = 0; }
      }
    }
    if (!this.tossed && this.wonFor >= WIN.toss) {
      this.tossed = true; this.heard("cheer");
      let b = this.balls.find((b) => b.word === this.winner);
      if (!b) { const from = this.home(this.winner) ?? { x: this.W / 2, y: 0 }; this.balls.push((b = { word: this.winner, place: -1, x: from.x, y: from.y, vy: 0, r: this.radius(this.winner), squash: 0, tilt: 0, fade: 1 })); }
      b.state = "toss"; b.t = 0; b.from = { x: b.x, y: b.y }; b.tower = null; b.fade = 1;
      for (const m of this.men.slice(0, this.crowd)) if (this.free(m) && !m.leaving) { m.state = "cheer"; m.t = 0; m.wait = 0.9 + this.random() * 0.9; }
    }
    if (!this.landed && this.wonFor >= WIN.land) {
      this.landed = true;
      const t = this.towers.find((t) => t.word === this.winner);
      if (t) this.disband(t);
      this.balls = this.balls.filter((b) => b.word !== this.winner);
      for (const b of this.balls) if (b.state !== "fade") { b.state = "fade"; b.t = 0; }
    }
  }

  update(dt) {
    dt = clamp(dt, 0, 0.05);
    this.time += dt;
    if (!this.winner) this.tossed = false;
    for (const w of this.words) {
      const goal = w === this.winner ? 1 : this.sizes.get(w) ?? 0, now = this.shown.get(w);
      this.shown.set(w, this.calm ? goal : now + (goal - now) * Math.min(1, dt * (this.winner ? 5 : 1.1)));
    }
    this.finish(dt);
    if (!this.landed && !this.tossed) this.manage();
    this.turnout();
    for (const t of this.towers) { // only ever moves when you carry your word onto the podium
      const mid = middleOf(t.rows); t.mid = this.calm ? mid : t.mid + (mid - t.mid) * Math.min(1, dt * 5);
      const d = this.placeX(t.place) - t.x, go = clamp(d * 5, -210 * this.S, 210 * this.S);
      t.moving = !this.calm && Math.abs(d) > 2 ? Math.sign(d) : 0;
      t.x = t.moving ? t.x + go * dt : this.placeX(t.place);
      if (t.moving) for (const m of t.men) if (m.state === "hold") { m.stride += Math.abs(go) * dt / (8.5 * this.S); m.face = t.moving; }
    }
    for (const t of this.towers) t.sway = (Math.sin(this.time * 1.3 + t.seed) + Math.sin(this.time * 2.1 + t.seed * 2) * 0.5) * (1.5 + t.rows * 0.32) * this.S;
    if (this.you.cell || this.you.to === null || !this.yours) { if (this.you.hurry && !this.you.cell) this.you.to = null; this.you.hurry = false; }
    if (!this.machine.on && this.men[1].hurry) { this.men[1].hurry = false; this.men[1].to = null; }
    this.moveMachine(dt);
    this.men.forEach((m, i) => { if (i < this.crowd || m.cell || m.state !== "idle") this.moveMan(m, dt); }); // the rest are at home
    for (const b of this.balls) this.moveBall(b, dt);
    this.balls = this.balls.filter((b) => b.state !== "gone");
  }

  /** Words that are off the word bank right now. */
  away() { return new Set(this.balls.filter((b) => b.state !== "fade" || this.winner).map((b) => b.word)); }

  /** Everything that must be true at every instant. Returns what isn't. */
  problems() {
    const bad = [];
    const say = (ok, what) => { if (!ok) bad.push(what); };
    for (const m of this.men) {
      say([m.x, m.y, m.vx, m.vy, m.rot, m.stride].every(Number.isFinite), `man ${m.id} has a bad number (${m.state})`);
      say(m.x >= 0 && m.x <= this.W && m.y >= -1 && m.y < this.H + 200, `man ${m.id} is off stage at ${m.x | 0},${m.y | 0} (${m.state})`);
      if (m.cell) {
        say(this.towers.includes(m.cell.tower), `man ${m.id} belongs to a tower that is gone`);
        say(m.cell.tower.men.includes(m), `man ${m.id} isn't on his tower's list`);
        say(["run", "ready", "climb", "hold"].includes(m.state), `man ${m.id} is on a tower but ${m.state}`);
      } else say(!["run", "ready", "climb", "hold"].includes(m.state), `man ${m.id} is ${m.state} with no tower`);
      if (m.state === "idle") say(m.y === 0, `man ${m.id} is idle in mid-air`);
    }
    const M = this.machine;
    say([M.x, M.vx, M.crank].every(Number.isFinite), "the machine has a bad number");
    say(this.men.filter((m) => m.state === "crank").length <= 1, "too many people on the handle");
    const places = new Set();
    for (const t of this.towers) {
      say(!places.has(t.place), `two towers in place ${t.place}`); places.add(t.place);
      const cells = t.men.map((m) => `${m.cell.r},${m.cell.c}`);
      say(new Set(cells).size === cells.length, `two people in one spot under ${t.word}`);
      say(this.balls.filter((b) => b.tower === t).length === (this.tossed && t.word === this.winner ? 0 : 1), `${t.word} should have one ball`);
      say(this.words.includes(t.word), `tower for a word that isn't an option: ${t.word}`);
    }
    for (const b of this.balls) say([b.x, b.y, b.vy, b.r].every(Number.isFinite) && b.r > 0, `ball ${b.word} has a bad number`);
    say(this.towers.filter((t) => t.place !== SIDE).length <= this.room(), "too many on the podium");
    for (const t of this.towers) if (t.place === SIDE && !this.winner) say(t.men.every((m) => m === this.you || m.cell.r === 0), `strangers helping off the podium with ${t.word}`);
    const live = this.balls.filter((b) => b.state !== "fade").map((b) => b.word);
    say(new Set(live).size === live.length, `a word has two balls: ${live}`);
    if (this.you.cell && !this.winner) say(this.you.cell.tower.word === this.yours, `you're carrying ${this.you.cell.tower.word}, not ${this.yours}`);
    return bad;
  }
}
