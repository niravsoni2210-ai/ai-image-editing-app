import type { Turn } from './dubover'; import { CAST_VOICES } from './formats'; import { layout, mono, ownSound, readSound, toFilm, VideoDoc } from './video';
/** How deep a voice is, in hertz: the middle value over the moments with a clear tone. 0 when there are too few of them. */
export function pitchOf(x: Float32Array, rate: number): number {
  const lo = Math.floor(rate / 350), hi = Math.ceil(rate / 70), n = Math.round(rate * 0.04), got: number[] = []; let all = 0; for (const v of x) all += v * v; const lev = Math.sqrt(all / (x.length || 1));
  for (let a = 0; a + n + hi < x.length; a += n) { let e = 0; for (let i = 0; i < n; i++) e += x[a + i] ** 2; if (Math.sqrt(e / n) < lev * 0.6) continue; const r: number[] = []; let top = 0; for (let k = lo; k <= hi; k++) { let c = 0, f = 0; for (let i = 0; i < n; i++) { c += x[a + i] * x[a + i + k]; f += x[a + i + k] ** 2; } const v = c / Math.sqrt(e * f + 1e-12); r.push(v); if (v > top) top = v; }
    if (top < 0.7) continue; let k = r.findIndex((v) => v > top * 0.9); while (k + 1 < r.length && r[k + 1] > r[k]) k++; if (k > 0 && k < r.length - 1) got.push(rate / (k + lo)); } // the first strong peak, not a later one, or the voice would seem an octave deeper
  return got.length < 5 ? 0 : got.sort((a, b) => a - b)[got.length >> 1];
}
export const isMan = (voice: string) => /\bman$/.test(CAST_VOICES.find((v) => v[0] === voice)?.[1] || '');
/** An invented voice for each speaker, as deep or as high as the original, and never the same one twice while there are others. Only a starting point: the person can change it. */
export function pickVoices(who: string[], hz: number[]): Record<string, string> { const used = new Set<string>(), o: Record<string, string> = {}; let last = true; who.forEach((w, i) => { const man = hz[i] ? hz[i] < 160 : !last, fit = CAST_VOICES.filter((v) => isMan(v[0]) === man), v = fit.find((q) => !used.has(q[0])) || fit[i % fit.length]; last = man; used.add(v[0]); o[w] = v[0]; }); return o; }
/** Listens to a few seconds of each speaker on this phone. */
export async function hearPitch(d: VideoDoc, ts: Turn[], who: string[]): Promise<number[]> {
  const { slots } = layout(d), out: number[] = []; for (const w of who) { const parts: Float32Array[] = []; let sec = 0; for (const t of ts.filter((q) => (q.who || '') === w).sort((a, b) => b.end - b.start - (a.end - a.start))) { if (sec > 8) break; const s = slots.find((q) => t.start >= q.start - 1e-3 && t.start < q.end); if (!s || s.clip.kind !== 'video' || !s.clip.hasAudio || s.clip.voice || s.clip.speed !== 1 || s.clip.ramp) continue; const [asset] = ownSound(s.clip), o = s.clip.snd?.off || 0, a = toFilm(s, t.start) - o, b = toFilm(s, Math.min(t.end, s.end, t.start + 5)) - o; if (b - a < 0.3) continue; parts.push(mono(await readSound(asset, Math.max(0, a), b, 8000))); sec += b - a; }
    const x = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let k = 0; for (const p of parts) { x.set(p, k); k += p.length; } out.push(pitchOf(x, 8000)); } return out;
}
