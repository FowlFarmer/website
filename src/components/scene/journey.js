import { MathUtils } from 'three';

// Between the two places, the shop under Fuji and the ledge over Yosemite: it's evening in both, so going from
// one page to the other is one look up and down again. The view lifts off the street into the clouds, a gust
// goes by with the petals, and up there, with nothing else in sight, one sky becomes the other; then it comes
// down on Half Dome, and the kitsune with it. Going home is the same way back. So the two are never drawn at
// once but for their skies.
const SECONDS = 1.55;
const RISE = 0.60; // radians up from the street, clear of its poles
const LIFT = 10; // and how far, over the wires
const DROP = 0.23; // and down onto the valley, whose sky was photographed no higher
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const { clamp, smoothstep } = MathUtils;

export function createJourney() {
  let at = 0; // 0 at the shop, 1 on the ledge
  let blown = 0; // seconds of wind the gusts have added
  const view = { home: 1, away: 0, guest: 0, rise: 0, lift: 0, drop: 0, sink: 0, moving: false, blown: 0 };
  const see = () => {
    const p = ease(at);
    view.away = smoothstep(p, 0.38, 0.62); // how much of the sky is the other's
    view.home = view.away < 1 ? 1 : 0;
    view.guest = smoothstep(p, 0.66, 0.97); // the kitsune, coming up into view
    view.rise = RISE * clamp(p * 2, 0, 1);
    view.lift = LIFT * clamp(p * 2, 0, 1) ** 2;
    view.drop = DROP * (1 - clamp(p * 2 - 1, 0, 1));
    view.sink = (1 - clamp(p * 2 - 1, 0, 1)) ** 2; // of the screen's height, how far below his place he still is
    view.moving = at > 0 && at < 1;
    view.blown = blown;
    return view;
  };
  return {
    view,
    set: (to) => { at = to; return see(); },
    // `ready`: whether there's anywhere to come down; until there is, it waits among the clouds.
    step: (seconds, away, ready, still) => {
      const goal = away ? (ready ? 1 : 0.5) : 0;
      const reach = still ? 1 : seconds / SECONDS;
      at = at < goal ? Math.min(goal, at + reach) : Math.max(goal, at - reach);
      if (at > 0 && at < 1) blown += seconds * 4.5 * Math.sin(Math.PI * at);
      return see();
    },
  };
}
