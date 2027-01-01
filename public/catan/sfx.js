// Tiny synthesised sound kit (no audio files). Starts on the first user gesture.
let ctx = null; let noiseBuf = null;
let muted = false; try { muted = localStorage.getItem('catan-mute') === '1'; } catch { /* ignore */ }
const ac = () => {
  if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); const n = ctx.sampleRate; noiseBuf = ctx.createBuffer(1, n, n); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
};
const out = (c, g) => { g.connect(c.destination); };

function tone(freq, dur, { type = 'sine', vol = 0.2, at = 0, slide = 0, attack = 0.005 } = {}) {
  if (muted) return; const c = ac(); const t = c.currentTime + at;
  const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); out(c, g); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, { vol = 0.2, at = 0, freq = 2000, q = 1, type = 'bandpass' } = {}) {
  if (muted) return; const c = ac(); const t = c.currentTime + at;
  const s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); out(c, g); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}

export const sfx = {
  unlock() { try { ac(); } catch { /* ignore */ } },
  get muted() { return muted; },
  setMuted(m) { muted = m; try { localStorage.setItem('catan-mute', m ? '1' : '0'); } catch { /* ignore */ } },
  click() { tone(900, 0.05, { type: 'triangle', vol: 0.08 }); },
  place() { tone(150, 0.16, { vol: 0.35, slide: -80 }); noise(0.07, { vol: 0.25, freq: 900, q: 0.8 }); },
  road() { tone(210, 0.1, { vol: 0.28, slide: -90 }); noise(0.05, { vol: 0.2, freq: 1400, q: 1 }); },
  dice() { for (let i = 0; i < 16; i++) { const t = i * 0.075 + Math.random() * 0.03; noise(0.05, { at: t, vol: 0.22 * (1 - i / 22), freq: 1200 + Math.random() * 2200, q: 2 }); tone(300 + Math.random() * 300, 0.04, { at: t, type: 'square', vol: 0.03 }); } },
  gain() { [660, 880, 1175].forEach((f, i) => tone(f, 0.3, { at: i * 0.07, type: 'triangle', vol: 0.12 })); },
  robber() { tone(110, 0.6, { type: 'sawtooth', vol: 0.18, slide: -50 }); noise(0.5, { vol: 0.12, freq: 300, q: 0.5 }); },
  card() { noise(0.09, { vol: 0.2, freq: 3800, q: 0.7, type: 'highpass' }); tone(520, 0.05, { type: 'triangle', vol: 0.06 }); },
  bad() { tone(140, 0.18, { type: 'square', vol: 0.09 }); tone(110, 0.22, { type: 'square', vol: 0.09, at: 0.1 }); },
  turn() { tone(523, 0.18, { type: 'sine', vol: 0.14 }); tone(784, 0.3, { type: 'sine', vol: 0.14, at: 0.12 }); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => { tone(f, 0.6, { type: 'triangle', vol: 0.16, at: i * 0.12 }); tone(f / 2, 0.6, { vol: 0.1, at: i * 0.12 }); }); },
};
