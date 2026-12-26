import { MathUtils } from 'three';

// Between the two places, the shop under Fuji and the ledge over Yosemite: it's evening in both, so going from
// one page to the other is a flight between them, in three parts. The view lifts off the street into the
// clouds, a gust going by with the petals; up there, with nothing else in sight, the sky draws out into streaks
// and one becomes the other (streakBlur.js); then, once they're all but gone, it comes down on Half Dome, and
// the kitsune with it. Going home is the same way back. So the two are never drawn at once but for their skies.
const SECONDS = 5.6;
const CLIMB = 0.37; // the share of it spent going up, and coming down
const RUSH = 0.18; // and the streaks reach this far either side of the middle
const RISE = 0.60; // radians up from the street, clear of its poles
const LIFT = 10; // and how far, over the wires
const DROP = 0.23; // and down onto the valley, whose sky was photographed no higher
const FLIGHT = 7; // screens a second, flat out
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const { clamp, smoothstep } = MathUtils;

export function createJourney() {
  let at = 0; // 0 at the shop, 1 on the ledge
  let flown = 0; // screens gone by on the flight between them: up towards Yosemite, down towards Japan
  let blown = 0; // seconds of wind the gusts have added
  const view = { home: 1, away: 0, guest: 0, rise: 0, lift: 0, drop: 0, sink: 0, streaks: 0, flown: 0, moving: false, blown: 0 };
  const see = () => {
    const up = ease(clamp(at / CLIMB, 0, 1));
    const down = ease(clamp((at - 1 + CLIMB) / CLIMB, 0, 1));
    view.away = smoothstep(at, 0.45, 0.55); // how much of the sky is the other's
    view.home = view.away < 1 ? 1 : 0;
    view.guest = smoothstep(down, 0.32, 0.94); // the kitsune, coming up into view
    view.rise = RISE * up;
    view.lift = LIFT * up ** 2;
    view.drop = DROP * (1 - down);
    view.sink = (1 - down) ** 2; // of the screen's height, how far below his place he still is
    view.streaks = 1 - smoothstep(Math.abs(at - 0.5), 0.04, RUSH);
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
      const reach = still ? 1 : seconds / SECONDS;
      at = at < goal ? Math.min(goal, at + reach) : Math.max(goal, at - reach);
      if (at > 0 && at < 1) blown += seconds * 3 * Math.sin(Math.PI * at);
      flown += (goal > 0 ? 1 : -1) * seconds * FLIGHT * view.streaks ** 2;
      return see();
    },
  };
}
