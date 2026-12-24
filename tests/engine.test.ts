import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/db', () => ({ getAsset: async () => new Blob() }));
import { curveLut, FILTERS, filterAdjust, hexRgb, isNeutral, neutral } from '../src/engine/params';
import { cropToRatio, frameSize, newGeo, outSize } from '../src/engine/photo';
import { findMedia, friendly, planCrop } from '../src/engine/ai';
import { quietCut, toLines } from '../src/engine/captions';
import { putKey, valueAt } from '../src/engine/keys';
import { holes, samePart, areasFromCommand, needsRoom } from '../src/engine/mask';
import { activeSlots, Clip, clipDur, gainAt, layout, musicGain, newVideoDoc, outputSize, splitAt, srcTime, VideoDoc } from '../src/engine/video';

const clip = (id: string, len: number, q: Partial<Clip> = {}): Clip => ({ id, asset: id, kind: 'video', name: id, srcDur: len, vw: 1920, vh: 1080, hasAudio: true, in: 0, out: len, speed: 1, volume: 1, fit: 'contain', zoom: 1, px: 0, py: 0, motion: 'none', adjust: neutral(), filter: { id: '', amount: 100 }, trans: { kind: 'none', dur: 0.5 }, ...q } as Clip);
const doc = (...clips: Clip[]): VideoDoc => ({ ...newVideoDoc(), clips });

