// From the game (humanityGPT web/mob-draw.js), unchanged: copy it again to update.
// Draws the mob in ink. Lines are redrawn a few times a second with a slightly different wobble,
// like a flip book. All positions come from mob-sim.js; nothing here decides anything.

const HAND = '"Patrick Hand", "Comic Sans MS", cursive';

export function createPen(canvas) {
  const x = canvas.getContext("2d");
  let ink = "#111", blue = "#1f3bff", paper = "#fff", soft = "#777", no = "#d3261b", boil = 0, floor = 0, tall = 0, still = false;
  // Cheap repeatable noise: same input, same wobble, until the page is "redrawn".
  const wob = (seed, size) => (still ? 0 : Math.sin((seed + boil * 5.3) * 12.9898) * size);

  /** The canvas runs past the stage, up over the story and down over the bank, so balls can fly there. */
  let sharp = 2; // canvas pixels per screen pixel, at most
  function resize(w, h, floorAt, colours = { ink, blue, paper, soft, no }) {
    const d = Math.min(sharp, devicePixelRatio || 1);
    canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
    x.setTransform(d, 0, 0, d, 0, 0);
    ({ ink, blue, paper, soft, no } = colours); floor = floorAt; tall = h;
  }

  // ------------------------------------------------------------ people (y runs up here)

  /** Two equal bones from a to b, bending to one side. */
  function limb(ax, ay, bx, by, bone, bend, seed) {
    let dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 0.01;
    const far = bone * 1.98;
    if (d > far) { dx *= far / d; dy *= far / d; d = far; }
    const out = Math.sqrt(Math.max(0, bone * bone - (d * d) / 4)) * bend;
    x.moveTo(ax, -ay);
    x.lineTo(ax + dx / 2 - (dy / d) * out + wob(seed, 0.35), -(ay + dy / 2 + (dx / d) * out + wob(seed + 1, 0.35)));
    x.lineTo(ax + dx + wob(seed + 2, 0.35), -(ay + dy + wob(seed + 3, 0.35)));
  }

  function man(m, sim, now) {
    // On a tower everyone has to be about the same height; elsewhere they needn't be.
    m.tall = (m.tall ?? m.build) + ((m.cell && m.state !== "run" ? 1 : m.build) - (m.tall ?? m.build)) * 0.12;
    const S = sim.S * m.tall, s = m.seed, f = m.face, t = now / 1000, mine = m === sim.you;
    let hip = 13.7, lean = 0, bob = 0;
    // Hands and feet: [x, y] left and right, and which way elbows and knees bend.
    let hands = [[-5, 13.5], [5, 13.5]], feet = [[-3, 0], [3, 0]], elbow = [1, -1], knee = [-1, 1], head = 0;

    x.save();
    x.translate(m.x, floor - m.y);
    x.scale(S, S);
    x.strokeStyle = x.fillStyle = mine ? blue : ink;
    x.lineWidth = mine ? 2.3 : 1.75; x.lineCap = x.lineJoin = "round";

    const speed = Math.abs(m.vx) / sim.S, moving = (m.state === "run" || m.state === "idle") && speed > 6;
    if (moving) {
      const reach = Math.min(8.5, 3.5 + speed / 40), lift = Math.min(6.5, 1.5 + speed / 45), p = m.stride;
      feet = [p, p + Math.PI].map((a) => [Math.cos(a) * reach * f, Math.max(0, -Math.sin(a)) * lift]);
      hands = [p + Math.PI, p].map((a) => [Math.cos(a) * reach * 0.8 * f, 15 + Math.abs(Math.cos(a)) * (speed > 120 ? 3 : 0.5)]);
      hip = 12.2 + Math.abs(Math.sin(p)) * 1.5; lean = f * Math.min(4.5, speed / 60);
      knee = [f, f]; elbow = [-f, -f];
    } else if (m.state === "hold") {
      const tw = m.cell?.tower, top = m.load === 0 && (!tw || m.cell.r === tw.rows - 1), spare = m.load === 0 && !top, reach = top && m.cell ? m.cell.tower.reach * 25 : 0;
      // The more on your shoulders, the lower you sink and the more you shake.
      const strain = Math.min(1, m.load / 5), shake = still ? 0 : Math.sin(t * 34 + s) * 0.55 * strain;
      hip = 13 - strain * 2.6 + shake * 0.5 + (reach < 0 ? reach * 0.8 : Math.min(2.5, reach * 0.4));
      const up = top ? 35 + reach : 27.5, high = m.cell?.r > 0; // off the ground: a foot on each of two shoulders
      hands = [[-4.8 + shake, up], [4.8 + shake, up]]; elbow = [-1, 1];
      feet = [[-3.6, reach > 3 ? 1.5 : 0], [3.6, reach > 3 ? 1.5 : 0]]; knee = [-1, 1];
      if (high) feet = [[-5.2, -3], [5.2, -3]];
      const push = Math.max(0, tw?.reach ?? 0) * 17; // the last bit of the way: those just below press the top one up by the ankles
      if (high && top) { x.translate(0, -push); hands = hands.map(([hx, hy]) => [hx, hy - push]); }
      if (m.load && m.up) hands = m.up.map((on, i) => { const d = i ? 1 : -1; return on ? [d * 6 + shake, 25.5 + (m.cell.r === tw.rows - 2 ? push : 0)] : [d * 9.5, 17 + (still ? 0 : Math.sin(t * 2 + s) * 1.2)]; }); // an ankle in each hand, or an arm out
      head = shake;
      if (spare) { // top of a shorter column, nothing to hold: arms out for balance, or waving it on
        const w = still ? 0 : Math.sin(t * 2.3 + s) * 2.2;
        if (m.id % 3) { hands = [[-10, 22 + w], [10, 22 - w]]; elbow = [-0.35, 0.35]; } else { hands = [[-5, 14], [7.5, 31 + w]]; elbow = [1, 1]; }
      }
      if (m.cell?.tower.moving && m.cell.r === 0) { // carrying it somewhere
        const p = m.stride; feet = [p, p + Math.PI].map((a) => [Math.cos(a) * 6.5 * f, Math.max(0, -Math.sin(a)) * 4.5]); knee = [f, f]; hip = 12.4 + Math.abs(Math.sin(p)); lean = f * 1.5;
      }
      if (tw && sim.solo(tw)) { // all by yourself, and it's much too heavy
        const sag = tw.sag ?? 0, w = t * 11 + s, p = m.stride;
        hip = 10.6 - sag * 3.8 + Math.sin(w) * 0.5; lean = (m.tilt ?? 0) * 0.8;
        // knees knocking in and out, feet never still
        knee = [-0.35 + Math.sin(w) * 1.0, 0.35 + Math.sin(w + 0.9) * 1.0];
        feet = [[-5.4 + Math.cos(p) * 2.6, Math.max(0, Math.sin(p)) * 2.6], [5.4 - Math.cos(p) * 2.6, Math.max(0, -Math.sin(p)) * 2.6]];
        const top = 34 - sag * 12.5; hands = [[-7.5 - lean * 0.4 + Math.sin(w * 1.7) * 0.7, top + 1.6 + Math.sin(w * 1.3) * 0.9], [7.5 - lean * 0.4 + Math.sin(w * 1.9) * 0.7, top + 1.6 - Math.sin(w * 1.3) * 0.9]];
        elbow = [-1, 1]; head = -lean * 0.5 + Math.sin(w * 0.8) * 0.5;
        if (!still) for (let i = 0; i < 3; i++) { // sweat
          const k = (t * 1.25 + i / 3 + s) % 1, side = i % 2 ? 1 : -1;
          x.globalAlpha = 1 - k; x.beginPath(); x.ellipse(side * (8 + k * 13), -(hip + 13 + Math.sin(k * 2.6) * 9 - k * 6), 0.9, 1.7, side * 0.6, 0, 7); x.fill(); x.globalAlpha = 1;
        }
      }
    } else if (m.state === "climb") {
      const p = m.y / (7 * sim.S);
      hands = [[-3.6, 30 + Math.sin(p) * 4], [3.6, 30 - Math.sin(p) * 4]]; elbow = [-1, 1];
      feet = [[-3.4, 2.5 - Math.sin(p) * 3], [3.4, 2.5 + Math.sin(p) * 3]]; knee = [-1, 1];
    } else if (m.state === "ready") {
      hands = [[f * 4, 27], [f * 7, 25]]; elbow = [f, f]; bob = Math.sin(t * 8 + s) * 0.6;
    } else if (m.state === "crank") {
      const a = -sim.machine.crank, hx = -13 + Math.cos(a) * 5, hy = 19 + Math.sin(a) * 5;
      hands = [[hx, hy], [hx + 1, hy]]; elbow = [1, 1]; lean = -3 + Math.cos(a) * 1.5; hip = 12 + Math.sin(a);
      feet = [[-5, 0], [4, 0]]; knee = [-1, -1];
    } else if (m.state === "cheer") {
      const w = Math.sin(t * 13 + s) * 3;
      hands = [[-7 + w, 33], [7 + w, 33]]; elbow = [-1, 1];
      if (m.y > 3) { feet = [[-5, 3], [5, 2]]; knee = [-1, 1]; } else hip = 11.5;
    } else if (m.state === "hop") {
      const up = m.vy > 0; hands = up ? [[-8, 27], [8, 27]] : [[-9, 23], [9, 23]]; feet = [[-4.5, up ? 0 : 3], [4.5, up ? 3 : 2]]; knee = [-1, 1];
    } else if (m.state === "land") { hip = 8; hands = [[-8, 11], [8, 11]]; knee = [-1, 1]; }
    else if (m.state === "fall") {
      x.translate(0, -15); x.rotate(m.rot); x.translate(0, 15);
      const w = t * 16 + s; hands = [[-9, 24 + Math.sin(w) * 6], [9, 24 + Math.cos(w) * 6]]; feet = [[-6, 2 + Math.cos(w) * 3], [6, 2 + Math.sin(w) * 3]]; knee = [-1, 1];
    } else if (m.state === "down" || m.state === "sleep" || (m.state === "rise" && m.t < 0)) {
      const side = m.id % 2 ? 1 : -1, breath = m.state === "sleep" && !still ? Math.sin(t * 1.7 + s) * 0.5 : 0;
      x.translate(side * 15, -3 - breath); x.rotate((-side * Math.PI) / 2);
      if (m.state === "sleep") { feet = [[side * 3, 3], [side * 1, 1]]; knee = [side, side]; hands = [[side * 3, 25], [side * 2, 14]]; }
      else { hands = [[-7, 28], [7, 26]]; feet = [[-4, 0], [4, 1]]; }
    } else if (m.state === "rise") {
      const k = Math.min(1, m.t / 0.4), side = m.id % 2 ? 1 : -1;
      x.translate(side * 15 * (1 - k), -3 * (1 - k)); x.rotate(((-side * Math.PI) / 2) * (1 - k)); hip = 8 + 5 * k; knee = [-1, 1];
    } else { // standing about
      const b = still ? 0 : Math.sin(t * 1.8 + s);
      bob = b * 0.35; head = Math.sin(t * 0.7 + s * 3) > 0.6 ? f * 1.3 : 0;
      hands = [[-4.6, 13 + b * 0.4], [4.6, 13 + b * 0.4]];
      const a = still && m.act !== "sit" ? "stand" : m.act, q = Math.min(1, m.t / 0.3); // ease into it
      if (a === "stretch") { const up = Math.sin(Math.min(1, m.t / 1.6) * Math.PI); hands = [[-3 - 3 * (1 - up), 14 + 20 * up], [3 + 3 * (1 - up), 14 + 20 * up]]; lean = Math.sin(t * 1.6 + s) * 2.6 * up; }
      else if (a === "sit") { hip = 13.7 - 10.4 * q; feet = [[f * 8 * q - 2 * (1 - q), 0], [f * 11 * q + 2 * (1 - q), 0]]; knee = [f, f]; hands = [[-f * 4.5, 1 + 12 * (1 - q)], [f * 6, 6 + 7 * (1 - q)]]; elbow = [f * 0.6, -f * 0.6]; lean = -f * 1.6 * q; }
      else if (a === "dance") { const w = t * 6.5 + s; hip = 12.6 + Math.sin(w * 2) * 0.8; lean = Math.sin(w) * 2.2; hands = [[-6.5, 22 + Math.sin(w) * 8], [6.5, 22 - Math.sin(w) * 8]]; feet = [[-4 + Math.max(0, Math.sin(w)) * 2, Math.max(0, Math.sin(w)) * 3], [4 - Math.max(0, -Math.sin(w)) * 2, Math.max(0, -Math.sin(w)) * 3]]; }
      else if (a === "hips") { hands = [[-2.6, 14], [2.6, 14]]; elbow = [-1.5, 1.5]; }
      else if (a === "phone") { hands = [[f * 4.6, 19.5], [f * 5.4, 18.6]]; elbow = [-f, -f]; head = f * 1.8; }
      else if (a === "squat") { hip = 9.8 + Math.cos(t * 3.4 + s) * 3.6; hands = [[-2, hip + 9], [f * 9, hip + 9]]; knee = [-1, 1]; }
      else if (a === "scratch") { hands[1] = [f * 3.4 + Math.sin(t * 17) * 0.8, 30.5]; elbow[1] = f * 1.4; head = f * 0.8; }
      else if (a === "wave") { hands[1] = [f * 6 + Math.sin(t * 9) * 2.6, 32]; elbow[1] = f; }
      else if (a === "point") { hands[1] = [f * 11.5, 26.5 + Math.sin(t * 5) * 0.6]; elbow[1] = f * 0.2; head = f * 1.2; }
      else if (a === "cheeron") { const h = Math.abs(Math.sin(t * 5 + s)); hands = [[-6, 27 + h * 6], [6, 27 + h * 6]]; elbow = [-1, 1]; bob = h * 1.2; }
      else if (a === "chat") { const talk = Math.sin(t * 0.9 + (f > 0 ? 0 : Math.PI)) > 0; head = f * 0.9; if (talk) { hands[1] = [f * 6.5, 19 + Math.sin(t * 7 + s) * 3.2]; elbow[1] = f * 0.8; } }
    }

    if (m.grip) { const at = m.grip * 6; hands = [[m.pole - 0.4 - lean, 13 + at], [m.pole + 0.4 - lean, 18.5 + at]]; elbow = [-1, -1]; } // both hands on a pole
    const chest = hip + 10 + bob;
    x.beginPath();
    x.moveTo(0, -hip); x.quadraticCurveTo(lean * 0.3 + wob(s, 0.4), -(hip + 5), lean, -chest);
    limb(0, hip, feet[0][0], feet[0][1], 7, knee[0], s + 1); limb(0, hip, feet[1][0], feet[1][1], 7, knee[1], s + 5);
    limb(lean, chest - 1, hands[0][0] + lean, hands[0][1], 6.2, elbow[0], s + 9); limb(lean, chest - 1, hands[1][0] + lean, hands[1][1], 6.2, elbow[1], s + 13);
    x.stroke();
    const hx = lean * 1.3 + head, hy = -(chest + 5.4);
    x.beginPath();
    x.ellipse(hx + wob(s + 17, 0.2), hy, 4.2 + wob(s + 18, 0.15), 4.4 + wob(s + 19, 0.15), 0, 0, 7);
    x.fillStyle = mine ? blue : paper; x.fill(); x.stroke();
    if (!(m.state === "hold" && m.load)) dress(m, hx, hy, f, t);
    if (m.state === "idle" && m.act === "phone" && !moving) { x.beginPath(); x.rect(f * 4.4, -22, 2.4, 3.8); x.fillStyle = ink; x.fill(); }
    x.restore();

    if (m.state === "sleep" && m.id % 5 === 0) {
      const k = (t * 0.45 + s) % 1;
      x.globalAlpha = Math.sin(Math.PI * k); x.fillStyle = ink; x.font = `${12 + k * 8}px ${HAND}`;
      x.fillText("z", m.x + 6 + Math.sin(k * 7) * 4, floor - 14 - k * 30); x.globalAlpha = 1;
    }
  }

  /** Five looks: plain, top hat, cap, ponytail and party hat. */
  function dress(m, hx, hy, f, t) {
    if (m.id === 0) return;
    const L = (...p) => { x.beginPath(); x.moveTo(hx + p[0], hy + p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(hx + p[i], hy + p[i + 1]); };
    x.fillStyle = ink;
    switch ((m.id * 3) % 5) {
      case 1: L(-6.2, -3.4, 6.2, -3.4); x.stroke(); L(-3.8, -3.6, -3.6, -10.5, 3.6, -10.5, 3.8, -3.6); x.fill(); x.stroke(); break;
      case 2: x.beginPath(); x.arc(hx, hy - 1.6, 4.3, Math.PI, 0); x.fill(); L(f * 3, -1.7, f * 8, -1.2); x.stroke(); break;
      case 3: x.beginPath(); x.moveTo(hx - f * 3.6, hy - 2); x.quadraticCurveTo(hx - f * 9, hy - 3 + Math.sin(t * 5 + m.seed) * 0.8, hx - f * 8.4 - m.vx * 0.02, hy + 5); x.stroke(); break;
      case 4: L(-4.4, -3.2, 4.4, -3.2, 0, -11.5); x.closePath(); x.fillStyle = paper; x.fill(); x.stroke(); break;
    }
  }

  // ------------------------------------------------------------ things

  /** `x`-ed out: yours, and about to be put down. */
  function ball(b, mine, out) {
    const N = 40, seed = b.word.length * 7 + b.word.charCodeAt(0);
    x.save();
    x.translate(b.x, floor - b.y); x.rotate(b.tilt); x.scale(1 + b.squash * 0.35, 1 - b.squash * 0.35);
    x.globalAlpha = Math.max(0, b.fade);
    x.beginPath();
    for (let i = 0; i <= N; i++) {
      const a = (i % N) / N * Math.PI * 2, r = b.r + Math.sin(a * 3 + seed) * 0.9 + (still ? 0 : Math.sin(a * 5 + boil * 2.1 + seed) * 0.4);
      i ? x.lineTo(Math.cos(a) * r, Math.sin(a) * r) : x.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    x.closePath(); x.fillStyle = out ? no : paper; x.fill();
    x.strokeStyle = out ? no : mine ? blue : ink; x.lineWidth = 2.4; x.lineJoin = "round"; x.stroke();
    if (out) {
      const q = b.r * 0.36, j = (n) => wob(seed + n, 0.8);
      x.rotate(-b.tilt); x.strokeStyle = paper; x.lineWidth = Math.max(3.2, b.r * 0.13); x.lineCap = "round";
      x.beginPath(); x.moveTo(-q + j(1), -q + j(2)); x.lineTo(q + j(3), q + j(4)); x.moveTo(q + j(5), -q + j(6)); x.lineTo(-q + j(7), q + j(8)); x.stroke();
      return x.restore();
    }
    x.beginPath(); x.arc(0, 0, b.r - 4.5, 0.25, 1.15); x.lineWidth = 1.5; x.stroke(); // a bit of roundness
    x.restore();
  }

  function machine(sim, now) {
    const M = sim.machine, S = sim.S, t = now / 1000;
    if (!sim.present()) return;
    const busy = sim.men[1].state === "crank" && !still, jolt = busy ? Math.sin(t * 31) * 0.9 : 0, pop = M.spit * 5;
    x.save();
    x.translate(M.x, floor); x.scale(S, S); x.strokeStyle = x.fillStyle = ink; x.lineWidth = 2.4; x.lineCap = x.lineJoin = "round";
    for (const w of [-22, 22]) { // wheels, turning as it rolls
      x.beginPath(); x.arc(w, -7, 7, 0, 7); const a = M.x / 7;
      x.moveTo(w - Math.cos(a) * 7, -7 - Math.sin(a) * 7); x.lineTo(w + Math.cos(a) * 7, -7 + Math.sin(a) * 7); x.stroke();
    }
    x.translate(jolt * 0.6, jolt - pop); x.rotate(M.broken ? 0.06 : jolt * 0.006);
    x.fillStyle = paper;
    x.beginPath(); x.moveTo(-34, -14); x.lineTo(-35, -56); x.lineTo(33, -57); x.lineTo(34, -14); x.closePath(); x.fill(); x.stroke();
    x.beginPath(); x.moveTo(-10, -57); x.lineTo(-21, -77 - pop); x.lineTo(20, -78 - pop); x.lineTo(9, -57); x.fill(); x.stroke(); // hopper
    x.beginPath(); x.moveTo(-22, -24); x.lineTo(18, -24); x.stroke(); // slot
    const a = -M.crank; // handle
    x.beginPath(); x.moveTo(34, -19); x.lineTo(34 + Math.cos(a) * 7, -19 - Math.sin(a) * 7); x.stroke();
    x.fillStyle = ink; x.font = `19px ${HAND}`; x.textAlign = "center"; x.fillText(M.broken ? "OOPS" : "WORDS", -1, -33);
    x.restore();
    if (M.broken) for (let i = 0; i < 4; i++) {
      const k = still ? i / 4 : (t * 0.35 + i / 4) % 1;
      x.globalAlpha = (1 - k) * 0.8; x.strokeStyle = ink; x.lineWidth = 2;
      x.beginPath(); x.arc(M.x + Math.sin(k * 6 + i) * 9, floor - 82 * S - k * 80 * S, (4 + k * 13) * S, 0.4, 6.2); x.stroke(); x.globalAlpha = 1;
    }
  }

  function wavy(y, W, dash) {
    x.beginPath();
    for (let i = 0; i <= W + 20; i += 20) { const v = y + Math.sin(i * 0.37) * 0.9 + wob(i * 0.11, 0.35); i ? x.lineTo(i, v) : x.moveTo(i, v); }
    x.setLineDash(dash ?? []); x.stroke(); x.setLineDash([]);
  }

  /** `under(x, tools)` draws whatever stands behind the balls, in canvas coordinates. */
  /** `amid(tools)`: something of the mob's, in front of whoever is standing about. */
  function draw(sim, now, under, amid) {
    boil = Math.floor(now / 130) % 97; still = sim.calm;
    x.clearRect(0, 0, sim.W, tall);
    x.strokeStyle = ink; x.lineWidth = 2; x.lineCap = "round"; wavy(floor + 1, sim.W);
    if (sim.words.length && !sim.asleep) {
      x.strokeStyle = soft; x.lineWidth = 1.8; wavy(floor - sim.line, sim.W, [7, 9]); // high enough
    }
    const shown = sim.men.filter((m, i) => i < sim.crowd || m.cell);
    for (const m of shown) if (m !== sim.you && !m.cell && m.state !== "crank") man(m, sim, now);
    amid?.({ x, man: (m) => man(m, sim, now), floor, ink, paper, wob, now });
    machine(sim, now);
    for (const m of shown) if (m.state === "crank") man(m, sim, now);
    for (const m of shown) if (m !== sim.you && m.cell) man(m, sim, now);
    man(sim.you, sim, now);
    under?.(x, { ink, blue, paper, wob, still });
    for (const b of sim.balls) ball(b, b.word === sim.yours, b.word === sim.crossed);
    if (!sim.yours && sim.words.length && !sim.asleep && !sim.winner && sim.you.state === "idle") {
      const b = still ? 0 : Math.sin(now / 300) * 2;
      x.fillStyle = blue; x.font = `18px ${HAND}`; x.textAlign = "center";
      x.fillText("you", Math.min(sim.W - 16, Math.max(16, sim.you.x)), floor - 44 * sim.S + b);
    }
  }
  /** How far up and down from the ground this frame's drawing reaches, generously, so the canvas is never too small for it. */
  function extent(sim) {
    let top = 135 * sim.S, low = 0; // a person with a sign held high, or the word machine
    for (const m of sim.men) if (m.y > 0) top = Math.max(top, m.y + 62 * sim.S);
    for (const b of sim.balls) { top = Math.max(top, b.y + b.r * 1.45 + 6); low = Math.min(low, b.y - b.r * 1.45 - 6); }
    return { top, low };
  }
  return { resize, draw, extent, soften: () => { sharp = 1.5; } };
}
