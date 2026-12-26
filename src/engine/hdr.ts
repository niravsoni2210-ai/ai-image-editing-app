import { clamp, ctx, mk } from './canvas'; import type { Pass } from './gl'; import type { Lut } from './media';
/** Phones film HDR in one of two ways. A browser turns both into a normal picture that is too dark and dull. */
export type Hdr = 'hlg' | 'pq';
const A = 0.17883277, B = 1 - 4 * A, C = 0.5 - A * Math.log(4 * A), WHITE = 203; // the brightness, in nits, of a white page in HDR video
/** Light of one HDR value, where 1 is a white page. */
export function light(k: Hdr, rgb: number[]): number[] {
  if (k === 'pq') return rgb.map((v) => { const p = Math.max(v, 0) ** (1 / 78.84375); return 10000 / WHITE * (Math.max(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125); });
  const s = rgb.map((v) => (v <= 0.5 ? v * v / 3 : (Math.exp((v - C) / A) + B) / 12)), y = 0.2627 * s[0] + 0.678 * s[1] + 0.0593 * s[2]; return s.map((v) => v * Math.max(y, 1e-6) ** 0.2 * 1000 / WHITE);
}
const KNEE = 0.6, soft = (v: number) => (v <= KNEE ? v : KNEE + (1 - KNEE) * (1 - Math.exp(-(v - KNEE) / (1 - KNEE)))), code = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
/** How an HDR colour should look in a normal video: the same up to the brightest parts, which are folded in softly. */
export function plain(k: Hdr, rgb: number[]): number[] {
  const [r, g, b] = light(k, rgb), l = [1.6605 * r - 0.5876 * g - 0.0728 * b, -0.1246 * r + 1.1329 * g - 0.0083 * b, -0.0182 * r - 0.1006 * g + 1.1187 * b].map((v) => Math.max(0, v)), top = Math.max(...l, 1e-6), m = soft(top), q = l.map((v) => v / top * m);
  // Lights far brighter than white lose colour, as they do on film
  const w = clamp((top - 1) / 6, 0, 1); return q.map((v) => clamp(code(v + (m - v) * w), 0, 1));
}
const N = 17, luts = new Map<Hdr, Lut | null>();
/** The table that puts this phone's colours right. It is made by showing the phone known HDR colours once and seeing what it turns them into, so a phone that already does it well is left alone. */
export function hdrLut(k: Hdr): Lut | null { if (!luts.has(k)) { let l: Lut | null = null; try { l = build(k); } catch { /* This phone cannot make HDR test pictures; its own colours stay */ } luts.set(k, l); } return luts.get(k)!; }
export const hdrPass = (k?: Hdr | ''): Pass[] => { const l = k && hdrLut(k); return l ? [{ t: 'lut', lut: l, amount: 1 }] : []; };
function build(k: Hdr): Lut {
  const cols: number[][] = []; for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) cols.push([r, g, b].map((v) => v / (N - 1) * (k === 'pq' ? 0.8 : 1)));
  const across = 72, S = 8, w = across * S, h = Math.ceil(cols.length / across) * S, d = new Uint16Array(w * h * 1.5); d.fill(64, 0, w * h); d.fill(512, w * h);
  cols.forEach(([r, g, b], i) => { const x = i % across * S, y = Math.floor(i / across) * S, l = 0.2627 * r + 0.678 * g + 0.0593 * b, cb = Math.round(512 + 896 * (b - l) / 1.8814), cr = Math.round(512 + 896 * (r - l) / 1.4746); for (let j = 0; j < S; j++) d.fill(Math.round(64 + 876 * l), (y + j) * w + x, (y + j) * w + x + S); for (let j = 0; j < S / 2; j++) for (const [o, v] of [[w * h, cb], [w * h * 1.25, cr]]) { const at = o + (y / 2 + j) * w / 2 + x / 2; d.fill(v, at, at + S / 2); } });
  const f = new VideoFrame(d, { format: 'I420P10' as VideoPixelFormat, codedWidth: w, codedHeight: h, timestamp: 0, colorSpace: { primaries: 'bt2020' as VideoColorPrimaries, transfer: k as VideoTransferCharacteristics, matrix: 'bt2020-ncl' as VideoMatrixCoefficients, fullRange: false } }), c = mk(w, h), x = ctx(c, true); x.drawImage(f, 0, 0); f.close(); const px = x.getImageData(0, 0, w, h).data;
  return fromPairs(cols.map((q, i) => { const o = ((Math.floor(i / across) * S + S / 2) * w + i % across * S + S / 2) * 4; return [[px[o] / 255, px[o + 1] / 255, px[o + 2] / 255], plain(k, q)]; }));
}
/** A colour table from examples of what went in and what should come out. */
export function fromPairs(ps: number[][][]): Lut {
  // Bright colours the phone squashed into the same value cannot be told apart again, so those examples count once, as their average
  const seen = new Map<number, number[]>(); for (const [a, b] of ps) { const id = a.reduce((t, v) => t * 128 + Math.round(v * 127), 0), q = seen.get(id) || [0, 0, 0, 0, 0, 0, 0]; for (let i = 0; i < 3; i++) { q[i] += a[i]; q[i + 3] += b[i]; } q[6]++; seen.set(id, q); }
  const P = [...seen.values()].map((q) => q.slice(0, 6).map((v) => v / q[6])), n = 25, data = new Uint8Array(n ** 3 * 4), K = 6; let o = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { const t = [r / (n - 1), g / (n - 1), b / (n - 1)], best: [number, number[]][] = []; for (const p of P) { const e = (p[0] - t[0]) ** 2 + (p[1] - t[1]) ** 2 + (p[2] - t[2]) ** 2; if (best.length < K || e < best[K - 1][0]) { let i = best.length < K ? best.length : K - 1; while (i && best[i - 1][0] > e) { best[i] = best[i - 1]; i--; } best[i] = [e, p]; } }
    let sum = 0; const v = [0, 0, 0]; for (const [e, p] of best) { const w = 1 / (e + 1e-5); sum += w; for (let i = 0; i < 3; i++) v[i] += w * (p[i + 3] - p[i]); } for (let i = 0; i < 3; i++) data[o++] = clamp(t[i] + v[i] / sum, 0, 1) * 255 + 0.5; data[o++] = 255; }
  return { n, data } as Lut;
}