describe('commands choose areas', () => {
  it.each([['change the hair', ['hair']], ['adjust the hair to be curly', ['hair']], ['make the shirt red', ['clothes']], ['replace the background with a beach', ['background']]])('%s', (c, a) => expect(areasFromCommand(c)).toEqual(a));
  it('does not guess when no part is named', () => expect(areasFromCommand('make it nicer')).toEqual([]));
  it('does not match inside other words', () => expect(areasFromCommand('add a wheelchair and a surface')).toEqual([]));
  it('gives longer hair more room', () => { expect(needsRoom('make the hair longer')).toBe(true); expect(needsRoom('make the hair red')).toBe(false); });
});
describe('colour', () => {
  it('straight curve changes nothing', () => { const l = curveLut([[0, 0], [1, 1]]); for (let i = 0; i < 256; i++) expect(Math.abs(l[i] - i)).toBeLessThanOrEqual(1); });
  it('curves never fold back', () => { const l = curveLut([[0, 0], [0.25, 0.1], [0.3, 0.9], [1, 1]]); for (let i = 1; i < 256; i++) expect(l[i]).toBeGreaterThanOrEqual(l[i - 1]); });
  it('every filter changes something', () => { for (const f of FILTERS) expect(isNeutral(filterAdjust(f.id)!)).toBe(false); expect(isNeutral(neutral())).toBe(true); });
  it('reads hex', () => expect(hexRgb('#ff0080').map((v) => Math.round(v <= 1 ? v * 255 : v))).toEqual([255, 0, 128]));
});
describe('crop and geometry', () => {
  it.each([1, 0.8, 16 / 9, 9 / 16])('ratio %f stays inside the photo', (r) => { const g = cropToRatio(newGeo(), 4000, 3000, r), [w, h] = outSize(4000, 3000, g); expect(w / h).toBeCloseTo(r, 2); expect(g.x).toBeGreaterThanOrEqual(0); expect(g.x + g.w).toBeLessThanOrEqual(1.0001); expect(g.y + g.h).toBeLessThanOrEqual(1.0001); });
  it('quarter turn swaps sides', () => expect(frameSize(400, 300, { ...newGeo(), rot: 1 })).toEqual([300, 400]));
});
describe('AI crop', () => {
  const b = { x: 0.4, y: 0.05, w: 0.2, h: 0.15 };
  it.each([[4000, 3000], [3000, 4000], [820, 1024], [6000, 900], [300, 280]])('%i x %i holds the whole area', (W, H) => { const p = planCrop(W, H, b, 1024); expect(p.sx).toBeGreaterThanOrEqual(0); expect(p.sy).toBeGreaterThanOrEqual(0); expect(p.sx + p.sw).toBeLessThanOrEqual(W); expect(p.sy + p.sh).toBeLessThanOrEqual(H); expect(p.sx).toBeLessThanOrEqual(b.x * W + 1); expect(p.sx + p.sw).toBeGreaterThanOrEqual((b.x + b.w) * W - 1); expect(p.sy + p.sh).toBeGreaterThanOrEqual((b.y + b.h) * H - 1); const [n, d] = p.aspect.split(':').map(Number); expect(Math.abs(p.pw / p.ph / (n / d) - 1)).toBeLessThan(0.02); });
  it('sends less of a big photo', () => { const p = planCrop(4000, 3000, b, 1024); expect(p.sw * p.sh).toBeLessThan(4000 * 3000 * 0.5); });
});
describe('AI replies', () => {
  it('ignores the echoed input picture', () => expect(findMedia({ steps: [{ type: 'user_input', content: [{ type: 'image', data: 'IN' }] }] }, 'image')).toBeNull());
  it('uses the last finished picture', () => expect(findMedia({ steps: [{ type: 'model_output', content: [{ type: 'image', data: 'A' }, { type: 'image', data: 'B', mime_type: 'image/png' }] }] }, 'image')?.data).toBe('B'));
  it('survives junk', () => { for (const j of [null, {}, { steps: [] }, { steps: [{ type: 'model_output' }] }]) expect(findMedia(j, 'video')).toBeNull(); });
  it('explains errors', () => { expect(friendly(400, 'API key not valid')).toMatch(/not accepted/); expect(friendly(429, '')).toMatch(/limiting/); expect(friendly(503, 'x')).toMatch(/Try again/); });
});
describe('gaps inside a tapped object', () => {
  const ring = () => { const m = new Float32Array(2500); for (let y = 10; y < 40; y++) for (let x = 10; x < 40; x++) m[y * 50 + x] = x >= 18 && x < 32 && y >= 18 && y < 32 ? 0 : 1; return m; };
  it('finds the enclosed gap but not the outside', () => { const g = holes(ring(), 50, 50); expect(g).toHaveLength(1); expect(g[0].px).toHaveLength(196); });
  it('fills a gap that belongs to the object, not one showing background', () => { const m = ring(), g = holes(m, 50, 50)[0].px, whole = m.map((v, i) => (g.includes(i) ? 1 : v)), back = m.map((v) => 1 - v); expect(samePart(m, whole, g)).toBe(true); expect(samePart(m, back, g)).toBe(false); });
});
describe('captions and keyframes', () => {
  const w = (text: string, start: number, end: number) => ({ text, start, end });
  it('breaks at pauses, sentence ends and length', () => { const l = toLines([w('One', 0, .3), w('two.', .3, .6), w('Three', .7, 1), w('four', 3, 3.2)], 24); expect(l.map((x) => x.text)).toEqual(['One two.', 'Three', 'four']); });
  it('lines never overlap', () => { const l = toLines(Array.from({ length: 60 }, (_, i) => w('word' + i, i * .2, i * .2 + .2)), 24); for (let i = 1; i < l.length; i++) expect(l[i].start).toBeGreaterThanOrEqual(l[i - 1].end); for (const x of l) expect(x.text.length).toBeLessThanOrEqual(24); });
  it('long sound is cut where it is quiet', () => { const s = new Float32Array(16000 * 40).fill(.5); s.fill(0, 16000 * 25, 16000 * 25.5); expect(quietCut(s, 0, 16000, 30) / 16000).toBeCloseTo(25.25, 0); expect(quietCut(s, 16000 * 25, 16000, 30)).toBe(s.length); });
  it('keyframes hold at the ends and glide between', () => { const k = putKey(putKey<{ x: number }>([], 1, { x: 0 }), 3, { x: 1 }); expect([0, 1, 2, 3, 9].map((t) => valueAt(k, t).x)).toEqual([0, 0, .5, 1, 1]); expect(putKey(k, 3.03, { x: 5 })).toHaveLength(2); });
});
describe('timeline', () => {
  it('adds up lengths and speed', () => { expect(layout(doc(clip('a', 4), clip('b', 3, { speed: 2 }))).total).toBeCloseTo(5.5); expect(clipDur(clip('a', 4, { in: 1, speed: 0.5 }))).toBe(6); });
  it('transitions overlap, but never the last clip', () => { const t = { kind: 'dissolve' as const, dur: 1 }; expect(layout(doc(clip('a', 4, { trans: t }), clip('b', 3, { trans: t }))).total).toBeCloseTo(6); });
  it('a long transition cannot swallow short clips', () => { const t = { kind: 'dissolve' as const, dur: 2 }, L = layout(doc(clip('a', 0.4, { trans: t }), clip('b', 0.4, { trans: t }), clip('c', 0.4))); expect(L.total).toBeGreaterThan(0.4); for (let i = 1; i < L.slots.length; i++) expect(L.slots[i].start).toBeGreaterThanOrEqual(L.slots[i - 1].start); for (let x = 0; x < L.total; x += 0.01) expect(L.slots.filter((s) => x >= s.start && x < s.end).length).toBeLessThanOrEqual(2); });
  it('every moment has a picture', () => { const L = layout(doc(clip('a', 4), clip('b', 3))); for (let x = 0; x < L.total; x += 0.033) expect(activeSlots(L.slots, x).length).toBeGreaterThan(0); });
  it('split keeps length and source position', () => { const d = doc(clip('a', 4, { in: 1, speed: 2 }), clip('b', 3)), n = splitAt(d, 1)!; expect(n.clips).toHaveLength(3); expect(layout(n).total).toBeCloseTo(layout(d).total); expect(n.clips[0].out).toBeCloseTo(3); expect(n.clips[1].in).toBeCloseTo(3); expect(new Set(n.clips.map((c) => c.id)).size).toBe(3); expect(splitAt(d, 0)).toBeNull(); });
  it('source time stays inside the trim', () => { const L = layout(doc(clip('a', 4, { in: 1, out: 3 }))); expect(srcTime(L.slots[0], 0)).toBe(1); expect(srcTime(L.slots[0], 99)).toBeLessThan(3); });
  it('sound crossfades', () => { const L = layout(doc(clip('a', 4, { trans: { kind: 'dissolve', dur: 1 } }), clip('b', 3))); expect(gainAt(L.slots, L.slots[0], 3.5) + gainAt(L.slots, L.slots[1], 3.5)).toBeCloseTo(1); expect(gainAt(L.slots, L.slots[0], 1)).toBe(1); });
  it('music waits and fades', () => { const m = { asset: 'm', name: 'm', srcDur: 60, offset: 0, start: 2, volume: 0.6, fade: true }; expect(musicGain(m, 1, 10)).toBe(0); expect(musicGain(m, 5, 10)).toBeCloseTo(0.6); expect(musicGain(m, 9.99, 10)).toBeLessThan(0.05); });
  it.each(['9:16', '16:9', '1:1', '4:5'] as const)('%s export sizes are even', (a) => { for (const s of [720, 1080, 2160]) for (const v of outputSize(a, s)) expect(v % 2).toBe(0); expect(outputSize('9:16', 1080)).toEqual([1080, 1920]); });
});
