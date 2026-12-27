import type { ImageSegmenter, InteractiveSegmenterLegacy } from '@mediapipe/tasks-vision';
import { clamp, ctx, fit, mk, scaled } from './canvas';

/** Model classes: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 accessories. */
export const AREAS = [
  { id: 'hair', label: 'Hair', cls: [1], words: 'hair' }, { id: 'face', label: 'Face', cls: [3], words: 'face' },
  { id: 'skin', label: 'Skin', cls: [2, 3], words: 'skin' }, { id: 'clothes', label: 'Clothes', cls: [4], words: 'clothes' }, { id: 'body', label: 'Arms and neck', cls: [2], words: 'arms and neck' },
  { id: 'person', label: 'Person', cls: [1, 2, 3, 4, 5], words: 'person' }, { id: 'background', label: 'Background', cls: [0], words: 'background' },
] as const;
export type KnownId = (typeof AREAS)[number]['id'];
/** An object the user tapped, named by the tapped point, so it can be found again after reopening or after another edit. */
export type ObjId = `at:${string}`; export type AreaId = KnownId | ObjId; export const isObj = (id: string): id is ObjId => id.startsWith('at:');
export interface Stroke { mode: 'add' | 'erase'; size: number; pts: number[] } // size relative to long edge, points 0..1
export interface Area { ids: AreaId[]; strokes: Stroke[]; expand: number; feather: number; not?: ObjId[]; keepFace?: boolean; polys?: number[][][] } // not = objects to leave out; keepFace = extra room never spreads onto the face; polys = drawn outlines, each a ring and the holes in it
export const emptyArea = (ids: AreaId[] = []): Area => ({ ids, strokes: [], expand: 0, feather: 4 });
export interface Seg { w: number; h: number; masks: Float32Array[]; guide: HTMLCanvasElement; objs?: Record<string, { w: number; h: number; m: Float32Array }> }

const WORDS: [KnownId, RegExp][] = [
  ['hair', /\b(hair\w*|bangs|fringe|ponytail|braids?|bald|curls?|curly)\b/i],
  ['face', /\b(face|beard|mou?stache|stubble|eyes?|eyebrows?|lips?|lipstick|make-?up|smile|teeth|nose|wrinkles?)\b/i],
  ['skin', /\b(skin|tan|tanned|arms?|hands?|tattoos?|complexion)\b/i],
  ['clothes', /\b(cloth\w*|t-?shirt|shirt|dress|outfit|jacket|coat|suit|hoodie|sweater|jeans|pants|trousers|skirt|saree|sari|kurta|blazer|uniform)\b/i],
  ['background', /\b(background|backdrop|sky|scenery|wall|behind)\b/i],
];
export const areasFromCommand = (t: string): KnownId[] => WORDS.filter(([, r]) => r.test(t)).map(([id]) => id);
/** Edits that grow past the current outline need room around it. */
export const needsRoom = (t: string) => /\b(long|longer|volume|bigger|fuller|afro|curl\w*|beard|add|hat|wavy|ponytail|bun)\b/i.test(t);

/** The face stays untouched unless the edit is about the face, or about hair that falls over it. */
export const keepsFace = (ids: AreaId[], t: string) => !ids.some((i) => i === 'face' || i === 'skin' || i === 'person') && !/\b(bangs|fringe|face|beard|mou?stache|glasses|sunglasses|mask|make-?up)\b/i.test(t);

