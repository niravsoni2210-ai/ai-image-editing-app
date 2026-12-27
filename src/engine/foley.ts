/** More sound effects, all worked out from scratch on the phone. Each maker is asked for one moment after another. */
type Tools = { rate: number; noise: () => number; sine: (hz: number, slot?: number) => number; low: (v: number, hz: number, slot?: number) => number; band: (v: number, lo: number, hi: number, slot?: number) => number };
type Make = (t: number, p: number, k: Tools) => number; // t = seconds from the start, p = 0 to 1 over the whole sound
export type SoundGroup = 'Move' | 'Hit' | 'Funny' | 'Signal' | 'Place';
export interface Foley { id: string; name: string; sec: number; group: SoundGroup; make: Make }
const T = 2 * Math.PI, fall = (t: number, k: number) => (t < 0 ? 0 : Math.exp(-t * k)), hump = (p: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, p))) ** 2, sq = (v: number) => Math.tanh(v * 6), rand = (n: number) => { const v = Math.sin(n * 127.1 + 3.7) * 43758.5453; return v - Math.floor(v); };
/** Repeats something at given moments. */
const at = (t: number, when: number[], f: (a: number, i: number) => number) => when.reduce((s, w, i) => (t >= w ? s + f(t - w, i) : s), 0);
const claps = Array.from({ length: 90 }, (_, i) => rand(i) * 2.6), keysT = [0, 0.13, 0.22, 0.38, 0.47, 0.6, 0.78, 0.86, 1.02, 1.16, 1.24, 1.42], steps = [0.05, 0.55, 1.05, 1.55], spits = Array.from({ length: 46 }, (_, i) => rand(i + 200) * 2.9);
const ring = (t: number, hz: number[], k: number) => hz.reduce((s, f, i) => s + Math.sin(T * f * t) / (i + 1), 0) * fall(t, k), chirp = (a: number, i: number) => (a > 0.16 ? 0 : Math.sin(T * (2600 + 500 * rand(i)) * a + 5 * Math.sin(T * 24 * a)) * hump(a / 0.16));
export const FOLEY: Foley[] = [
  { id: 'swish', name: 'Quick swish', sec: 0.28, group: 'Move', make: (_t, p, k) => k.band(k.noise(), 900 + 5200 * p, 2600 + 7000 * p) * hump(p) * 2.6 },
  { id: 'deep', name: 'Deep whoosh', sec: 1.1, group: 'Move', make: (_t, p, k) => k.band(k.noise(), 70, 260 + 900 * hump(p)) * hump(p) * 3.4 },
  { id: 'zip', name: 'Zip', sec: 0.4, group: 'Move', make: (t, p, k) => k.band(k.noise(), 1800 + 2600 * p, 7000) * (0.35 + 0.65 * Math.abs(Math.sin(T * (45 + 70 * p) * t))) * (1 - p * 0.4) * 1.8 },
  { id: 'rewind', name: 'Rewind', sec: 0.9, group: 'Move', make: (t, p, k) => (k.sine(500 + 1500 * Math.abs(Math.sin(T * 7 * t)) + 900 * p) * 0.35 + k.band(k.noise(), 1500, 5000) * 0.5) * (1 - p * 0.3) },
  { id: 'suck', name: 'Pull back', sec: 1.2, group: 'Move', make: (_t, p, k) => k.band(k.noise(), 2500, 9000) * p ** 4 * 2.4 },
  { id: 'kick', name: 'Drum', sec: 0.45, group: 'Hit', make: (t, _p, k) => Math.tanh(k.sine(46 + 150 * fall(t, 32)) * fall(t, 8) * 1.7) },
  { id: 'snare', name: 'Snare', sec: 0.35, group: 'Hit', make: (t, _p, k) => k.band(k.noise(), 900, 8000) * fall(t, 15) * 1.3 + k.sine(190) * fall(t, 24) * 0.7 },
  { id: 'crash', name: 'Cymbal', sec: 2.2, group: 'Hit', make: (t, _p, k) => k.band(k.noise(), 3500, 13000) * fall(t, 2.1) * 1.7 },
  { id: 'clap', name: 'Clap', sec: 0.35, group: 'Hit', make: (t, _p, k) => k.band(k.noise(), 800, 3200) * at(t, [0, 0.011, 0.024], (a, i) => fall(a, i === 2 ? 17 : 190)) * 1.5 },
  { id: 'thud', name: 'Thud', sec: 0.5, group: 'Hit', make: (t, _p, k) => k.sine(58 + 40 * fall(t, 30)) * fall(t, 11) + k.low(k.noise(), 420) * fall(t, 28) * 1.4 },
  { id: 'reveal', name: 'Big reveal', sec: 2.6, group: 'Hit', make: (t, _p, k) => Math.tanh((k.sine(41, 1) + k.sine(61.5, 2) * 0.6 + k.sine(82.3, 3) * 0.5) * fall(t, 1.5) * 1.5 + k.low(k.noise(), 240) * fall(t, 5) * 1.6) },
  { id: 'boing', name: 'Boing', sec: 0.9, group: 'Funny', make: (t, _p, k) => k.sine(170 + 150 * Math.sin(T * (11 - 5 * t) * t) * fall(t, 1.5)) * fall(t, 3.4) },
  { id: 'joke', name: 'Joke drums', sec: 1.7, group: 'Funny', make: (t, _p, k) => at(t, [0, 0.2], (a) => Math.sin(T * (150 + 90 * fall(a, 40)) * a) * fall(a, 16)) + k.band(k.noise(), 900, 7000) * at(t, [0, 0.2], (a) => fall(a, 26)) * 0.7 + k.band(k.noise(), 4200, 12000, 1) * (t > 0.46 ? fall(t - 0.46, 3.4) : 0) * 1.5 },
  { id: 'fail', name: 'Sad trombone', sec: 2.4, group: 'Funny', make: (t, _p, k) => { const i = t < 0.42 ? 0 : t < 0.84 ? 1 : t < 1.26 ? 2 : 3, a = t - i * 0.42, f = [294, 277, 262, 247][i] * (i === 3 ? 1 - 0.05 * a + 0.018 * Math.sin(T * 6 * a) : 1), v = k.sine(f); return k.low(sq(v), 1100) * Math.min(1, a * 28) * (i === 3 ? 1 - Math.max(0, a - 0.6) / 0.6 : a > 0.36 ? 0.25 : 1) * 0.75; } },
  { id: 'slip', name: 'Slide whistle', sec: 0.8, group: 'Funny', make: (t, p, k) => k.sine(1500 - 1050 * p + 18 * Math.sin(T * 9 * t)) * Math.min(1, t * 40) * (p > 0.85 ? (1 - p) / 0.15 : 1) * 0.6 },
  { id: 'scratch', name: 'Record scratch', sec: 0.7, group: 'Funny', make: (t, p, k) => { const v = Math.sin(T * 3.1 * t); return (k.band(k.noise(), 500 + 2400 * Math.abs(v), 1400 + 5200 * Math.abs(v)) * 1.5 + k.sine(260 + 900 * Math.abs(v)) * 0.25) * Math.abs(v) ** 0.6 * (1 - p * 0.35); } },
  { id: 'laser', name: 'Laser', sec: 0.4, group: 'Funny', make: (t, _p, k) => sq(k.sine(300 + 2300 * fall(t, 11))) * fall(t, 7) * 0.45 },
  { id: 'level', name: 'Level up', sec: 0.9, group: 'Signal', make: (t) => at(t, [0, 0.09, 0.18, 0.27, 0.36], (a, i) => sq(Math.sin(T * [392, 523, 659, 784, 1047][i] * a)) * fall(a, i === 4 ? 6 : 20) * 0.26) },
  { id: 'over', name: 'Game over', sec: 1.3, group: 'Signal', make: (t) => at(t, [0, 0.22, 0.44, 0.7], (a, i) => sq(Math.sin(T * [523, 415, 330, 262][i] * a)) * fall(a, i === 3 ? 4 : 12) * 0.27) },
  { id: 'note', name: 'Message', sec: 0.6, group: 'Signal', make: (t) => at(t, [0, 0.12], (a, i) => ring(a, [[880, 1760], [1175, 2350]][i], 9) * 0.45) },
  { id: 'bell', name: 'Bell', sec: 2.6, group: 'Signal', make: (t) => (Math.sin(T * 520 * t) + 0.6 * Math.sin(T * 1040.7 * t) + 0.5 * Math.sin(T * 1560.4 * t) + 0.35 * Math.sin(T * 2182 * t)) * fall(t, 1.9) * 0.42 },
  { id: 'phone', name: 'Phone ring', sec: 1.6, group: 'Signal', make: (t) => (t % 0.8 < 0.55 ? (Math.sin(T * 1050 * t) + Math.sin(T * 1320 * t)) * (0.5 + 0.5 * Math.sign(Math.sin(T * 20 * t))) * 0.4 : 0) },
  { id: 'alarm', name: 'Alarm', sec: 1.5, group: 'Signal', make: (t, _p, k) => sq(k.sine(t % 0.5 < 0.25 ? 880 : 660)) * 0.32 },
  { id: 'typing', name: 'Typing', sec: 1.55, group: 'Signal', make: (t, _p, k) => k.band(k.noise(), 1400, 6500) * at(t, keysT, (a, i) => fall(a, 150) * (0.7 + 0.5 * rand(i)) + (a > 0.045 ? fall(a - 0.045, 220) * 0.4 : 0)) * 1.7 },
  { id: 'applause', name: 'Applause', sec: 3, group: 'Place', make: (t, p, k) => k.band(k.noise(), 700, 4200) * (at(t, claps, (a) => (a < 0.05 ? fall(a, 85) : 0)) * 0.75 + 0.12) * Math.min(1, t * 3) * (p > 0.7 ? (1 - p) / 0.3 : 1) * 1.7 },
  { id: 'rain', name: 'Rain', sec: 4, group: 'Place', make: (t, p, k) => (k.band(k.noise(), 900, 9000) * 0.55 + (Math.abs(k.noise()) > 0.9965 ? k.noise() * 0.9 : 0)) * Math.min(1, t * 3, (1 - p) * 8) },
  { id: 'wind', name: 'Wind', sec: 4, group: 'Place', make: (t, p, k) => { const g = 0.5 + 0.3 * Math.sin(T * 0.31 * t) + 0.2 * Math.sin(T * 0.83 * t + 1); return k.band(k.noise(), 160, 320 + 700 * g) * g * Math.min(1, t * 2, (1 - p) * 6) * 3; } },
  { id: 'waves', name: 'Sea waves', sec: 5, group: 'Place', make: (_t, p, k) => { const g = hump(p * 1.02) ** 0.8; return k.band(k.noise(), 220, 600 + 4200 * g) * g * 1.7; } },
  { id: 'birds', name: 'Birds', sec: 2.8, group: 'Place', make: (t) => at(t, [0.1, 0.32, 0.5, 1.2, 1.38, 1.56, 2.2, 2.42], (a, i) => chirp(a, i)) * 0.5 },
  { id: 'fire', name: 'Fire', sec: 3, group: 'Place', make: (t, p, k) => (k.low(k.noise(), 260) * 1.5 + k.band(k.noise(), 1200, 7000) * at(t, spits, (a, i) => (a < 0.03 ? fall(a, 190) * (0.5 + rand(i)) : 0)) * 1.8) * Math.min(1, t * 4, (1 - p) * 8) },
  { id: 'steps', name: 'Footsteps', sec: 2, group: 'Place', make: (t, _p, k) => k.low(k.noise(), 700) * at(t, steps, (a) => fall(a, 34) + (a > 0.09 ? fall(a - 0.09, 48) * 0.5 : 0)) * 3 + at(t, steps, (a) => Math.sin(T * 74 * a) * fall(a, 30)) * 0.6 },
];
/** One channel of a sound, at an even loudness and without a click at either end. Steady tones sound louder than short knocks, so they are held back. */
export function makeFoley(f: Foley, rate: number): Float32Array {
  const n = Math.round(f.sec * rate), o = new Float32Array(n), ph: number[] = [], lp: number[] = []; let seed = 11; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; }, one = (v: number, hz: number, i: number) => (lp[i] = (lp[i] || 0) + (v - (lp[i] || 0)) * (1 - Math.exp(-T * Math.min(hz, rate * 0.45) / rate)));
  const k: Tools = { rate, noise, sine: (hz, s = 0) => { ph[s] = (ph[s] || 0) + hz / rate; return Math.sin(T * ph[s]); }, low: (v, hz, s = 0) => one(one(v, hz, s * 2), hz, s * 2 + 1), band: (v, lo, hi, s = 0) => { const a = one(one(v, hi, 40 + s * 4), hi, 41 + s * 4); return a - one(a, lo, 42 + s * 4); } };
  for (let i = 0; i < n; i++) o[i] = f.make(i / rate, i / n, k); let top = 0, all = 0; for (const v of o) { top = Math.max(top, Math.abs(v)); all += v * v; } const g = top ? Math.min(0.8 / top, 0.24 / Math.sqrt(all / n)) : 0; for (let i = 0; i < n; i++) o[i] *= g * Math.min(1, i / 48, (n - i) / 400); return o;
}
