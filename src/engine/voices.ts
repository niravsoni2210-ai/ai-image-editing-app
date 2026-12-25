import type { Word } from './ai'; import { pitchOf } from './pitch';
const N = 512, BANDS = 26, COEF = 13;
/** Sizes of the frequencies in one 512-sample stretch, in place. */
function fft(re: Float64Array, im: Float64Array) { for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let n = 2; n <= N; n <<= 1) { const a = -2 * Math.PI / n, h = n >> 1; for (let k = 0; k < h; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); for (let i = k; i < N; i += n) { const j = i + h, r = re[j] * c - im[j] * s, m = re[j] * s + im[j] * c; re[j] = re[i] - r; im[j] = im[i] - m; re[i] += r; im[i] += m; } } } }
const mel = (f: number) => 2595 * Math.log10(1 + f / 700), hz = (m: number) => 700 * (10 ** (m / 2595) - 1);
/** What a voice sounds like in a few numbers: its usual tone colour, how much that moves, and how deep it is. Null when there is too little speech. */
export function voicePrint(x: Float32Array, rate = 16000): number[] | null {
  const hop = N >> 1, frames: [number, number[]][] = [], lo = mel(100), step = (mel(Math.min(7000, rate / 2)) - lo) / (BANDS + 1), edge = Array.from({ length: BANDS + 2 }, (_, i) => hz(lo + i * step) / rate * N);
  for (let a = 0; a + N <= x.length; a += hop) { const re = new Float64Array(N), im = new Float64Array(N); let e = 0; for (let i = 0; i < N; i++) { const v = x[a + i]; e += v * v; re[i] = (v - 0.95 * (x[a + i - 1] || 0)) * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (N - 1))); } if (e < 1e-6) continue; fft(re, im);
    const b = Array.from({ length: BANDS }, (_, k) => { let s = 0; for (let f = Math.ceil(edge[k]); f < edge[k + 2]; f++) s += (re[f] ** 2 + im[f] ** 2) * (f < edge[k + 1] ? (f - edge[k]) / (edge[k + 1] - edge[k]) : (edge[k + 2] - f) / (edge[k + 2] - edge[k + 1])); return Math.log(s + 1e-9); });
    frames.push([e, Array.from({ length: COEF }, (_, c) => b.reduce((s, v, k) => s + v * Math.cos(Math.PI * (c + 1) * (k + 0.5) / BANDS), 0) / BANDS)]); }
  if (frames.length < 12) return null; const cut = frames.map((f) => f[0]).sort((a, b) => a - b)[Math.floor(frames.length * 0.4)], loud = frames.filter((f) => f[0] >= cut).map((f) => f[1]); // the louder part, so pauses and room noise count less
  const mean = Array.from({ length: COEF }, (_, c) => loud.reduce((s, f) => s + f[c], 0) / loud.length), move = mean.map((m, c) => Math.sqrt(loud.reduce((s, f) => s + (f[c] - m) ** 2, 0) / loud.length)), deep = pitchOf(x, rate); return [...[...mean, ...move].map((v, k) => v * Math.sqrt(k % COEF + 1)), deep ? Math.log2(deep) * 2.5 : 0]; // the finer numbers vary less, so they get more say
}
/** Somebody heard earlier in the same recording. sec = how much of their speech the print was made from. */
export interface Known { who: string; print: number[]; sec: number }
const OTHER = (sec: number) => 1.4 + 5 / sec, KEEP = 40; // in tests with real sentences the same voice was about 0.7 apart, and up to 2.3 when only a few seconds were heard; two voices were 1.5 apart as a rule
export const apart = (a: number[], b: number[]) => { const n = a.length - 1, deep = a[n] && b[n] ? a[n] - b[n] : 0; return Math.sqrt(a.reduce((s, v, k) => (k < n ? s + (v - b[k]) ** 2 : s), deep * deep)); };
/** Pairs the voices of one part with those heard before, so that together they fit best. A voice unlike all of them is somebody new (-1). */
export function pairUp(prints: { print: number[] | null; sec: number }[], known: Known[]): number[] {
  let best: number[] = prints.map(() => -1), low = Infinity; const say = prints.map((p) => (p.print ? Math.min(1, p.sec / 8) : 0.01)), cost = prints.map((p, i) => known.map((k) => say[i] * (!k.print.length ? 100 : p.print ? apart(p.print, k.print) : 0))), fresh = prints.map((p, i) => say[i] * (p.print ? OTHER(p.sec) : 1)); // somebody who said one word must not take the name of a person who talks a lot
  let steps = 0;
  const go = (i: number, sum: number, used: Set<number>, got: number[]) => { if (sum >= low || steps++ > 200000) return; if (i === prints.length) { low = sum; best = [...got]; return; } for (const k of known.map((_, q) => q).filter((q) => !used.has(q)).sort((a, b) => cost[i][a] - cost[i][b])) { used.add(k); got[i] = k; go(i + 1, sum + cost[i][k], used, got); used.delete(k); } got[i] = -1; go(i + 1, sum + fresh[i], used, got); }; go(0, 0, new Set(), prints.map(() => -1)); return best;
}
/** Google numbers the voices afresh in every part it is sent, so number 0 can be a different person each time. This gives each word the name that voice had before. Works on this phone; nothing is sent. x starts at the same moment as the word times. */
export function sameVoices(ws: Word[], x: Float32Array, rate: number, known: Known[]): Word[] {
  const names = [...new Set(ws.flatMap((w) => (w.who ? [w.who] : [])))]; if (!names.length) return ws;
  const prints = names.map((who) => { const runs: [number, number][] = []; ws.forEach((w, i) => { if (w.who !== who) return; const r = runs.at(-1); if (r && ws[i - 1]?.who === who && w.start - r[1] < 0.5) r[1] = Math.max(r[1], w.end); else runs.push([w.start, w.end]); }); const bits: Float32Array[] = []; let n = 0; for (const [a, b] of runs.sort((p, q) => q[1] - q[0] - (p[1] - p[0]))) { if (n >= KEEP * rate) break; const s = x.subarray(Math.round(a * rate), Math.min(Math.round(b * rate), Math.round(a * rate) + KEEP * rate - n)); bits.push(s); n += s.length; }
    const all = new Float32Array(n); let k = 0; for (const b of bits) { all.set(b, k); k += b.length; } return { print: voicePrint(all, rate), sec: n / rate }; });
  const pair = pairUp(prints, known), to = new Map(names.map((who, i) => { const p = prints[i]; let k = known[pair[i]]; if (!k) { let name = who; for (let n = 0; known.some((q) => q.who === name); n++) name = `spk:${n}`; k = { who: name, print: p.print || [], sec: 0 }; known.push(k); } if (p.print) { const a = Math.min(k.sec, 60), t = a + p.sec, d = p.print.length - 1; k.print = (k.print.length ? k.print : p.print).map((v, q) => (!a || (q === d && !v) ? p.print![q] : q === d && !p.print![q] ? v : (v * a + p.print![q] * p.sec) / t)); k.sec = t; } return [who, k.who]; }));
  return ws.map((w) => (w.who ? { ...w, who: to.get(w.who)! } : w));
}