export const visionFiles = async () => (await import('@mediapipe/tasks-vision')).FilesetResolver.forVisionTasks(new URL('./wasm', location.href).href.replace(/\/$/, ''));
let segP: Promise<ImageSegmenter> | null = null;
const getSegmenter = () => (segP ??= (async () => {
  const { ImageSegmenter } = await import('@mediapipe/tasks-vision'), f = await visionFiles();
  return ImageSegmenter.createFromOptions(f, { baseOptions: { modelAssetPath: './models/selfie_multiclass_256x256.tflite', delegate: 'CPU' }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
})().catch((e) => { segP = null; throw e; }));
/** Boxes around the skin of faces, also those seen from the side, which the face finder misses. Biggest first, in parts of the picture, 0 to 1. ms = what the model sees in each place, in its own order. Food, wood and animals can look like skin to it, but then it is less sure, sees an object there too, or finds no hair or neck beside it. */
export function blobs(ms: ArrayLike<number>[], w: number, h: number, least = 0.0012): { x: number; y: number; w: number; h: number }[] {
  const m = ms[3], seen = new Uint8Array(w * h), out: { x: number; y: number; w: number; h: number }[] = []; for (let s = 0; s < w * h; s++) { if (seen[s] || m[s] < 0.5) continue; const q = [s]; seen[s] = 1; let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0, sure = 0; while (q.length) { const i = q.pop()!, x = i % w, y = (i - x) / w; n++; sure += m[i]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { const j = b * w + a; if (a >= 0 && b >= 0 && a < w && b < h && !seen[j] && m[j] >= 0.5) { seen[j] = 1; q.push(j); } } } if (n < least * w * h || sure / n < 0.8) continue; const g = Math.round(Math.max(x1 - x0, y1 - y0) / 2); let near = 0, thing = 0, all = 0; for (let y = Math.max(0, y0 - g); y <= Math.min(h - 1, y1 + g); y++) for (let x = Math.max(0, x0 - g); x <= Math.min(w - 1, x1 + g); x++) { const i = y * w + x; near += ms[1][i] + ms[2][i]; thing += ms[5][i]; all++; } if (near / all > 0.065 && thing / all < 0.06) out.push({ x: (x0 + x1 + 1) / 2 / w, y: (y0 + y1 + 1) / 2 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h }); } return out.sort((a, b) => b.w * b.h - a.w * a.h);
}
export async function faceSkin(img: HTMLCanvasElement) { const s = await getSegmenter(), small = mk(256, 256); ctx(small).drawImage(img, 0, 0, 256, 256); const r = s.segment(small), m = r.confidenceMasks!, b = blobs(m.map((q) => q.getAsFloat32Array()), m[0].width, m[0].height); r.close(); return b; }
export async function segment(img: HTMLCanvasElement): Promise<Seg> {
  const s = await getSegmenter(); const [w, h] = fit(img.width, img.height, 512); const small = mk(w, h); ctx(small).drawImage(img, 0, 0, w, h);
  const r = s.segment(small), ms = r.confidenceMasks!; const masks = ms.map((m) => Float32Array.from(m.getAsFloat32Array())); const out = { w: ms[0].width, h: ms[0].height }; r.close();
  const [gw, gh] = fit(img.width, img.height, 768); const guide = mk(gw, gh); ctx(guide).drawImage(img, 0, 0, gw, gh); return { ...out, masks, guide };
}

let objP: Promise<InteractiveSegmenterLegacy> | null = null;
const getPicker = () => (objP ??= (async () => { const { InteractiveSegmenterLegacy } = await import('@mediapipe/tasks-vision'), f = await visionFiles();
  return InteractiveSegmenterLegacy.createFromOptions(f, { baseOptions: { modelAssetPath: './models/magic_touch.tflite', delegate: 'CPU' }, outputCategoryMask: false, outputConfidenceMasks: true }); })().catch((e) => { objP = null; throw e; }));
/** Keeps only the piece that was tapped, so reflections and look-alikes elsewhere are not picked up. */
export function connected(m: Float32Array, w: number, h: number, x: number, y: number): Float32Array {
  const seen = new Uint8Array(m.length), q: number[] = [], cx = Math.min(w - 1, Math.floor(x * w)), cy = Math.min(h - 1, Math.floor(y * h)), r = Math.round(Math.max(w, h) / 40); const push = (i: number) => { if (!seen[i] && m[i] > 0.5) { seen[i] = 1; q.push(i); } };
  for (let j = Math.max(0, cy - r); j <= Math.min(h - 1, cy + r); j++) for (let i = Math.max(0, cx - r); i <= Math.min(w - 1, cx + r); i++) push(j * w + i);
  while (q.length) { const i = q.pop()!, a = i % w; if (a) push(i - 1); if (a < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < m.length - w) push(i + w); }
  const near = box(Float32Array.from(seen), w, h, 2); return m.map((v, i) => (near[i] > 0.01 ? v : 0));
}
/** Gaps fully enclosed by the object, largest first, each with its most central pixel. Specks are filled in straight away. */
export function holes(m: Float32Array, w: number, h: number): { px: number[]; at: number }[] {
  const seen = new Uint8Array(m.length), out: { px: number[]; at: number }[] = [], speck = m.length * 0.0004;
  for (let st = 0; st < m.length; st++) { if (seen[st] || m[st] > 0.5) continue; const px = [st]; seen[st] = 1; let edge = false;
    for (let k = 0; k < px.length; k++) { const i = px[k], a = i % w; if (!a || a === w - 1 || i < w || i >= m.length - w) edge = true; for (const j of [a ? i - 1 : -1, a < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < m.length && !seen[j] && m[j] <= 0.5) { seen[j] = 1; px.push(j); } }
    if (edge) continue; if (px.length < speck) { for (const i of px) m[i] = 1; continue; }
    const inside = new Set(px); let at = px[0], best = -1; for (let k = 0; k < px.length; k += Math.ceil(px.length / 400)) { const i = px[k]; let d = 1; while (inside.has(i - d) && inside.has(i + d) && inside.has(i - d * w) && inside.has(i + d * w)) d++; if (d > best) { best = d; at = i; } } out.push({ px, at }); }
  return out.sort((a, b) => b.px.length - a.px.length);
}
/** True when what was found inside a gap also covers a good share of the object around it, and does not spill outside both. */
export function samePart(obj: Float32Array, found: Float32Array, gap: number[]) { const g = new Uint8Array(obj.length); for (const i of gap) g[i] = 1; let own = 0, both = 0, spill = 0, all = 0, inGap = 0; for (let i = 0; i < obj.length; i++) { const f = found[i] > 0.5; if (obj[i] > 0.5) own++; if (!f) continue; all++; if (g[i]) inGap++; else if (obj[i] > 0.5) both++; else spill++; } return inGap > gap.length * 0.5 && spill < all * 0.15 && (both > own * 0.25 || inGap + both > all * 0.9); }
/** Adds the outline of each tapped object to a segmentation. Returns the same object when nothing was missing. */
export async function withObjects(img: HTMLCanvasElement, seg: Seg, ids: ObjId[]): Promise<Seg> {
  const need = ids.filter((id) => !seg.objs?.[id]); if (!need.length) return seg; const s = await getPicker(), small = scaled(img, 768), objs = { ...seg.objs };
  for (const id of need) { const [x, y] = id.slice(3).split(',').map(Number), ask = (px: number, py: number) => { const r = s.segment(small, { keypoint: { x: clamp(px, 0, 1), y: clamp(py, 0, 1) } }), m = r.confidenceMasks!.at(-1)!, o = { w: m.width, h: m.height, m: Float32Array.from(m.getAsFloat32Array()) }; r.close(); return o; }, o: { w: number; h: number; m: Float32Array } = ask(x, y); o.m = connected(o.m, o.w, o.h, x, y);
    // A gap inside the object may be part of it (coffee in a cup) or real background (inside the handle). Ask what is there, and fill only the first kind.
    for (const g of holes(o.m, o.w, o.h).slice(0, 4)) { const q = ask((g.at % o.w + 0.5) / o.w, (Math.floor(g.at / o.w) + 0.5) / o.h); if (samePart(o.m, q.m, g.px)) for (const i of g.px) o.m[i] = 1; }
    objs[id] = o; }
  return { ...seg, objs };
}
/** The already selected object under a point, if any. */
export const objectAt = (seg: Seg | null, ids: ObjId[], x: number, y: number) => ids.find((id) => { const o = seg?.objs?.[id]; return o && o.m[Math.min(o.h - 1, Math.floor(y * o.h)) * o.w + Math.min(o.w - 1, Math.floor(x * o.w))] > 0.5; });

function box(a: Float32Array, w: number, h: number, r: number): Float32Array {
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) { let s = 0; const k = y * w; for (let x = -r; x < w; x++) { if (x + r < w) s += a[k + x + r]; if (x - r - 1 >= 0) s -= a[k + x - r - 1]; if (x >= 0) t[k + x] = s / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1); } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y < h; y++) { if (y + r < h) s += t[(y + r) * w + x]; if (y - r - 1 >= 0) s -= t[(y - r - 1) * w + x]; if (y >= 0) o[y * w + x] = s / (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1); } }
  return o;
}
/** Guided filter: snaps the coarse 256px model mask to real edges in the photo (hair strands, collars). */
export function guided(I: Float32Array, p: Float32Array, w: number, h: number, r: number, eps: number) {
  const n = I.length, mI = box(I, w, h, r), mp = box(p, w, h, r), II = new Float32Array(n), Ip = new Float32Array(n);
  for (let i = 0; i < n; i++) { II[i] = I[i] * I[i]; Ip[i] = I[i] * p[i]; } const cI = box(II, w, h, r), cp = box(Ip, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n); for (let i = 0; i < n; i++) { a[i] = (cp[i] - mI[i] * mp[i]) / (cI[i] - mI[i] * mI[i] + eps); b[i] = mp[i] - a[i] * mI[i]; }
  const ma = box(a, w, h, r), mb = box(b, w, h, r); for (let i = 0; i < n; i++) mb[i] = ma[i] * I[i] + mb[i]; return mb;
}
const cache = new WeakMap<Seg, Map<string, { c: HTMLCanvasElement; cov: number }>>();
const layerOf = (w: number, h: number, W: number, H: number, at: (i: number) => number) => {
  const im = new ImageData(w, h); for (let i = 0; i < w * h; i++) im.data[i * 4 + 3] = clamp(at(i), 0, 1) * 255; const sm = mk(w, h); ctx(sm).putImageData(im, 0, 0);
  const c = mk(W, H), x = ctx(c, true); x.imageSmoothingQuality = 'high'; x.drawImage(sm, 0, 0, W, H); return x.getImageData(0, 0, W, H).data;
};
function idsMask(seg: Seg, ids: AreaId[], not: ObjId[] = []) {
  let m = cache.get(seg); if (!m) cache.set(seg, (m = new Map())); const key = [...ids].sort().join('|') + '!' + [...not].sort().join('|'); const hit = m.get(key); if (hit) return hit;
  const { w, h, masks, guide } = seg, cls = classesOf(ids), c = mk(guide.width, guide.height), x = ctx(c, true), n = c.width * c.height, I = new Float32Array(n), p = new Float32Array(n);
  if (cls.length) { const d = layerOf(w, h, c.width, c.height, (i) => cls.reduce((v: number, k) => v + masks[k][i], 0)); for (let i = 0; i < n; i++) p[i] = d[i * 4 + 3] / 255; }
  for (const [list, sub] of [[ids.filter(isObj), false], [not, true]] as const) for (const id of list) { const o = seg.objs?.[id]; if (!o) continue; const d = layerOf(o.w, o.h, c.width, c.height, (i) => o.m[i]); for (let i = 0; i < n; i++) { const v = d[i * 4 + 3] / 255; p[i] = sub ? p[i] * (1 - v) : Math.max(p[i], v); } }
  const md = x.createImageData(c.width, c.height), gd = ctx(guide, true).getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < n; i++) I[i] = (gd[i * 4] * 0.3 + gd[i * 4 + 1] * 0.59 + gd[i * 4 + 2] * 0.11) / 255;
  const q = guided(I, p, c.width, c.height, Math.max(3, Math.round(Math.max(c.width, c.height) / 96)), 4e-4); let on = 0;
  for (let i = 0; i < n; i++) { const v = clamp((q[i] - 0.15) / 0.7, 0, 1); if (v > 0.5) on++; md.data[i * 4] = md.data[i * 4 + 1] = md.data[i * 4 + 2] = 255; md.data[i * 4 + 3] = v * 255; }
  x.putImageData(md, 0, 0); const r = { c, cov: on / n }; m.set(key, r); return r;
}
export const coverage = (seg: Seg | null, ids: AreaId[]) => (seg && ids.length ? idsMask(seg, ids).cov : 0);
const classesOf = (ids: AreaId[]) => [...new Set(ids.flatMap((id) => [...(AREAS.find((a) => a.id === id)?.cls || [])]))].sort();
/** Blur that treats the picture's border as continuing outwards; otherwise every mask would fade along the edge of the photo. */
const blurred = (s: HTMLCanvasElement, px: number) => {
  const W = s.width, H = s.height, p = Math.ceil(px * 3) + 1, b = mk(W + 2 * p, H + 2 * p), y = ctx(b); y.imageSmoothingEnabled = false;
  for (const [sx, sw, dx, dw] of [[0, 1, 0, p], [0, W, p, W], [W - 1, 1, p + W, p]]) for (const [sy, sh, dy, dh] of [[0, 1, 0, p], [0, H, p, H], [H - 1, 1, p + H, p]]) y.drawImage(s, sx, sy, sw, sh, dx, dy, dw, dh);
  const c = mk(W, H), x = ctx(c, true); x.filter = `blur(${px}px)`; x.drawImage(b, -p, -p); x.filter = 'none'; return c; // the caller draws on this canvas next, and that must not be blurred too
};

