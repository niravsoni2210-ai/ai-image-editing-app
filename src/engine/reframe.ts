import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'; import { getAsset } from '../db'; import { clamp, ctx, mk } from './canvas'; import { onScreen } from './edits'; import { Face, faceSize, findFaces } from './face'; import type { Cam, Key } from './keys'; import type { Clip } from './video';
/** Where the person is at a moment of the footage, 0..1 of its width and height. */
export interface Spot { t: number; x: number; y: number; size?: number; h?: number } // h = half the height of the face
const FPS = 4;
/** The face to stay with: near where it was, and large. After a second without it, the largest one. */
export function chooseFace<F extends { x: number; y: number; size: number }>(fs: F[], last: Spot | null, t: number): F | null { const top = Math.max(...fs.map((f) => f.size)), near = last && t - last.t < 1.01 ? fs.filter((f) => f.size > top * 0.4 && Math.hypot(f.x - last.x, f.y - last.y) < 0.18).sort((a, b) => Math.hypot(a.x - last.x, a.y - last.y) - Math.hypot(b.x - last.x, b.y - last.y))[0] : undefined; return near || fs.find((f) => f.size === top) || null; }
export async function findPerson(c: Clip, signal: AbortSignal, onP: (p: number) => void): Promise<Spot[]> {
  const out: Spot[] = [], input = new Input({ source: new BlobSource(await getAsset(c.asset)), formats: ALL_FORMATS }), w = Math.min(1280, c.vw), h = Math.round(w * c.vh / c.vw), full = mk(w, h), part = mk(384, 384), long = Math.max(w, h), short = Math.min(w, h); let searched = -9;
  // The face finder misses faces smaller than about a tenth of what it is shown, so it is also shown enlarged pieces.
  const look = async (x0: number, y0: number, s: number) => { x0 = clamp(x0, 0, Math.max(0, w - s)); y0 = clamp(y0, 0, Math.max(0, h - s)); ctx(part).drawImage(full, x0, y0, s, s, 0, 0, 384, 384); return (await findFaces(part)).map((q) => spotOf(q, 1)).map((q) => ({ x: (x0 + q.x * s) / w, y: (y0 + q.y * s) / h, size: q.size * s / long, h: q.h * s / h })); };
   try { const v = (await input.getPrimaryVideoTrack())!, first = await v.getFirstTimestamp(), ts: number[] = []; for (let t = c.in; t < c.out; t += 1 / FPS) ts.push(Math.max(first, t)); let i = 0;
    for await (const f of new CanvasSink(v, { width: w, height: h, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(ts)) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); const t = ts[i++]; if (f) { ctx(full).drawImage(f.canvas, 0, 0, w, h); const last = out.at(-1) || null; let fs: { x: number; y: number; size: number; h: number }[] = [];
      if (last?.size && last.size < 0.1 && t - last.t < 1.01) { const q = clamp(last.size * long * 5, 120, short); fs = await look(last.x * w - q / 2, last.y * h - q / 2, q); } if (!fs.length) fs = (await findFaces(full)).map((q) => spotOf(q, w / h));
      if (!fs.length && t - searched >= 0.99) { searched = t; for (const q of [short, short / 2]) { if (fs.length) break; const nx = Math.ceil((w - q) / (q * 0.6)) + 1, ny = Math.ceil((h - q) / (q * 0.6)) + 1; for (let j = 0; j < ny; j++) for (let k = 0; k < nx; k++) fs.push(...await look(nx > 1 ? (w - q) * k / (nx - 1) : 0, ny > 1 ? (h - q) * j / (ny - 1) : 0, q)); } }
      const p = fs.length ? chooseFace(fs, last, t) : null; if (p) { out.push({ t, ...p }); searched = -9; } } onP(i / ts.length); await new Promise((r) => setTimeout(r)); } } finally { input.dispose(); } return out;
}
export const spotOf = (f: Face, ar: number) => ({ x: (f[234][0] + f[454][0]) / 2, y: (f[10][1] + f[152][1]) / 2, size: faceSize(f, ar), h: (f[152][1] - f[10][1]) / 2 });
/** Camera moves that keep the person in view without chasing every nod: still while they stay put, a glide when they walk, and a jump where the footage itself cuts to somewhere else. */
export function steadyPath(ps: Spot[]): Spot[] {
  const shots: Spot[][] = []; for (const p of ps) { const s = shots.at(-1), l = s?.at(-1); if (l && Math.hypot(p.x - l.x, p.y - l.y) < 0.16) s!.push(p); else shots.push([p]); }
  const real = shots.filter((s, i) => s.length > 2 || shots.length === 1 || (i === shots.length - 1 && s.length > 1)), out: Spot[] = []; const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
  real.forEach((s, k) => { const from = out.length ? s[0].t - 0.5 / FPS : s[0].t, xs = s.map((p) => p.x), ys = s.map((p) => p.y), still = Math.max(...xs) - Math.min(...xs) < 0.07 && Math.max(...ys) - Math.min(...ys) < 0.12, end = real[k + 1] ? real[k + 1][0].t - 0.5 / FPS - 0.02 : s.at(-1)!.t;
    if (still) { const x = mid(xs), y = mid(ys); out.push({ t: from, x, y }); if (end > from + 0.01) out.push({ t: end, x, y }); return; }
    const soft = s.map((p) => { let x = 0, y = 0, n = 0; for (const q of s) { const g = Math.exp(-0.5 * ((q.t - p.t) / 0.6) ** 2); x += q.x * g; y += q.y * g; n += g; } return { t: p.t, x: x / n, y: y / n }; }); soft[0].t = from; out.push(...soft.filter((_, i) => i % 2 === 0 && i < soft.length - 1), { ...soft.at(-1)!, t: Math.max(end, soft.at(-1)!.t) }); }); return out;
}
/** Turns the path into camera keyframes, never showing past the edge of the picture. Null when the frame already shows the whole picture. */
export function camFor(c0: Clip, path: Spot[], W: number, H: number): { fit: 'cover'; motion: 'none'; zoom: number; px: number; py: number; keys: Key<Cam>[] } | null {
  if (!path.length) return null; const c: Clip = { ...c0, fit: 'cover', motion: 'none', px: 0, py: 0, keys: undefined }, box = (t: number) => { const q = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => onScreen(c, t, x, y, W, H)); return [Math.min(...q.map((p) => p[0])), Math.max(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1])), Math.max(...q.map((p) => p[1]))]; };
  const b0 = box(path[0].t); if (b0[1] - b0[0] < 1.02 && b0[3] - b0[2] < 1.02) return null;
  const keys = path.map((p): Key<Cam> => { const [x0, x1, y0, y1] = box(p.t), [sx, sy] = onScreen(c, p.t, p.x, p.y, W, H); return { t: p.t, lin: true, zoom: c.zoom, px: clamp(0.5 - sx, 1 - x1, -x0), py: clamp(0.4 - sy, 1 - y1, -y0) }; }), lean = keys.filter((k, i) => { const a = keys[i - 1], z = keys[i + 1]; return !a || !z || [a, z].some((q) => Math.abs(q.px - k.px) > 1e-4 || Math.abs(q.py - k.py) > 1e-4); });
  const { t: _t, lin: _l, ...still } = lean[0]; return { fit: 'cover', motion: 'none', ...still, keys: lean.every((k) => Math.abs(k.px - still.px) < 1e-4 && Math.abs(k.py - still.py) < 1e-4) ? [] : lean };
}
