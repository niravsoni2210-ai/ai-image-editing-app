import { clamp, ctx, scaled } from './canvas'; import { Adjust, autoAdjust, neutral } from './params'; import { coverage, emptyArea, Seg } from './mask'; import type { Local, PhotoDoc } from './photo';
/** One-tap improvements that fit this photo. Each only sets things that can be changed afterwards. mood = only one of these at a time. */
export interface Idea { id: string; name: string; why: string; mood?: boolean; use: (d: PhotoDoc) => PhotoDoc }
export interface Facts { light: number; range: number; colour: number; auto: Partial<Adjust>; person: number; face: number; back: number; front: number; box: [number, number, number, number] | null; ratio: number }
/** What the phone can tell about a photo by itself. Numbers are parts of 1. */
export function factsOf(c: HTMLCanvasElement, seg: Seg | null): Facts {
  const s = scaled(c, 256), px = ctx(s, true).getImageData(0, 0, s.width, s.height).data, w = s.width, h = s.height, hist = new Uint32Array(256); let sum = 0, sat = 0, f = 0, fn = 0, b = 0, bn = 0, x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, l = px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722, mx = Math.max(px[i], px[i + 1], px[i + 2]), mn = Math.min(px[i], px[i + 1], px[i + 2]); hist[Math.round(l)]++; sum += l; sat += mx ? (mx - mn) / mx : 0; if (seg) { const k = Math.min(seg.h - 1, Math.floor(y / h * seg.h)) * seg.w + Math.min(seg.w - 1, Math.floor(x / w * seg.w)); if (1 - seg.masks[0][k] > 0.5) { f += l; fn++; x0 = Math.min(x0, x / w); x1 = Math.max(x1, (x + 1) / w); y0 = Math.min(y0, y / h); y1 = Math.max(y1, (y + 1) / h); } else { b += l; bn++; } } }
  const n = w * h, at = (q: number) => { let k = 0; for (let i = 0; i < 256; i++) { k += hist[i]; if (k >= n * q) return i / 255; } return 1; }; return { light: sum / n / 255, range: at(0.98) - at(0.02), colour: sat / n, auto: autoAdjust(px), person: coverage(seg, ['person']), face: coverage(seg, ['face']), front: fn ? f / fn / 255 : 0, back: bn ? b / bn / 255 : 0, box: fn ? [x0, y0, x1, y1] : null, ratio: w / h };
}
/** A cut to 4:5 with the person in it, a third from the top, or nothing when that would hardly change the photo. */
export function closer(f: Facts): { x: number; y: number; w: number; h: number } | null {
  if (!f.box) return null; const [x0, y0, x1, y1] = f.box, pw = x1 - x0, ph = y1 - y0; let h = Math.min(1, Math.max(ph * 1.35, pw * 1.5 * f.ratio / 0.8)), w = h * 0.8 / f.ratio; if (w > 1) { h /= w; w = 1; } if (w * h > 0.62 || w * h < 0.08 || h < ph || w < pw) return null; return { w, h, x: clamp((x0 + x1) / 2 - w / 2, 0, 1 - w), y: clamp(y0 - (h - ph) * 0.4, 0, 1 - h) };
}
const more = (a: Adjust, q: Partial<Record<'dehaze' | 'denoise' | 'vibrance' | 'clarity' | 'contrast', number>>): Adjust => ({ ...a, ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, clamp((a[k as 'clarity'] || 0) + v, -100, 100)])) });
const local = (d: PhotoDoc, l: Local): PhotoDoc => ({ ...d, locals: [...d.locals.filter((q) => q.id !== l.id && q.name !== l.name), l] });
export function ideas(f: Facts, d: PhotoDoc): Idea[] {
  const o: Idea[] = [], a = f.auto, big = Math.abs(a.exposure || 0) + Math.abs(a.contrast || 0) + Math.abs(a.shadows || 0) + Math.abs(a.highlights || 0) + Math.abs(a.temp || 0), g = d.geo, plain = !g.rot && !g.angle && !g.flipX && !g.flipY && !g.pv && !g.ph && g.w === 1 && g.h === 1, who = f.person > 0.03 && f.face > 0.0015, crop = plain && f.person > 0.01 && f.face > 0.0008 ? closer(f) : null;
  if (big > 14) o.push({ id: 'light', name: 'Better light', why: (a.exposure || 0) > 6 ? 'It is a little dark' : 'Light and colour can be evened out', use: (q) => ({ ...q, adjust: { ...q.adjust, ...a } }) });
  if (who && f.person < 0.65 && f.front < 0.45 && f.back - f.front > 0.12) o.push({ id: 'lift', name: 'Brighten the person', why: 'The background is brighter than the person', use: (q) => local(q, { id: 'idea-lift', name: 'Person, brighter', area: { ...emptyArea(['person']), feather: 10 }, adjust: { ...neutral(), exposure: Math.round(clamp((f.back - f.front) * 90, 12, 34)), shadows: 26 }, on: true }) });
  if (who && f.person < 0.75 && d.bg.mode === 'none') o.push({ id: 'blur', name: 'Blur the background', why: 'Puts the person first', use: (q) => ({ ...q, bg: { ...q.bg, mode: 'blur', amount: 40 } }) });
  if (crop) o.push({ id: 'crop', name: 'Closer on the person', why: 'The person is small in the photo', use: (q) => ({ ...q, geo: { ...q.geo, ...crop } }) });
  if (f.face > 0.012) o.push({ id: 'skin', name: 'Softer skin', why: 'Light smoothing, the face stays the same', use: (q) => local(q, { id: 'idea-skin', name: 'Smooth skin', area: { ...emptyArea(['skin']), feather: 10 }, adjust: { ...neutral(), smooth: 35 }, on: true }) });
  if (f.range < 0.62 && f.light > 0.3) o.push({ id: 'haze', name: 'Clear the haze', why: 'The photo looks flat', use: (q) => ({ ...q, adjust: more(q.adjust, { dehaze: 34, contrast: 8 }) }) });
  if (f.light < 0.26) o.push({ id: 'noise', name: 'Less grain', why: 'Dark photos are often grainy', use: (q) => ({ ...q, adjust: more(q.adjust, { denoise: 45 }) }) });
  if (f.face < 0.02 && f.colour < 0.5) o.push({ id: 'rich', name: 'Richer colours', why: 'Brings out sky, plants and food', use: (q) => ({ ...q, adjust: more(q.adjust, { vibrance: 28, clarity: 16 }) }) });
  const mood = (id: string, name: string, why: string, filter: string, amount: number): Idea => ({ id, name, why, mood: true, use: (q) => ({ ...q, filter: { id: filter, amount } }) });
  return [...o, mood('glow', 'Dreamy glow', 'Warm and soft', 'sunbeam', 90), mood('film', 'Night show', 'Like a still from a film', 'cinema', 85), mood('mono', 'Black and white', 'Shape instead of colour', 'graphite', 100)];
}
/** The photo with the chosen ideas on it, always in the same order. */
export const withIdeas = (d: PhotoDoc, all: Idea[], on: string[]) => all.filter((i) => on.includes(i.id)).reduce((q, i) => i.use(q), d);
/** Taps an idea on or off. Two moods never go together. */
export const tapIdea = (all: Idea[], on: string[], id: string) => { const me = all.find((i) => i.id === id)!; return on.includes(id) ? on.filter((q) => q !== id) : [...on.filter((q) => !me.mood || !all.find((i) => i.id === q)?.mood), id]; };
