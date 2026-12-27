import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/db', () => ({ getAsset: async () => new Blob() }));
import { curveLut, FILTERS, filterAdjust, hexRgb, isNeutral, neutral } from '../src/engine/params';
import { cropToRatio, frameSize, newGeo, outSize } from '../src/engine/photo';
import { billed, findMedia, friendly, planCrop } from '../src/engine/ai';
import { alignWords, quietCut, toLines } from '../src/engine/captions';
import { putKey, valueAt } from '../src/engine/keys';
import { holes, samePart, areasFromCommand, keepsFace, needsRoom } from '../src/engine/mask';
import { cost, Draft, needs, newBrief, picFor, readScript, ready, setLen, swapScene, voiceFor } from '../src/engine/story';
import { activeSlots, Clip, copyClip, docAssets, duckAt, reflow, spoken, clipDur, gainAt, layout, musicGain, newVideoDoc, outputSize, splitAt, srcTime, VideoDoc } from '../src/engine/video';

const clip = (id: string, len: number, q: Partial<Clip> = {}): Clip => ({ id, asset: id, kind: 'video', name: id, srcDur: len, vw: 1920, vh: 1080, hasAudio: true, in: 0, out: len, speed: 1, volume: 1, fit: 'contain', zoom: 1, px: 0, py: 0, motion: 'none', adjust: neutral(), filter: { id: '', amount: 100 }, trans: { kind: 'none', dur: 0.5 }, ...q } as Clip);
const doc = (...clips: Clip[]): VideoDoc => ({ ...newVideoDoc(), clips });

