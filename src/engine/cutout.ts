import { ctx, mk } from './canvas'; import { coverage, segment, withObjects } from './mask'; import { newDoc, renderPhoto } from './photo'; import { readSound, remakeClip, Clip } from './video'; import { denoise, voiceFx, wav2 } from './soundfx'; import { putAsset } from '../db'; import type { Pcm } from './stretch'; import { stem } from './stems';
/** A picture with everything but its subject removed: people when there are any, otherwise whatever is in the middle. */
export async function cutSubject(c: HTMLCanvasElement): Promise<HTMLCanvasElement> { let s = await segment(c); const d = newDoc(''); d.bg = { ...d.bg, mode: 'clear' }; if (coverage(s, ['person']) < 0.04) { s = await withObjects(c, s, ['at:0.5,0.5']); d.bg.area = { ...d.bg.area, not: ['at:0.5,0.5'] }; } return renderPhoto(c, d, s); }
/** Puts a flat green behind the person in every frame, so the green screen setting can take it out. */
export async function cutPerson(c: Clip, signal: AbortSignal, onP: (p: number) => void) {
  let last: Float32Array | null = null, seen = 0, count = 0; const r = await remakeClip(c, async (f, x, w, h) => { const src = mk(w, h); ctx(src).drawImage(f, 0, 0, w, h); const s = await segment(src), bg = s.masks[0], a = new Float32Array(bg.length); let on = 0; for (let i = 0; i < a.length; i++) { const v = 1 - bg[i]; a[i] = last ? v * 0.7 + last[i] * 0.3 : v; if (a[i] > 0.5) on++; } last = a; count++; if (on / a.length > 0.01) seen++;
    const m = mk(s.w, s.h), y = ctx(m), im = y.createImageData(s.w, s.h); for (let i = 0; i < a.length; i++) im.data[i * 4 + 3] = Math.min(1, Math.max(0, (a[i] - 0.35) / 0.35)) * 255; y.putImageData(im, 0, 0); const z = ctx(src); z.globalCompositeOperation = 'destination-in'; z.imageSmoothingQuality = 'high'; z.drawImage(m, 0, 0, w, h); x.fillStyle = '#00ff00'; x.fillRect(0, 0, w, h); x.drawImage(src, 0, 0); }, signal, onP, 960);
  if (seen < count * 0.1) throw new Error('No person was found in this clip. For anything else, film it in front of a plain colour and use Green screen.'); return r;
}
/** Longest used part of a clip or sound that can be treated in one go. Longer sound could use up a phone's memory. */
export const TREAT_MAX = 300;
/** The part of a file to treat: all of it when short, otherwise what is used and a little around it. */
export function treatRange(from: number, to: number, dur: number): [number, number] { if (dur <= 180) return [0, dur]; return [Math.max(0, from - 10), Math.min(dur, to + 10)]; }
/** Cleans a sound or changes the voice in it, and stores the result. */
export async function treatSound(asset: string, from: number, to: number, fx: string, clean: boolean, signal: AbortSignal, onP: (p: number) => void): Promise<string> {
  const stop = () => { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }; if (to - from > PIECE * 1.5) return putAsset(await inPieces(from, to, (a, b) => readSound(asset, a, b), (p) => change(p, fx, clean, stop, () => {}), stop, onP), 'Sound');
  const p = await readSound(asset, from, to); stop(); onP(0.2); return putAsset(wav2(await change(p, fx, clean, stop, onP), 48000), 'Sound');
}
const change = async (p: Pcm, fx: string, clean: boolean, stop: () => void, onP: (p: number) => void): Promise<Pcm> => {
  if (clean) { const l = await denoise(p[0]); stop(); onP(0.5); p = [l, p[1].every((v, i) => v === p[0][i]) ? l.slice() : await denoise(p[1])]; stop(); } onP(0.7); if (fx.startsWith('only:')) p = await stem(p, fx, 48000, stop); else if (fx) p = await voiceFx(p, fx, 48000); stop(); onP(0.95); return p;
};
/** Long sounds are changed a piece at a time, so the phone's memory is never the limit. Each piece starts early, for echoes and settling, and melts into the next one. */
export const PIECE = 60, LEAD_IN = 4, MELT = 0.04;
export async function inPieces(from: number, to: number, read: (a: number, b: number) => Promise<Pcm>, f: (p: Pcm) => Promise<Pcm>, stop: () => void, onP: (p: number) => void, rate = 48000): Promise<Blob> {
  const parts: ArrayBuffer[] = [], total = Math.round((to - from) * rate), step = PIECE * rate, melt = Math.round(MELT * rate); let tail: Pcm | null = null;
  for (let n = 0; n < total; n += step) { stop(); const lead = Math.min(n, LEAD_IN * rate), end = Math.min(total, n + step), over = Math.min(total - end, melt), p = await f(await read(from + (n - lead) / rate, from + (end + over) / rate)), o = new Int16Array((end - n) * 2); for (let i = 0; i < end - n; i++) for (const c of [0, 1]) { let v = p[c][lead + i] || 0; if (tail && i < tail[c].length) { const k = (i + 0.5) / tail[c].length; v = tail[c][i] * (1 - k) + v * k; } o[i * 2 + c] = Math.max(-1, Math.min(1, v)) * 32767; } tail = over ? [p[0].slice(lead + end - n, lead + end - n + over), p[1].slice(lead + end - n, lead + end - n + over)] : null; parts.push(o.buffer); onP(end / total * 0.97); await new Promise((r) => setTimeout(r)); }
  const head = new DataView(await wav2([new Float32Array(0), new Float32Array(0)], rate).arrayBuffer()); head.setUint32(4, 36 + total * 4, true); head.setUint32(40, total * 4, true); return new Blob([head.buffer, ...parts], { type: 'audio/wav' });
}
