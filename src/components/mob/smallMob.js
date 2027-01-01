// A handful of the people from Large Language Mob, on its card (cards/largeLanguageMob.jsx): they
// stand on the card's bottom edge, climb on each other to lift a word, and throw it off over the
// card's top. The people are the game's own (mob-sim.js, mob-draw.js), drawn in white
// straight on the glass.
import { createPen } from './mob-draw.js';
import { MobSim, WIN } from './mob-sim.js';

const WORDS = ['bees', 'soup', 'wolves', 'geese', 'taxes', 'ghosts', 'gravy', 'Dracula', 'moist', 'lonely'];
const SCALE = 0.8; // of the people
const ROWS = 3; // high enough
const PEOPLE = 12; // at most
const LIFT = 6; // seconds for the word that wins to get there
const FONT = '"Patrick Hand", "Comic Sans MS", cursive';
const LETTERS = 16; // px
const INK = '#ffffff';
const YOU = '#b9c4ff'; // the game's blue, on dark
const SUNK = 2; // px the ground is below the card's edge: the edge is the ground, and the pen's line stays out of sight
const GAP = '#010203'; // stands for paper: wherever the pen fills with it, the card shows through

const size = (word) => word.length * 3.5 + 11; // a ball's radius

/** `card` holds the canvas and the place to stand (.mob-stage). Returns a stop. */
export function startSmallMob(card) {
  const canvas = card.querySelector('.mob-canvas');
  const stage = card.querySelector('.mob-stage');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const x = canvas.getContext('2d');
  const fill = x.fill.bind(x);
  x.fill = () => {
    if (x.fillStyle !== GAP) return fill();
    x.globalCompositeOperation = 'destination-out';
    fill();
    x.globalCompositeOperation = 'source-over';
    return undefined;
  };
  const pen = createPen(canvas);

  const sim = new MobSim({
    calm: calm.matches,
    home: () => null,
    goal: () => ({ x: stage.offsetWidth / 2, y: canvas.offsetHeight + 40 }), // out of sight
  });
  // A smaller place than the game has: two towers, three people high, and few others about.
  let wanted = PEOPLE;
  Object.defineProperties(sim, {
    top: { value: ROWS },
    podium: { value: 0 },
    wanted: { get: () => wanted, set: (n) => { wanted = Math.min(n, PEOPLE); } },
  });
  sim.room = () => 2;
  sim.radius = size;
  sim.home = (word) => { // up from under the card's edge
    const tower = sim.towers.find((t) => t.word === word);
    return { x: tower?.x ?? sim.W * (word === sim.yours ? 0.3 : 0.7), y: -40, r: size(word) };
  };
  sim.crowd = sim.folk = PEOPLE;

  let since = 0, rival = '', last = '';
  function deal() {
    const [first, second] = WORDS.filter((word) => word !== last).sort(() => Math.random() - 0.5);
    rival = second;
    sim.setWords([first, second]);
    sim.pick(first); // the blue one's word wins
    since = 0;
  }
  function play(dt) {
    since += dt;
    const { yours, winner } = sim;
    if (!winner) {
      const done = Math.min(1, since / LIFT);
      sim.setSizes(new Map([[yours, done], [rival, Math.min(0.62, done * 0.9)]]));
      const tower = sim.towers.find((t) => t.word === yours);
      if (!calm.matches && done === 1 && since > LIFT + 1 && tower?.rows === ROWS && sim.support(tower) >= ROWS) sim.win(yours);
    } else if (sim.wonFor > WIN.done) {
      last = winner;
      deal();
    }
  }

  function letter(b) {
    x.save();
    x.translate(b.x, canvas.offsetHeight + SUNK - b.y);
    x.rotate(b.tilt);
    x.globalAlpha = Math.max(0, b.fade);
    x.fillStyle = b.word === sim.yours ? YOU : INK;
    x.font = `${(LETTERS * Math.min(1, b.r / size(b.word))).toFixed(1)}px ${FONT}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(b.word, 0, 0);
    x.restore();
  }

  let stale = true, frame = 0, before = 0;
  function measure() {
    stale = false;
    const width = canvas.offsetWidth, height = canvas.offsetHeight;
    sim.resize(stage.offsetWidth, height, true);
    sim.S = SCALE;
    pen.resize(width, height, height + SUNK, { ink: INK, blue: YOU, paper: GAP, soft: 'transparent', no: INK });
    x.translate(stage.offsetLeft, 0);
  }
  function tick(now) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - before) / 1000, 0.05);
    before = now;
    if (stale) measure();
    play(dt);
    sim.update(dt);
    x.clearRect(-stage.offsetLeft, 0, canvas.offsetWidth, canvas.offsetHeight);
    pen.draw(sim, now);
    sim.balls.forEach(letter);
  }

  measure();
  deal();
  document.fonts.load(`${LETTERS}px ${FONT}`).catch(() => {});
  const onCalm = () => { sim.calm = calm.matches; };
  calm.addEventListener('change', onCalm);
  const sizes = new ResizeObserver(() => { stale = true; });
  sizes.observe(card);
  sizes.observe(stage);
  // Only while it's on screen.
  const watch = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (entry.isIntersecting) { before = performance.now(); frame = requestAnimationFrame(tick); }
  });
  watch.observe(card);
  return () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
    sizes.disconnect();
    calm.removeEventListener('change', onCalm);
    delete x.fill;
  };
}