describe('commands choose areas', () => {
  it.each([['change the hair', ['hair']], ['adjust the hair to be curly', ['hair']], ['make the shirt red', ['clothes']], ['replace the background with a beach', ['background']]])('%s', (c, a) => expect(areasFromCommand(c)).toEqual(a));
  it('does not guess when no part is named', () => expect(areasFromCommand('make it nicer')).toEqual([]));
  it('does not match inside other words', () => expect(areasFromCommand('add a wheelchair and a surface')).toEqual([]));
  it('a request stopped part-way still counts towards the monthly limit, once', async () => { const a = new AbortController(); let usd = 0; const pay = (u: number) => { usd += u; }; await billed(Promise.resolve(1), a.signal, pay, 0.05); await billed(Promise.reject(new Error('refused')), a.signal, pay, 0.05).catch(() => {}); expect(usd).toBe(0); a.abort(); await billed(Promise.reject(new Error('stopped')), a.signal, pay, 0.05).catch(() => {}); expect(usd).toBe(0.05); });
  it('protects the face unless the edit is about it', () => { expect(keepsFace(['hair'], 'curly hair')).toBe(true); expect(keepsFace(['clothes'], 'bigger coat')).toBe(true); expect(keepsFace(['hair'], 'add bangs')).toBe(false); expect(keepsFace(['hair', 'face'], 'hair and lipstick')).toBe(false); });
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
  it('explains errors', () => { expect(friendly(400, 'API key not valid')).toMatch(/not accepted/); expect(friendly(429, '')).toMatch(/limiting/); expect(friendly(402, 'Your prepayment credits are depleted. Please go to…')).toMatch(/credit on your Google account is used up/); expect(friendly(429, 'Your prepayment credits are depleted.')).toMatch(/used up/); expect(friendly(503, 'x')).toMatch(/Try again/); });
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

describe('videos from an idea', () => {
  const voice = (asset: string, dur: number) => ({ asset, dur, delay: 0.2, volume: 1 }), still = (id: string, len: number, v?: number) => clip(id, len, { kind: 'image', hasAudio: false, srcDur: 60, trans: { kind: 'dissolve', dur: 0.4 }, ...(v ? { voice: voice('v' + id, v) } : {}), scene: { say: 'x', show: 'y', footage: false } });
  const cap = (of: string, start: number, end: number) => ({ id: 'c' + of + start, cap: true, of, start, end, text: of }) as never;
  it('only pays for footage the chosen style allows', () => { const raw = { title: 'T', scenes: Array.from({ length: 5 }, () => ({ say: 'a b', show: 'c', footage: true })) }; const n = (style: 'pictures' | 'mixed' | 'footage') => readScript(raw, { ...newBrief(), style }).scenes.filter((s) => s.footage).length; expect([n('pictures'), n('mixed'), n('footage')]).toEqual([0, 2, 5]); });
  it('rejects an unusable script and drops broken scenes', () => { expect(() => readScript({ scenes: [{ say: 3 }] }, newBrief())).toThrow(); expect(() => readScript(null, newBrief())).toThrow(); expect(readScript({ scenes: [{ say: 'a', show: 'b' }, { say: 'a' }] }, newBrief()).scenes.length).toBe(1); });
  const draft = (): Draft => readScript({ scenes: [{ say: 'one two three', show: 'a' }, { say: 'four five six', show: 'b' }] }, { ...newBrief(), music: false });
  it('charges only for what is missing or changed', () => { const d = draft(), full = cost(d, 1); expect(full).toBeGreaterThan(2); expect(full).toBeLessThan(2.01); const done = { ...d, scenes: d.scenes.map((s) => ({ ...s, voice: { asset: 'v', dur: 1, lines: [], for: voiceFor(s, d.brief.voice) }, pic: { asset: 'p', for: picFor(s, d.brief.look, d.brief.aspect, d.subject) } })) }; expect(ready(done)).toBe(true); expect(cost(done, 1)).toBe(0); done.scenes[1].say = 'new words'; expect(needs(done, done.scenes[1])).toEqual({ voice: true, pic: false, film: false }); expect(cost(done, 1)).toBeLessThan(0.01); });
  it('music drops while someone speaks and comes back', () => { const d = doc(still('a', 3, 2), still('b', 6, 1)), { slots, total } = layout(d), l = spoken(slots, total); expect(duckAt(l, 1)).toBeCloseTo(0.3); expect(duckAt(l, 2.5)).toBeCloseTo(0.3); expect(duckAt(l, 7)).toBe(1); });
  it('captions follow their scene when it is moved, copied or deleted', () => { const d = { ...doc(still('a', 3, 2), still('b', 5, 2)), layers: [cap('a', 0.2, 1), cap('b', 2.8, 4)] }; const m = reflow(d, { ...d, clips: [d.clips[1], d.clips[0]] }); expect(m.layers.map((l) => +l.start!.toFixed(3))).toEqual([4.8, 0.2]); expect(reflow(d, { ...d, clips: [d.clips[1]] }).layers.map((l) => l.of)).toEqual(['b']); const c = reflow(d, copyClip(d, 'a')); expect(c.clips.length).toBe(3); expect(c.layers.map((l) => +l.start!.toFixed(3)).sort()).toEqual([0.2, 2.8, 5.4]); });
  it('a remade longer scene pushes everything after it along', () => { const d = { ...doc(still('a', 3, 2), still('b', 5, 2)), layers: [cap('a', 0.2, 1), cap('b', 2.8, 4), { id: 't', start: 4, end: 5, text: 'title' } as never] }; const s = reflow(d, swapScene(d, 'a', { scene: { say: 'n', show: 'y', footage: false }, voice: { asset: 'n', dur: 4, lines: [{ text: 'n', start: 0, end: 2 }], for: '' } })); expect(layout(s).slots[1].start).toBeCloseTo(4.55); expect(s.layers.find((l) => l.of === 'b')!.start).toBeCloseTo(4.75); expect(s.layers.find((l) => l.id === 't')!.start).toBeCloseTo(5.95); expect(s.layers.filter((l) => l.of === 'a').map((l) => l.text)).toEqual(['n']); });
  it('voices and pictures are kept with the project', () => expect(docAssets({ ...doc(still('a', 3, 2)), story: { look: 'photo', voice: 'x', lang: 'en', subject: '', ref: 'r' } }).sort()).toEqual(['a', 'r', 'va']));
  it('short footage is slowed, never frozen', () => { const c = setLen(clip('f', 4), 5); expect(clipDur(c)).toBeCloseTo(5); expect(c.speed).toBeCloseTo(0.8); });
  it('a tiny last word is not left alone on its own caption', () => { const w = 'सारा गुस्सा यहीं निकाल लो।'.split(' ').map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 })); expect(toLines(w, 24).map((l) => l.text)).toEqual(['सारा गुस्सा यहीं निकाल लो।']); });
  it('captions use the script, not what was misheard', () => { const w = alignWords('नमस्ते <short pause> दोस्तों there', [{ text: 'namaste', start: 0.1, end: 0.6 }, { text: 'doston', start: 1, end: 1.5 }, { text: 'hair', start: 1.6, end: 2 }], 2.2); expect(w.map((q) => q.text)).toEqual(['नमस्ते', 'दोस्तों', 'there']); expect(w[0].start).toBeCloseTo(0.1); expect(w[2].end).toBeCloseTo(2); for (let i = 1; i < 3; i++) expect(w[i].start).toBeGreaterThanOrEqual(w[i - 1].start); expect(alignWords('a b', [], 2)[1].end).toBeCloseTo(2); });
});
