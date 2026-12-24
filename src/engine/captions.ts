import { toB64, uid } from './canvas'; import { Layer, newLayer } from './layers'; import { transcribe, Word } from './ai'; import { soundtrack, VideoDoc } from './video';
export const CAPTION_PRICE_PER_MIN = 0.0032; // Google price list, checked 2026-12-24
const RATE = 16000, PART = 300;
export function wav(s: Float32Array, rate: number) {
  const b = new DataView(new ArrayBuffer(44 + s.length * 2)), t = (o: number, v: string) => { for (let i = 0; i < v.length; i++) b.setUint8(o + i, v.charCodeAt(i)); }; t(0, 'RIFF'); b.setUint32(4, 36 + s.length * 2, true); t(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); t(36, 'data'); b.setUint32(40, s.length * 2, true);
  for (let i = 0; i < s.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s[i])) * 32767, true); return new Blob([b.buffer], { type: 'audio/wav' });
}
/** End of a part, moved to the quietest moment in its last ten seconds so no word is cut in half. */
export function quietCut(s: Float32Array, from: number, rate: number, part = PART) { const end = from + part * rate; if (end >= s.length) return s.length; const w = Math.round(rate * 0.2); let best = end, low = Infinity; for (let a = end - 10 * rate; a < end; a += w >> 1) { let e = 0; for (let i = a; i < a + w; i += 4) e += s[i] * s[i]; if (e < low) { low = e; best = a + (w >> 1); } } return best; }
/** Groups words into short lines: breaks at pauses, sentence ends, and before a line gets too long to read. */
export function toLines(words: Word[], maxChars: number): { text: string; start: number; end: number }[] {
  const out: { text: string; start: number; end: number }[] = []; let cur: Word[] = []; const flush = () => { if (cur.length) out.push({ text: cur.map((w) => w.text).join(' '), start: cur[0].start, end: cur[cur.length - 1].end }); cur = []; };
  for (const w of words) { const l = cur[cur.length - 1]; if (l && (w.start - l.end > 0.6 || w.end - cur[0].start > 3.5 || cur.map((q) => q.text).join(' ').length + w.text.length + 1 > maxChars || /[.!?।…]$/.test(l.text))) flush(); cur.push(w); } flush();
  return out.map((c, i) => { const next = out[i + 1]?.start ?? Infinity; return { ...c, end: Math.max(c.start + 0.1, Math.min(next, Math.max(c.end + 0.25, c.start + 0.7))) }; });
}
export async function makeCaptions(d: VideoDoc, key: string, signal: AbortSignal, onStatus: (s: string) => void): Promise<Layer[]> {
  onStatus('Reading the sound…'); const s = await soundtrack({ ...d, music: null }, RATE, signal); let peak = 0; for (let i = 0; i < s.length; i += 8) peak = Math.max(peak, Math.abs(s[i])); if (peak < 0.003) throw new Error('No sound was found in these clips, so there is nothing to caption.');
  const words: Word[] = []; for (let a = 0; a < s.length;) { const b = quietCut(s, a, RATE); onStatus(s.length > PART * RATE ? `Listening, ${Math.round(a / s.length * 100)}%…` : 'Listening for speech…'); for (const w of await transcribe(key, await toB64(wav(s.subarray(a, b), RATE)), signal)) words.push({ ...w, start: w.start + a / RATE, end: w.end + a / RATE }); a = b; }
  if (!words.length) throw new Error('No speech was recognised in these clips.'); const wide = d.aspect === '16:9'; return toLines(words, wide ? 38 : 24).map((c) => ({ ...newLayer(uid(), 'text', c.text), size: wide ? 0.065 : 0.06, y: wide ? 0.86 : 0.78, box: 'solid', shadow: false, anim: 'none', start: c.start, end: c.end, cap: true }));
}