/** White canvas whose alpha is the area, or null when the area is empty. */
export function buildMask(area: Area, seg: Seg | null, W: number, H: number): HTMLCanvasElement | null {
  const hasSeg = !!seg && area.ids.length > 0; if (!hasSeg && !area.polys?.length && !area.strokes.some((s) => s.mode === 'add')) return null;
  const [w, h] = fit(W, H, 1024), long = Math.max(w, h); let m = mk(w, h);
  if (hasSeg) {
    ctx(m).drawImage(idsMask(seg!, area.ids, area.not).c, 0, 0, w, h);
    if (area.expand > 0) { const px = area.expand / 100 * 0.1 * long, b = blurred(m, px), x = ctx(b, true), im = x.getImageData(0, 0, w, h), d = im.data; for (let i = 3; i < d.length; i += 4) { d[i] = clamp((d[i] - 13) * 6.7, 0, 255); d[i - 1] = d[i - 2] = d[i - 3] = 255; } x.putImageData(im, 0, 0);
      if (area.keepFace && idsMask(seg!, ['face']).cov > 0.002) { // the face, drawn in a little so the hairline can still blend
        const f = mk(w, h), fx = ctx(f, true); fx.drawImage(idsMask(seg!, ['face']).c, 0, 0, w, h); const fi = fx.getImageData(0, 0, w, h); for (let i = 3; i < fi.data.length; i += 4) fi.data[i] = fi.data[i] > 90 ? 255 : 0; fx.putImageData(fi, 0, 0); // the detector is rarely fully sure, so decide yes or no first
        const k = blurred(f, 0.012 * long), kx = ctx(k, true), ki = kx.getImageData(0, 0, w, h), q = ki.data; for (let i = 3; i < q.length; i += 4) q[i] = clamp((q[i] - 178) * 5, 0, 255); kx.putImageData(ki, 0, 0); x.globalCompositeOperation = 'destination-out'; x.drawImage(k, 0, 0); x.globalCompositeOperation = 'source-over'; }
      m = b; }
  }
  const x = ctx(m); x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.lineCap = x.lineJoin = 'round';
  for (const rings of area.polys || []) { x.beginPath(); for (const p of rings) { for (let i = 0; i < p.length; i += 2) x.lineTo(p[i] * w, p[i + 1] * h); x.closePath(); if (rings.length > 1 && p !== rings.at(-1)) { const q = rings[rings.indexOf(p) + 1]; x.moveTo(q[0] * w, q[1] * h); } } x.fill('evenodd'); }
  for (const s of area.strokes) {
    x.globalCompositeOperation = s.mode === 'add' ? 'source-over' : 'destination-out'; x.lineWidth = s.size * long; x.beginPath(); x.moveTo(s.pts[0] * w, s.pts[1] * h);
    for (let i = 2; i < s.pts.length; i += 2) x.lineTo(s.pts[i] * w, s.pts[i + 1] * h); if (s.pts.length === 2) x.lineTo(s.pts[0] * w + 0.01, s.pts[1] * h); x.stroke();
  }
  return area.feather > 0 ? blurred(m, area.feather / 100 * 0.04 * long) : m;
}
export function maskBounds(m: HTMLCanvasElement): { x: number; y: number; w: number; h: number } | null {
  const c = mk(...fit(m.width, m.height, 256)); const x = ctx(c, true); x.drawImage(m, 0, 0, c.width, c.height); const d = x.getImageData(0, 0, c.width, c.height).data;
  let a = 1e9, b = 1e9, e = -1, f = -1; for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) if (d[(j * c.width + i) * 4 + 3] > 8) { a = Math.min(a, i); e = Math.max(e, i); b = Math.min(b, j); f = Math.max(f, j); }
  return e < 0 ? null : { x: a / c.width, y: b / c.height, w: (e - a + 1) / c.width, h: (f - b + 1) / c.height };
}

