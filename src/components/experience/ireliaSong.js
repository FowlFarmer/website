import { onSoundChange, soundOn } from '../soundSetting.js';
import { MOBILE_SCENE_QUERY } from './experienceStage.js';

// Nyan Cat, round and round while Irelia's photos are open (Quests.jsx). It follows the site's sound
// switch, except on phones: they have no switch, and there a tap on her is asking for it.
const SONG_URL = '/sounds/nyancat.mp3';
const VOLUME = 0.35;

// Started straight from the click that opens them: Safari only lets sound begin there. Returns the stop.
export function playIreliaSong() {
  const song = new Audio(SONG_URL);
  song.loop = true;
  song.volume = VOLUME;
  const phone = window.matchMedia(MOBILE_SCENE_QUERY).matches;
  const follow = () => {
    // (Refused, or stopped before it had loaded: the photos do without.)
    if (phone || soundOn()) song.play().catch(() => {});
    else song.pause();
  };
  const unfollow = onSoundChange(follow);
  follow();
  return () => {
    unfollow();
    song.pause();
    song.removeAttribute('src'); // and stops downloading it
    song.load();
  };
}
