import { ctx, mk } from './canvas'; import { coverage, segment, withObjects } from './mask'; import { newDoc, renderPhoto } from './photo'; import { readSound, remakeClip, Clip } from './video'; import { denoise, voiceFx, wav2 } from './soundfx'; import { putAsset } from '../db';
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
export function treatRange(from: number, to: number, dur: number): [number, number] { if (dur <= 180) return [0, dur]; if (to - from > TREAT_MAX) throw new Error('This works on up to 5 minutes at a time. Split it into shorter pieces first.'); return [Math.max(0, from - 10), Math.min(dur, to + 10)]; }
/** Cleans a sound or changes the voice in it, and stores the result. */
export async function treatSound(asset: string, from: number, to: number, fx: string, clean: boolean, signal: AbortSignal, onP: (p: number) => void): Promise<string> {
  if (to - from > TREAT_MAX + 21) throw new Error('This works on up to 5 minutes at a time. Split it into shorter pieces first.'); const stop = () => { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }; let p = await readSound(asset, from, to); stop(); onP(0.2);
  if (clean) { const l = await denoise(p[0]); stop(); onP(0.5); p = [l, p[1].every((v, i) => v === p[0][i]) ? l.slice() : await denoise(p[1])]; stop(); } onP(0.7); if (fx) p = await voiceFx(p, fx, 48000); stop(); onP(0.95); return putAsset(wav2(p, 48000), 'Sound');
}