/** The people a photo is about: the largest one and everybody at least a third as large. 1 = part of them. Nothing when nobody is large enough. */
export function mainPeople(masks: ArrayLike<number>[], w: number, h: number): Uint8Array | null {
  const seen = new Uint8Array(w * h), all: number[][] = []; for (let s = 0; s < w * h; s++) { if (seen[s] || masks[0][s] >= 0.5) continue; const q = [s]; seen[s] = 1; for (let k = 0; k < q.length; k++) { const i = q[k], x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && masks[0][j] < 0.5) { seen[j] = 1; q.push(j); } } all.push(q); }
  const top = Math.max(0, ...all.map((q) => q.length)); if (top < w * h * 0.03) return null; const o = new Uint8Array(w * h); for (const q of all) if (q.length > top * 0.34) for (const i of q) o[i] = 1; return o;
}
/** How much of the photo as it was to keep, 0 to 1, after AI took people out: all of a person who is still there, a little inside their outline, and nothing of the rest. So somebody who stood right behind them leaves no trace. */
export function whoStayed(before: Pick<Seg, 'w' | 'h' | 'masks'>, after: Pick<Seg, 'w' | 'h' | 'masks'>): Float32Array { const { w, h } = before, m = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, k = Math.min(after.h - 1, Math.floor((y + 0.5) / h * after.h)) * after.w + Math.min(after.w - 1, Math.floor((x + 0.5) / w * after.w)); m[i] = before.masks[0][i] < 0.5 && after.masks[0][k] < 0.5 ? 1 : 0; } const near = box(m, w, h, Math.max(1, Math.round(w / 128))); for (let i = 0; i < m.length; i++) m[i] = clamp(near[i] * 2.4 - 1.4, 0, 1); return m; }
/** The part that may come from the AI: everything but the people who stayed. Nothing when nobody is left. */
export function aroundPeople(before: Seg, after: Seg, W: number, H: number): HTMLCanvasElement | null {
  const m = whoStayed(before, after); if (!m.some((v) => v > 0.5)) return null; const im = new ImageData(before.w, before.h); for (let i = 0; i < m.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = 255 * (1 - m[i]); } const s = mk(before.w, before.h), c = mk(W, H), x = ctx(c); ctx(s).putImageData(im, 0, 0); x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, W, H); return c;
}
