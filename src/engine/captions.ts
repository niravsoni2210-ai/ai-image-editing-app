import { speechParts } from './soundfx'; import { Known, sameVoices } from './voices'; import { toB64, uid } from './canvas'; import { Layer, newLayer } from './layers'; import { askJson, SCRIPT_PRICE, transcribe, Word } from './ai'; import { activeSlots, layout, soundtrack, VideoDoc } from './video';
export const CAPTION_PRICE_PER_MIN = 0.0032; // Google price list, checked 2026-12-24
const RATE = 16000, PART = 300;
export function wav(s: Float32Array, rate: number) {
  const b = new DataView(new ArrayBuffer(44 + s.length * 2)), t = (o: number, v: string) => { for (let i = 0; i < v.length; i++) b.setUint8(o + i, v.charCodeAt(i)); }; t(0, 'RIFF'); b.setUint32(4, 36 + s.length * 2, true); t(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); t(36, 'data'); b.setUint32(40, s.length * 2, true);
  for (let i = 0; i < s.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s[i])) * 32767, true); return new Blob([b.buffer], { type: 'audio/wav' });
}
/** End of a part, moved to the quietest moment in its last ten seconds so no word is cut in half. */
export function quietCut(s: Float32Array, from: number, rate: number, part = PART) { const end = from + part * rate; if (end >= s.length) return s.length; const w = Math.round(rate * 0.2); let best = end, low = Infinity; for (let a = end - 10 * rate; a < end; a += w >> 1) { let e = 0; for (let i = a; i < a + w; i += 4) e += s[i] * s[i]; if (e < low) { low = e; best = a + (w >> 1); } } return best; }
/** Groups words into short lines: breaks at pauses, sentence ends, and before a line gets too long to read. A very short last word stays with its sentence. */
export interface CapLine { text: string; start: number; end: number; words?: [number, number][]; who?: string }
export function toLines(words: Word[], maxChars: number): CapLine[] {
  const out: CapLine[] = []; let cur: Word[] = []; const flush = () => { if (cur.length) out.push({ text: cur.map((w) => w.text).join(' '), start: cur[0].start, end: cur[cur.length - 1].end, ...(cur[0].who && { who: cur[0].who }), words: cur.flatMap((w): [number, number][] => { const p = w.text.split(/\s+/).filter(Boolean), d = (w.end - w.start) / (p.length || 1), a = w.start - cur[0].start; return p.map((_, i) => [a + i * d, a + (i + 1) * d]); }) }); cur = []; };
  for (const w of words) { const l = cur[cur.length - 1]; if (l && (w.who !== l.who || w.start - l.end > 0.6 || w.end - cur[0].start > 3.5 || cur.map((q) => q.text).join(' ').length + w.text.length + 1 > maxChars + (/[.!?।…]$/.test(w.text) ? 3 : 0) || /[.!?।…]$/.test(l.text))) flush(); cur.push(w); } flush();
  return out.map((c, i) => { const next = out[i + 1]?.start ?? Infinity; return { ...c, end: Math.max(c.start + 0.1, Math.min(next, Math.max(c.end + 0.25, c.start + 0.7))) }; });
}
const bare = (t: string) => t.toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '');
/** How alike two words are, 0 to 1, by the letters that would have to change. */
export function alike(p: string, q: string): number { const a = bare(p), b = bare(q); if (!a || !b) return 0; let r = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const n = [i]; for (let j = 1; j <= b.length; j++) n[j] = Math.min(r[j] + 1, n[j - 1] + 1, r[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); r = n; } return 1 - r[b.length] / Math.max(a.length, b.length); }
/** Pairs [script word, heard word] that are clearly the same, in order. */
export function pairs(ws: string[], h: Word[]): [number, number][] {
  const W = h.length + 1, best = new Float32Array((ws.length + 1) * W), score = (i: number, j: number) => { const s = alike(ws[i], h[j].text); return s >= 0.5 ? s * Math.min(4, bare(ws[i]).length) : 0; };
  for (let i = ws.length - 1; i >= 0; i--) for (let j = h.length - 1; j >= 0; j--) { const s = score(i, j); best[i * W + j] = Math.max(best[(i + 1) * W + j], best[i * W + j + 1], s ? s + best[(i + 1) * W + j + 1] : 0); }
  const out: [number, number][] = []; for (let i = 0, j = 0; i < ws.length && j < h.length;) { const v = best[i * W + j], s = score(i, j); if (s && Math.abs(v - s - best[(i + 1) * W + j + 1]) < 1e-3) out.push([i++, j++]); else if (Math.abs(v - best[(i + 1) * W + j]) < 1e-3) i++; else j++; } return out;
}
/** Puts the known script on the timing of what was heard. The words always come from the script, so spelling is right even when the listener misheard. Words heard as written keep their exact time; only the ones between them are spread by length. */
export function alignWords(script: string, heard: Word[], dur: number): Word[] {
  const ws = script.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean), same = ws.length * heard.length > 250000 ? [] : pairs(ws, heard); if (!same.length) return spread(ws, heard, dur);
  const out: Word[] = []; let i = 0, j = 0; for (const [a, b] of [...same, [ws.length, heard.length] as [number, number]]) {
    const miss = ws.slice(i, a), extra = heard.slice(j, b), last = out[out.length - 1], next = heard[b]?.start ?? dur;
    if (miss.length && extra.length) out.push(...spread(miss, extra, dur)); else if (extra.length && last) last.end = Math.max(last.end, extra[extra.length - 1].end);
    else if (miss.length) { const from = last?.end ?? 0; if (next - from >= 0.08 * miss.length) out.push(...spread(miss, [{ text: 'x', start: from, end: Math.min(next, from + miss.join('').length / 10) }], dur)); else if (last) { out.pop(); out.push(...spread([last.text, ...miss], [{ ...last, text: 'x' }], dur)); } else { const w = heard[b], first = spread([...miss, ws[a]], [{ ...w, text: 'x' }], dur); out.push(...first.slice(0, -1)); heard = heard.map((q, k) => (k === b ? { ...q, start: first[first.length - 1].start } : q)); } }
    if (a < ws.length) out.push({ text: ws[a], start: heard[b].start, end: heard[b].end }); i = a + 1; j = b + 1;
  } return out;
}
function spread(ws: string[], heard: Word[], dur: number): Word[] {
  const total = ws.reduce((s, w) => s + w.length, 0); if (!total) return []; const h = heard.length ? heard : [{ text: 'x', start: 0, end: dur }], ht = h.reduce((s, w) => s + w.text.length, 0) || 1;
  const at = (f: number, end: boolean) => { let c = 0; for (const w of h) { const n = c + w.text.length / ht; if (end ? f <= n + 1e-9 : f < n - 1e-9) return w.start + (w.end - w.start) * Math.max(0, Math.min(1, (f - c) / (n - c || 1))); c = n; } return h[h.length - 1].end; };
  let c = 0; return ws.map((text) => { const a = at(c / total, false); c += text.length; return { text, start: a, end: Math.max(a, at(c / total, true)) }; });
}
/** Roughly how long a piece of text takes to say, in letters. Figures are said as words. */
const sayLen = (t: string) => [...t].reduce((n, c) => n + (/\d/.test(c) ? 5 : /[\p{L}\p{M}]/u.test(c) ? (/[\u2e80-\ud7ff]/.test(c) ? 3 : /\p{M}/u.test(c) ? 0.6 : 1) : 0), 0) + t.split(/\s+/).filter(Boolean).length;
/** Puts a typed text on the spoken parts of a sound without knowing what is said: sentences and clauses end where there is a pause, as far as their length allows. */
export function timeText(text: string, parts: [number, number][], dur: number): Word[] {
  const units = text.split(/\n+/).flatMap((l) => l.split(/(?<=[.!?।…,;:،、。！？]["'”’]?)\s+/)).map((u) => u.trim()).filter((u) => /[\p{L}\p{N}]/u.test(u)).map((u) => ({ ws: u.split(/\s+/), len: sayLen(u), stop: !/[,;:،、]["'”’]?$/.test(u) })), n = units.length; if (!n) return [];
  const ps = parts.length ? parts : [[0, dur] as [number, number]], talk = ps.reduce((s, [a, b]) => s + b - a, 0), step = Math.max(0.1, talk / 4000), at: { t: number; c: number; gap: number; after: number }[] = [{ t: ps[0][0], c: 0, gap: 0, after: ps[0][0] }]; // places where a piece may end: time, speech so far, the pause there, where speech goes on
  let c0 = 0; ps.forEach(([a, b], i) => { for (let t = a + step; t < b - step / 2; t += step) at.push({ t, c: c0 + t - a, gap: 0, after: t }); c0 += b - a; at.push({ t: b, c: c0, gap: Math.min(0.8, (ps[i + 1]?.[0] ?? b + 0.8) - b), after: ps[i + 1]?.[0] ?? b }); });
  const m = at.length, rest = new Float64Array(m); for (let i = 1; i < m; i++) rest[i] = rest[i - 1] + at[i].gap; const k = talk / units.reduce((s, u) => s + u.len, 0); let was = new Float64Array(m).fill(Infinity); was[0] = 0; const from: Int32Array[] = [];
  for (const u of units) { const now = new Float64Array(m).fill(Infinity), f = new Int32Array(m), E = u.len * k, lo = E * 0.25, hi = E * 3 + 1.5; let q0 = 0; for (let j = 1; j < m; j++) { while (at[j].c - at[q0].c > hi) q0++; for (let q = q0; q < j && at[j].c - at[q].c >= lo; q++) { if (was[q] === Infinity) continue; const v = was[q] + ((at[j].c - at[q].c - E) / (E * 0.3 + 0.2)) ** 2 + (rest[j - 1] - rest[q]) * 3 - at[j].gap * (u.stop ? 5 : 2); if (v < now[j]) { now[j] = v; f[j] = q; } } } from.push(f); was = now; }
  if (was[m - 1] === Infinity) return spread(units.flatMap((u) => u.ws), ps.map(([start, end]) => ({ text: 'x'.repeat(Math.max(1, Math.round((end - start) * 20))), start, end })), dur);
  const out: Word[][] = []; for (let i = n - 1, j = m - 1; i >= 0; i--) { const q = from[i][j], a = at[q].after, b = at[j].t, inner = ps.map(([x, y]): [number, number] => [Math.max(x, a), Math.min(y, b)]).filter(([x, y]) => y - x > 0.02); out.unshift(spread(units[i].ws, (inner.length ? inner : [[a, Math.max(a, b)] as [number, number]]).map(([start, end]) => ({ text: 'x'.repeat(Math.max(1, Math.round((end - start) * 20))), start, end })), dur)); j = q; } return out.flat();
}
/** The pieces to tap along to: whole sentences, and lines the person broke themselves. */
export const tapLines = (text: string) => text.split(/\n+/).flatMap((l) => l.split(/(?<=[.!?।…。！？]["'”’]?)\s+/)).map((q) => q.trim()).filter((q) => /[\p{L}\p{N}]/u.test(q));
/** Words timed from a tap at the start of each sentence. A tap comes a little late or early, so it moves to where speech begins close by. Sentences without a tap share what is left. */
export function tapText(lines: string[], taps: number[], parts: [number, number][], dur: number): Word[] {
  const at = taps.map((t) => { const near = parts.map((p) => p[0]).filter((a) => a > t - 0.7 && a < t + 0.25).sort((a, b) => Math.abs(a - t + 0.2) - Math.abs(b - t + 0.2))[0]; return near ?? Math.max(0, t - 0.2); }).map((t, i, l) => (i ? Math.max(t, l[i - 1] + 0.05) : t));
  return at.flatMap((a, i) => { const b = Math.max(a + 0.1, at[i + 1] ?? dur), own = parts.map(([x, y]): [number, number] => [Math.max(x, a), Math.min(y, b)]).filter(([x, y]) => y - x > 0.05); return timeText(i === at.length - 1 ? lines.slice(i).join(' ') : lines[i], own.length ? own : [[a, Math.min(b, a + sayLen(lines[i]) / 13)]], b); });
}
export async function typedCaptions(d: VideoDoc, text: string, signal: AbortSignal, taps?: number[]): Promise<Layer[]> {
  const { slots, total } = layout(d), s = await soundtrack({ ...d, music: null, sounds: d.sounds?.filter((q) => q.kind === 'voice') }, RATE, signal), wide = d.aspect === '16:9', parts = speechParts(s, RATE, 0.15, 0.02); return toLines(taps?.length ? tapText(tapLines(text), taps, parts, total) : timeText(text, parts, total), wide ? 38 : 24).map((c) => ({ ...capLayer(c.text, c.start, Math.min(total, c.end), wide, undefined, c.words), of: activeSlots(slots, c.start).at(-1)?.clip.id }));
}
export const capLayer = (text: string, start: number, end: number, wide: boolean, like?: Layer, words?: [number, number][]): Layer => ({ ...newLayer(uid(), 'text', text), size: wide ? 0.065 : 0.06, y: wide ? 0.86 : 0.78, box: 'solid', shadow: false, anim: 'none', ...(like ? capStyle(like) : {}), start, end, cap: true, words });
/** Everything about a caption except its words and timing. */
export const capStyle = ({ font, color, box, boxColor, shadow, size, x, y, line, glow, color2, hi, anim, inD, out, outD, kin }: Layer): Partial<Layer> => ({ font, color, box, boxColor, shadow, size, x, y, line, glow, color2, hi, anim, inD, out, outD, kin: kin && { move: kin.move, color: kin.color } });
export async function makeCaptions(d: VideoDoc, key: string, signal: AbortSignal, onStatus: (s: string) => void): Promise<Layer[]> {
  onStatus('Reading the sound…'); const s = await soundtrack({ ...d, music: null, sounds: d.sounds?.filter((q) => q.kind === 'voice') }, RATE, signal); let peak = 0; for (let i = 0; i < s.length; i += 8) peak = Math.max(peak, Math.abs(s[i])); if (peak < 0.003) throw new Error('No sound was found in these clips, so there is nothing to caption.');
  const words: Word[] = [], known: Known[] = []; for (let a = 0; a < s.length;) { const b = quietCut(s, a, RATE); onStatus(s.length > PART * RATE ? `Listening, ${Math.round(a / s.length * 100)}%…` : 'Listening for speech…'); const part = s.subarray(a, b), got = await transcribe(key, await toB64(wav(part, RATE)), signal); for (const w of part.length < s.length ? sameVoices(got, part, RATE, known) : got) words.push({ ...w, start: w.start + a / RATE, end: w.end + a / RATE }); a = b; }
  if (!words.length) throw new Error('No speech was recognised in these clips.'); const wide = d.aspect === '16:9', slots = layout(d).slots; return toLines(words, wide ? 38 : 24).map((c) => ({ ...capLayer(c.text, c.start, c.end, wide, undefined, c.words), who: c.who, of: activeSlots(slots, c.start).at(-1)?.clip.id }));
}

const stamp = (t: number) => { const ms = Math.round(t * 1000), p = (v: number, n = 2) => String(v).padStart(n, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
/** Captions as an .srt file, the format YouTube and others accept, and the way back in. */
export const toSrt = (ls: Layer[]) => ls.filter((l) => l.cap && l.text.trim()).sort((a, b) => a.start! - b.start!).map((l, i) => `${i + 1}\r\n${stamp(l.start!)} --> ${stamp(l.end!)}\r\n${l.text.replace(/\n/g, '\r\n')}\r\n`).join('\r\n');
export function fromSrt(t: string): CapLine[] { const sec = (v: string) => { const [h, m, s] = v.replace(',', '.').split(':').map(Number); return h * 3600 + m * 60 + s; }; return t.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n\s*\n/).flatMap((b) => { const m = /(\d+:\d\d:\d\d[,.]\d+)\s*-->\s*(\d+:\d\d:\d\d[,.]\d+)[^\n]*\n([\s\S]+)/.exec(b); if (!m) return []; const text = m[3].replace(/<[^>]*>/g, '').trim(), start = sec(m[1]), end = sec(m[2]); return text && end > start ? [{ text, start, end }] : []; }); }
export const LANGS = ['Hindi', 'English', 'Hinglish (Hindi in English letters)', 'Gujarati', 'Marathi', 'Tamil', 'Telugu', 'Bengali', 'Punjabi', 'Kannada', 'Malayalam', 'Urdu', 'Spanish', 'French', 'German', 'Portuguese', 'Arabic', 'Indonesian', 'Japanese', 'Korean', 'Chinese'];
export { SCRIPT_PRICE as TRANSLATE_PRICE };
/** Translates every caption, one for one, so the timing stays right. both = keeps the original as a second line. */
export async function translateCaptions(ls: Layer[], lang: string, both: boolean, key: string, signal: AbortSignal): Promise<Map<string, string>> {
  const caps = ls.filter((l) => l.cap).sort((a, b) => a.start! - b.start!), src = caps.map((l) => (l.two ? l.text.split('\n')[0] : l.text.replace(/\s*\n\s*/g, ' '))), out = new Map<string, string>(); for (let i = 0; i < caps.length; i += 120) { const part = src.slice(i, i + 120), j = (await askJson(key, `Translate these video captions into ${lang}. They are consecutive pieces of the same speech, so translate them with that in mind, but return exactly ${part.length} lines, in the same order, one for each line. Keep each line short enough to read. Return only the translations.\n${JSON.stringify(part)}`, { type: 'object', properties: { lines: { type: 'array', items: { type: 'string' } } }, required: ['lines'] }, signal, true)) as { lines?: unknown }; if (!Array.isArray(j.lines) || j.lines.length !== part.length) throw new Error('The translation did not match the captions. Try again.'); j.lines.forEach((t, k) => { const s = String(t).replace(/\s*\n\s*/g, ' ').trim(); out.set(caps[i + k].id, both ? `${part[k]}\n${s || part[k]}` : s || part[k]); }); } return out;
}
