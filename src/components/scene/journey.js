import { MathUtils } from 'three';

// Between the two places, the shop under Fuji and the ledge over Yosemite: it's evening in both, so going from
// one page to the other is a flight between them, all one motion. The view lifts off the street into the
// clouds, a gust going by with the petals; as it nears the top, with nothing else in sight, the sky draws out
// into streaks and one becomes the other (streakBlur.js); and as they draw in it's already coming down on Half
// Dome, and the kitsune with it. It never stops on the way: it turns from up to down behind the streaks. Going
// home is the same way back. So the two are never drawn at once but for their skies.
const SECONDS = 4.5; // at the speed it comes down
const CLIMB = 1.5; // it goes up this many times as fast
const RUSH = 0.145; // the share of it the streaks reach either side of the middle, coming down
const RISE = 0.60; // radians up from the street, clear of its poles
const LIFT = 10; // and how far, over the wires
const DROP = 0.23; // and down onto the valley, whose sky was photographed no higher
const FLIGHT = 7; // screens a second, flat out
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const { clamp, smoothstep } = MathUtils;

export function createJourney() {
  let at = 0; // 0 at the shop, 1 on the ledge
  let flown = 0; // screens gone by on the flight between them: up towards Yosemite, down towards Japan
  let bound = 0; // which way it's going, 1 for the ledge, -1 for the shop, turning about smoothly
  let blown = 0; // seconds of wind the gusts have added
  const view = { home: 1, away: 0, guest: 0, rise: 0, lift: 0, drop: 0, sink: 0, streaks: 0, flown: 0, moving: false, blown: 0 };
  const see = () => {
    const up = ease(clamp(at * 2, 0, 1));
    const down = ease(clamp(at * 2 - 1, 0, 1));
    view.away = smoothstep(at, 0.46, 0.54); // how much of the sky is the other's
    view.home = view.away < 1 ? 1 : 0;
    view.guest = smoothstep(down, 0.38, 0.94); // the kitsune, coming up into view, never amid the streaks
    view.rise = RISE * up;
    view.lift = LIFT * up ** 2;
    view.drop = DROP * (1 - down);
    view.sink = (1 - down) ** 2; // of the screen's height, how far below his place he still is
    // (Going up it's quicker past them, so they reach further, to draw out in the time they draw in.)
    const wide = 1 + (CLIMB - 1) * (at < 0.5 ? 1 + bound : 1 - bound) / 2;
    view.streaks = 1 - smoothstep(Math.abs(at - 0.5), 0.03 * wide, RUSH * wide);
    view.flown = flown;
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
      const way = goal > at || (goal === 0.5 && at === 0.5) ? 1 : goal < at ? -1 : Math.sign(goal - 0.5);
      bound += (way - bound) * Math.min(1, seconds * 6);
      const climbing = way > 0 ? at < 0.5 : at > 0.5;
      const reach = still ? 1 : (seconds / SECONDS) * (climbing ? CLIMB : 1);
      at = at < goal ? Math.min(goal, at + reach) : Math.max(goal, at - reach);
      if (at > 0 && at < 1) blown += seconds * 3 * Math.sin(Math.PI * at);
      flown += way * seconds * FLIGHT * view.streaks ** 2;
      return see();
    },
  };
}
