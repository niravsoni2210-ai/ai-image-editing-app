import { clamp } from './canvas'; import { keepParts } from './edits'; import type { Layer } from './layers'; import { layout, mono, ownSound, readSound, reflow, settled, Slot, toFilm, VideoDoc } from './video';
/** One spoken word on the timeline. cap = the caption it is in, i = its place in that caption. */
export interface Spoke { id: string; cap: string; i: number; text: string; start: number; end: number }
export const spokenText = (l: Layer) => (l.two ? l.text.split('\n')[0] : l.text).split(/\s+/).filter(Boolean);
/** Words can be cut where the sound is the clip's own. An AI voice line is a separate file, and a speed curve has no even time to cut in. */
const canCut = (s?: Slot) => !!s && s.clip.kind === 'video' && s.clip.hasAudio && !s.clip.voice && !s.clip.ramp;
export function spokeWords(d: VideoDoc): Spoke[] {
  const m = new Map(layout(d).slots.map((s) => [s.clip.id, s])); return d.layers.filter((l) => l.cap && l.of && canCut(m.get(l.of))).sort((a, b) => a.start! - b.start!).flatMap((l) => { const ws = spokenText(l); if (!l.words || l.words.length !== ws.length) return []; return ws.map((text, i) => ({ id: l.id + ':' + i, cap: l.id, i, text, start: l.start! + l.words![i][0], end: l.start! + l.words![i][1] })); });
}
const plain = (t: string) => t.toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '');
/** Sounds people make while thinking. They are only marked, never cut without asking, because "um" and "er" are real words in some languages. */
export const isFiller = (t: string) => /^(u+h*m+|u+h+|e+r+m*|a+h+m+|h+m+|m{2,}|उ+म+्म*|अ+ं+|ह्?म्म+्?)$/.test(plain(t));
/** The time to take out for the marked words. A breath stays on both sides, so the join sounds natural, and a long silence next to a word is left alone. */
export type Cut = [from: number, to: number, fromLow: number, fromHigh: number, toLow: number, toHigh: number]; // the last four say how far each edge may move: a little into the word being cut, or up to half of the word next to it
export function cutRanges(ws: Spoke[], off: Set<string>): Cut[] {
  const mid = (w: Spoke) => (w.start + w.end) / 2, edge = (w: Spoke) => Math.min(0.06, (w.end - w.start) * 0.2), o: Cut[] = []; for (let i = 0; i < ws.length; i++) { if (!off.has(ws[i].id)) continue; let j = i; while (j + 1 < ws.length && off.has(ws[j + 1].id)) j++; const p = ws[i - 1], n = ws[j + 1], a = p ? Math.min(ws[i].start, Math.max(p.end + 0.08, ws[i].start - 0.4)) : ws[i].start - 0.05, b = n ? Math.max(ws[j].end, Math.min(n.start - 0.08, ws[j].end + 0.4)) : ws[j].end + 0.05; if (b > a) o.push([Math.max(0, a), b, p ? mid(p) : Math.max(0, a - 0.1), ws[i].start + edge(ws[i]), ws[j].end - edge(ws[j]), n ? mid(n) : b + 0.1]); i = j; } return o;
}
/** Word times are only roughly right and usually touch each other, so each edge moves to the quietest instant close by. Without this, about two cuts in three would clip a neighbouring word. */
export async function quietEdges(d: VideoDoc, rs: Cut[]): Promise<Cut[]> {
  const { slots } = layout(d), R = 16000, W = 160, out: Cut[] = []; for (const r of rs) { const s = slots.find((q) => r[0] >= q.start - 1e-3 && r[0] < q.end && canCut(q)); if (!s) { out.push(r); continue; } const [asset] = ownSound(s.clip), o = s.clip.snd?.off || 0, from = Math.max(0, toFilm(s, r[0]) - 0.6 - o), x = mono(await readSound(asset, from, toFilm(s, Math.min(r[1], s.end)) + 0.6 - o, R));
    let all = 0; for (const v of x) all += v * v; const lev = Math.sqrt(all / x.length) + 1e-5, loud = (t: number) => { const c = Math.round((toFilm(s, t) - o - from) * R); let e = 0; for (let i = c - W; i < c + W; i++) e += (x[i] || 0) ** 2; return Math.sqrt(e / (2 * W)) / lev; }, best = (t: number, lo: number, hi: number) => { let b = t, low = loud(t); for (let q = Math.max(lo, t - 0.14); q <= Math.min(hi, t + 0.14); q += 0.005) { const v = loud(q) + Math.abs(q - t); if (v < low) { low = v; b = q; } } return b; };
    const a = best(r[0], r[2], r[3]), b = r[1] < s.end ? best(r[1], r[4], r[5]) : r[1]; out.push(b > a ? [a, b, r[2], r[3], r[4], r[5]] : r); } return out;
}
/** Takes words out of the video: their picture, their sound and their place in the captions. */
export function cutWords(d: VideoDoc, off: Set<string>, rs = cutRanges(spokeWords(d), off)): VideoDoc {
  const ws = spokeWords(d); if (!rs.length) return d; const gone = new Map<string, Set<number>>(); for (const w of ws) if (off.has(w.id)) gone.set(w.cap, (gone.get(w.cap) || new Set()).add(w.i));
  let n: VideoDoc = settled({ ...d, layers: d.layers.flatMap((l) => { const g = gone.get(l.id); if (!g) return [l]; const t = spokenText(l).filter((_, i) => !g.has(i)), w = l.words!.filter((_, i) => !g.has(i)); if (!t.length) return []; const from = g.has(0) ? w[0][0] : 0; return [{ ...l, text: [t.join(' '), ...(l.two ? l.text.split('\n').slice(1) : [])].join('\n'), start: l.start! + from, words: w.map(([a, b]): [number, number] => [a - from, b - from]) }]; }) });
  for (const s of layout(d).slots.filter(canCut)) { const c = s.clip, bad = rs.map(([a, b]): [number, number] => [toFilm(s, Math.max(a, s.start)), toFilm(s, Math.min(b, s.end))]).filter(([a, b]) => b - a > 0.01); if (!bad.length) continue;
    const keep: [number, number][] = []; let at = c.in; for (const [a, b] of bad) { if (a - at >= 0.15) keep.push([at, a]); at = Math.max(at, b); } if (c.out - at >= 0.15) keep.push([at, c.out]);
    if (keep.length) n = keepParts(n, c.id, keep); else if (n.clips.length > 1) n = settled(reflow(n, { ...n, clips: n.clips.filter((q) => q.id !== c.id) })); }
  // Titles, stickers and added sounds after a cut move with the picture they were placed on
  const was = layout(d).total, now = layout(n).total, gap = rs.reduce((t, r) => t + r[1] - r[0], 0), k = gap ? Math.min(1, (was - now) / gap) : 0, at = (t: number) => t - k * rs.reduce((q, r) => q + clamp(t - r[0], 0, r[1] - r[0]), 0); n = settled({ ...n, layers: n.layers.flatMap((l) => { if (l.cap || l.of || l.start === undefined) return [l]; const start = at(l.start), end = at(l.end!); return end - start < 0.1 ? [] : [{ ...l, start, end }]; }), sounds: n.sounds?.map((q) => ({ ...q, start: at(q.start) })) });
  return n;
}
