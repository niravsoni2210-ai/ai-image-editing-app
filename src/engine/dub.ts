/** Gives a filmed scene the fixed voices of its characters: each line is moved and gently stretched to where the lips in the film say it. */
import { putAsset } from '../db'; import { transcribe, Word } from './ai'; import { clamp, toB64 } from './canvas'; import { alignWords, toLines, wav } from './captions'; import { speechParts } from './soundfx'; import { Pcm, Stretcher } from './stretch'; import { readSound } from './video'; import type { Spoken } from './story';
export const RATE = 48000; const SLOW = 0.65, FAST = 1.6;
/** Pairs of [moment in the film, moment in the recording] for one line, a second or so apart. Between two pairs the recording never plays unnaturally slow or fast. */
export function anchors(rec: Word[], film: Word[]): [number, number][] {
  const n = Math.min(rec.length, film.length), end: [number, number] = [film[n - 1].end, rec[n - 1].end], out: [number, number][] = [[film[0].start, rec[0].start]], ok = (a: [number, number], b: [number, number]) => { const v = (b[1] - a[1]) / (b[0] - a[0]); return v >= SLOW && v <= FAST; };
  for (let k = 1; k < n; k++) { const p: [number, number] = [film[k].start, rec[k].start], l = out[out.length - 1]; if (p[0] - l[0] >= 0.7 && end[0] - p[0] >= 0.4 && ok(l, p)) out.push(p); }
  while (out.length > 1 && !ok(out[out.length - 1], end)) out.pop(); const l = out[out.length - 1], d = end[1] - l[1], v = clamp(d / Math.max(0.05, end[0] - l[0]), SLOW, FAST); out.push([l[0] + d / v, end[1]]); return out;
}
const mapped = (a: [number, number][]) => (t: number) => { let i = 0; while (i < a.length - 2 && t > a[i + 1][0]) i++; const [p, q] = [a[i], a[i + 1]]; return p[1] + (t - p[0]) * (q[1] - p[1]) / Math.max(1e-6, q[0] - p[0]); };
/** Lays the recorded lines over `dur` seconds of film. Returns the new sound and when each word is said in it. */
export async function lay(rec: Float32Array, cut: Word[][], film: Word[][], dur: number, rate = RATE): Promise<{ pcm: Float32Array; words: Word[][] }> {
  const o = new Float32Array(Math.round(dur * rate)), words: Word[][] = []; let free = 0;
  for (let i = 0; i < cut.length; i++) { if (!cut[i].length || !film[i]?.length) { words.push([]); continue; } let a = anchors(cut[i], film[i]); const late = Math.max(0, free - a[0][0]); if (late) a = a.map(([p, q]) => [p + late, q]); const f = mapped(a), at = a[0][0], len = a[a.length - 1][0] - at + 0.12, from = Math.max(0, Math.round((a[0][1] - 0.04) * rate)), to = Math.min(rec.length, Math.round((a[a.length - 1][1] + 0.1) * rate)), src = rec.slice(from, to); let given = false;
    const st = new Stretcher((n) => Math.max(0, f(at + n / rate) * rate - from), async () => { if (given) return null; given = true; return [src, src]; }), n = Math.min(Math.round(len * rate), o.length - Math.round(at * rate)); if (n <= 0) { words.push([]); continue; } const [p]: Pcm = await st.pull(n), s0 = Math.round(at * rate), fade = Math.round(rate * 0.015); for (let k = 0; k < n; k++) o[s0 + k] += p[k] * Math.min(1, k / fade, (n - k) / fade); free = at + len;
    const back = (t: number) => { let k = 0; while (k < a.length - 2 && t > a[k + 1][1]) k++; const [p0, q0] = [a[k], a[k + 1]]; return p0[0] + (t - p0[1]) * (q0[0] - p0[0]) / Math.max(1e-6, q0[1] - p0[1]); }; words.push(cut[i].map((w) => ({ text: w.text, start: back(w.start), end: back(w.end) }))); }
  return { pcm: o, words };
}
/** Splits timed words of a whole scene back into its lines. */
export function byLine(words: Word[], lines: string[]): Word[][] { let k = 0; return lines.map((l) => { const n = l.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length, w = words.slice(k, k + n); k += n; return w; }); }
/** The listener often lets a word last until the next one starts, pause included. This ends each word where the voice really stops. */
export const tighten = (ws: Word[], parts: [number, number][]): Word[] => ws.map((w) => { const p = parts.find((q) => q[1] > w.start + 0.02 && q[0] < w.end); if (!p) return w; const start = Math.max(w.start, p[0]); return { ...w, start, end: Math.max(start + 0.05, Math.min(w.end, p[1])) }; });
export const talkParts = (x: Float32Array, rate: number) => speechParts(x, rate, 0.25, 0.03);
/** Whether what was heard is about as long as the script. If not, the listener did not follow the language and its words are no guide. */
export const usable = (heard: Word[], script: string) => { const n = heard.reduce((s, w) => s + w.text.length, 0) / Math.max(1, script.replace(/\s+/g, '').length); return n > 0.5 && n < 2; };
/** Without usable words, the script is spread over the stretches in which somebody talks. */
export const byParts = (parts: [number, number][], span: Word[]): Word[] => (parts.length ? parts.map(([start, end]) => ({ text: 'x'.repeat(Math.max(1, Math.round((end - start) * 13))), start, end })) : span);
/** The same voice, a little faster, at the same pitch. */
export async function pace(v: Spoken, rate: number): Promise<Spoken> { let given = false; const src = await readSound(v.asset, 0, v.dur), st = new Stretcher(rate, async () => { if (given) return null; given = true; return src; }), dur = v.dur / rate, [p] = await st.pull(Math.round(dur * RATE)); return { ...v, asset: await putAsset(wav(p, RATE), 'Voice'), dur, lines: v.lines.map((l) => ({ ...l, start: l.start / rate, end: l.end / rate, words: l.words?.map(([a, b]): [number, number] => [a / rate, b / rate]) })), cut: v.cut?.map((c) => c.map((w) => ({ ...w, start: w.start / rate, end: w.end / rate }))) }; }
/** Null when nobody can be heard in the film; the recording is then simply laid over it. */
export async function dubFilm(film: string, dur: number, v: Spoken, key: string, signal: AbortSignal, maxChars = 24): Promise<Spoken | null> {
  if (!v.cut?.length) return null; const low = (await readSound(film, 0, dur, 16000))[0], parts = speechParts(low, 16000); let top = 0; for (const q of low) top = Math.max(top, Math.abs(q)); if (top < 0.01 || !parts.length) return null; const lines = v.cut.map((c) => c.map((w) => w.text).join(' '));
  const heard = await transcribe(key, await toB64(wav(low, 16000)), signal).catch((e) => { if (signal.aborted) throw e; return []; }), span = [{ text: 'x', start: parts[0][0], end: parts[parts.length - 1][1] }];
  const rec = (await readSound(v.asset, 0, v.dur))[0], { pcm, words } = await lay(rec, v.cut, byLine(alignWords(lines.join(' '), usable(heard, lines.join(' ')) ? tighten(heard, talkParts(low, 16000)) : byParts(talkParts(low, 16000), span), dur), lines), dur), said = words.flat(); if (!said.length) return null; const end = Math.min(dur, said[said.length - 1].end + 0.15);
  return { asset: await putAsset(wav(pcm.subarray(0, Math.round(end * RATE)), RATE), 'Voice'), dur: end, delay: 0, cut: words, lines: words.flatMap((w) => toLines(w, maxChars)).map((l) => ({ ...l, end: Math.min(l.end, dur) })), for: v.for };
}
/** Sound of a recorded line as plain numbers, without the silence at its ends. */
export async function pcmOf(b: Blob): Promise<Float32Array> { const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await b.arrayBuffer()), x = a.getChannelData(0), p = speechParts(x, RATE, 0.5, 0.05); return p.length ? x.slice(Math.round(p[0][0] * RATE), Math.round(p[p.length - 1][1] * RATE)) : x.slice(); }
