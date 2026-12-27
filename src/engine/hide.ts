import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'; import { getAsset } from '../db'; import { ctx, mk, uid } from './canvas'; import { onScreen } from './edits'; import { findFaces } from './face'; import type { Key, Place } from './keys'; import { Layer, newLayer } from './layers'; import { Spot, spotOf } from './reframe'; import { Clip, clipTime, Slot } from './video';
type Dot = { x: number; y: number; size: number; h: number };
/** A patch that hides what is under it. */
export const newHide = (over: Partial<Layer> = {}): Layer => ({ ...newLayer(uid(), 'shape', ''), shape: 'blur', hide: 'pixel', mask: 'circle', shadow: false, ar: 1, size: 0.3, ...over });
const FPS = 8;
/** Every face in a picture. Small ones are missed when the whole picture is shown at once, so enlarged pieces are searched too when deep is set. */
export async function allFaces(pic: HTMLCanvasElement, deep: boolean): Promise<Dot[]> {
  const w = pic.width, h = pic.height, long = Math.max(w, h), short = Math.min(w, h), out: Dot[] = [], add = (q: Dot) => { if (!out.some((o) => Math.hypot((o.x - q.x) * w, (o.y - q.y) * h) < Math.max(o.size, q.size) * long * 0.6)) out.push(q); }; (await findFaces(pic)).forEach((f) => add(spotOf(f, w / h))); if (!deep) return out; const part = mk(384, 384);
  for (const q of [short, short / 2]) { const nx = Math.ceil((w - q) / (q * 0.6)) + 1, ny = Math.ceil((h - q) / (q * 0.6)) + 1; for (let j = 0; j < ny; j++) for (let k = 0; k < nx; k++) { const x0 = nx > 1 ? (w - q) * k / (nx - 1) : 0, y0 = ny > 1 ? (h - q) * j / (ny - 1) : 0; ctx(part).drawImage(pic, x0, y0, q, q, 0, 0, 384, 384); for (const f of await findFaces(part)) { const s = spotOf(f, 1); add({ x: (x0 + s.x * q) / w, y: (y0 + s.y * q) / h, size: s.size * q / long, h: s.h * q / h }); } } } return out;
}
/** Joins the faces found at each moment into one path for each person. A face that is lost for up to a second and a half is the same person coming back. */
export function facePaths(seen: { t: number; fs: Dot[] }[]): Spot[][] {
  const all: Spot[][] = []; for (const { t, fs } of seen) { const free = new Set(all.filter((p) => t - p.at(-1)!.t < 1.5)), pairs = fs.flatMap((f) => [...free].map((p) => ({ f, p, d: Math.hypot(f.x - p.at(-1)!.x, f.y - p.at(-1)!.y) }))).sort((a, b) => a.d - b.d), done = new Set<Dot>(); for (const { f, p, d } of pairs) if (!done.has(f) && free.has(p) && d < Math.max(0.07, f.size * 1.3) + (t - p.at(-1)!.t) * 0.15) { p.push({ t, ...f }); done.add(f); free.delete(p); } for (const f of fs) if (!done.has(f)) all.push([{ t, ...f }]); } return all.filter((p) => p.length > 1);
}
/** Looks through the used part of a clip. */
export async function faceTracks(c: Clip, signal: AbortSignal, onP: (p: number) => void): Promise<Spot[][]> {
  const input = new Input({ source: new BlobSource(await getAsset(c.asset)), formats: ALL_FORMATS }), w = Math.min(960, c.vw), h = Math.round(w * c.vh / c.vw), full = mk(w, h), seen: { t: number; fs: Dot[] }[] = []; try { const v = (await input.getPrimaryVideoTrack())!, first = await v.getFirstTimestamp(), ts: number[] = []; for (let t = c.in; t < c.out; t += 1 / FPS) ts.push(Math.max(first, t)); let i = 0;
    for await (const f of new CanvasSink(v, { width: w, height: h, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(ts)) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); if (f) { ctx(full).drawImage(f.canvas, 0, 0, w, h); const fs = await allFaces(full, i % FPS === 0), was = seen.at(-1)?.fs || [];
      // Small faces that the quick look misses are looked for again right where they just were.
      for (const p of was) if (!fs.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < Math.max(q.size, p.size) * 1.2)) { const q = Math.min(Math.min(w, h), Math.max(120, p.size * Math.max(w, h) * 4)), part = mk(384, 384), x0 = Math.max(0, Math.min(w - q, p.x * w - q / 2)), y0 = Math.max(0, Math.min(h - q, p.y * h - q / 2)); ctx(part).drawImage(full, x0, y0, q, q, 0, 0, 384, 384); for (const g of await findFaces(part)) { const s = spotOf(g, 1), n = { x: (x0 + s.x * q) / w, y: (y0 + s.y * q) / h, size: s.size * q / Math.max(w, h), h: s.h * q / h }; if (!fs.some((o) => Math.hypot(o.x - n.x, o.y - n.y) < Math.max(o.size, n.size))) fs.push(n); } } seen.push({ t: ts[i], fs }); } onP(++i / ts.length); await new Promise((r) => setTimeout(r)); } } finally { input.dispose(); } return facePaths(seen);
}
/** The patch for one person: a little larger than the face, there half a second early and late. */
export function hidePath(s: Slot, path: Spot[], W: number, H: number): Layer | null {
  const c = s.clip, put = (p: Spot, src: number): Place => { const [x, y] = onScreen(c, src, p.x, p.y, W, H), a = onScreen(c, src, p.x, p.y - p.h! * 1.55, W, H), b = onScreen(c, src, p.x, p.y + p.h! * 1.35, W, H), top = onScreen(c, src, p.x, p.y - p.h! * 0.1, W, H); return { x: x + (top[0] - x), y: y + (top[1] - y), size: Math.hypot((a[0] - b[0]) * W, (a[1] - b[1]) * H) / Math.min(W, H), rot: 0, opacity: 1 }; };
  const at = (src: number) => s.start + clipTime(c, src), start = Math.max(s.start, at(Math.max(c.in, path[0].t - 0.5))), end = Math.min(s.end, at(Math.min(c.out, path.at(-1)!.t + 0.5))); if (end - start < 0.05) return null;
  const keys: Key<Place>[] = path.map((p) => ({ ...put(p, p.t), lin: true, t: at(p.t) - start })); return newHide({ ar: 0.86, start, end, anim: 'none', ...put(path[0], path[0].t), keys });
}
/** Patches for the faces in a photo. */
export const hideFaces = (fs: Dot[], w: number, h: number): Layer[] => fs.map((f) => newHide({ ar: 0.86, x: f.x, y: f.y - f.h * 0.1, size: f.h * 2.9 * h / Math.min(w, h) }));
