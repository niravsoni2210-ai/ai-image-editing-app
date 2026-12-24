import { Adjust, filterAdjust, isNeutral, neutral } from './params';
import { Pass, renderer } from './gl';
import { Area, buildMask, Seg, isObj, ObjId } from './mask';
import { clamp, ctx, fit, mk } from './canvas';
import { drawInk, drawLayers, Ink, Layer } from './layers';

export interface Geometry { rot: 0 | 1 | 2 | 3; flipX: boolean; flipY: boolean; angle: number; x: number; y: number; w: number; h: number }
export interface Local { id: string; name: string; area: Area; adjust: Adjust; on: boolean }
export interface PhotoDoc {
  base: string; // asset id of the current pixels; AI and heal write a new asset, everything else stays a parameter
  geo: Geometry; adjust: Adjust; filter: { id: string; amount: number }; locals: Local[];
  bg: { mode: 'none' | 'blur' | 'color' | 'clear'; amount: number; color: string; area: Area };
  layers: Layer[]; ink: Ink[];
}
export const newGeo = (): Geometry => ({ rot: 0, flipX: false, flipY: false, angle: 0, x: 0, y: 0, w: 1, h: 1 });
export const newDoc = (base: string): PhotoDoc => ({ base, geo: newGeo(), adjust: neutral(), filter: { id: '', amount: 100 }, locals: [],
  bg: { mode: 'none', amount: 50, color: '#f4f4f2', area: { ids: ['background'], strokes: [], expand: 0, feather: 4 } }, layers: [], ink: [] });

export const frameSize = (W: number, H: number, g: Geometry): [number, number] => (g.rot % 2 ? [H, W] : [W, H]);
/** Zoom needed so a straightened photo never shows blank corners. */
export const coverScale = (w: number, h: number, deg: number) => { const a = Math.abs(deg) * Math.PI / 180; return Math.cos(a) + Math.max(w / h, h / w) * Math.sin(a); };
export const outSize = (W: number, H: number, g: Geometry): [number, number] => { const [w, h] = frameSize(W, H, g); return [Math.max(1, Math.round(w * g.w)), Math.max(1, Math.round(h * g.h))]; };

function place(x: CanvasRenderingContext2D, W: number, H: number, g: Geometry, crop: boolean) {
  const [fw, fh] = frameSize(W, H, g); if (crop) x.translate(-g.x * fw, -g.y * fh);
  x.translate(fw / 2, fh / 2); x.rotate(g.angle * Math.PI / 180); const s = coverScale(fw, fh, g.angle); x.scale(s * (g.flipX ? -1 : 1), s * (g.flipY ? -1 : 1)); x.rotate(g.rot * Math.PI / 2); x.translate(-W / 2, -H / 2);
}
/** Maps a point in the visible output (0..1) back to the base photo (0..1). */
export function outToBase(px: number, py: number, W: number, H: number, g: Geometry): [number, number] {
  const c = mk(1, 1), x = ctx(c); place(x, W, H, g, true); const m = x.getTransform().inverse(), [ow, oh] = outSize(W, H, g); const p = m.transformPoint({ x: px * ow, y: py * oh }); return [p.x / W, p.y / H];
}

export interface RenderOpts { full?: boolean; hideLayers?: boolean; original?: boolean }
const maskCache = new WeakMap<Seg, Map<string, HTMLCanvasElement | null>>(); const noSeg = {} as Seg;
function cachedMask(area: Area, seg: Seg | null, w: number, h: number) {
  const k0 = seg || noSeg; let m = maskCache.get(k0); if (!m) maskCache.set(k0, (m = new Map())); const k = JSON.stringify(area) + fit(w, h, 1024);
  if (!m.has(k)) { if (m.size > 12) m.delete(m.keys().next().value!); m.set(k, buildMask(area, seg, w, h)); } return m.get(k)!;
}
const tight = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
/** A cut-out needs a firmer edge than a blur or colour change does. */
function tighten(m: HTMLCanvasElement) { let c = tight.get(m); if (c) return c; c = mk(m.width, m.height); const x = ctx(c, true), im = ctx(m, true).getImageData(0, 0, m.width, m.height), d = im.data; for (let i = 3; i < d.length; i += 4) { d[i] = clamp((d[i] / 255 - 0.12) / 0.45, 0, 1) * 255; d[i - 1] = d[i - 2] = d[i - 3] = 255; } x.putImageData(im, 0, 0); tight.set(m, c); return c; }
/** Soft edges still contain some of the old backdrop's colour. This pulls the subject's own colour outwards over them before the backdrop goes. */
function cleanEdges(src: HTMLCanvasElement, bg: HTMLCanvasElement) {
  const W = src.width, H = src.height, F = mk(W, H), x = ctx(F), u = Math.max(W, H) / 1024; x.drawImage(src, 0, 0); x.imageSmoothingQuality = 'high'; x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 5; i++) x.drawImage(bg, 0, 0, W, H);
  const b = mk(W, H), y = ctx(b); x.globalCompositeOperation = 'destination-over'; for (const r of [1.2, 2.5, 5, 10]) { y.globalCompositeOperation = 'copy'; y.filter = `blur(${r * u}px)`; y.drawImage(F, 0, 0); y.filter = 'none'; for (let i = 0; i < 6; i++) x.drawImage(b, 0, 0); } return F;
}
/** Every tapped object the document refers to. */
export const docObjects = (d: PhotoDoc): ObjId[] => [...new Set([...d.locals.flatMap((l) => l.area.ids), ...(d.bg.area.not || []), ...d.bg.area.ids].filter(isObj))];
/** Renders the document at the resolution of `src`. The same code path is used for preview and export. */
export function renderPhoto(src: HTMLCanvasElement, doc: PhotoDoc, seg: Seg | null, o: RenderOpts = {}): HTMLCanvasElement {
  const W = src.width, H = src.height, g = doc.geo; let img: HTMLCanvasElement = src;
  if (!o.original) {
    const P: Pass[] = []; const [bx, by] = outToBase(0.5, 0.5, W, H, g); const hw = g.rot % 2 ? g.h : g.w, hh = g.rot % 2 ? g.w : g.h; const vig: [number, number, number, number] = [bx, 1 - by, hw / 2, hh / 2];
    if (!isNeutral(doc.adjust)) P.push({ t: 'adjust', a: doc.adjust, vig });
    const f = filterAdjust(doc.filter.id); if (f && doc.filter.amount) P.push({ t: 'adjust', a: f, amount: doc.filter.amount / 100, vig });
    for (const l of doc.locals) if (l.on && !isNeutral(l.adjust)) { const m = cachedMask(l.area, seg, W, H); if (m) P.push({ t: 'adjust', a: l.adjust, mask: m }); }
    if (doc.bg.mode !== 'none') { const m = cachedMask(doc.bg.area, seg, W, H); if (m) { let bm = m; if (doc.bg.mode !== 'blur') { bm = tighten(m); const pre = P.splice(0); img = cleanEdges(pre.length ? renderer().run(src, W, H, pre) : src, bm); } P.push({ t: 'bg', mode: doc.bg.mode, amount: doc.bg.amount, color: doc.bg.color, mask: bm }); } }
    if (P.length) img = renderer().run(img, W, H, P);
  }
  const [w, h] = o.full ? frameSize(W, H, g) : outSize(W, H, g), out = mk(w, h), x = ctx(out); x.imageSmoothingQuality = 'high'; x.save(); place(x, W, H, g, !o.full); x.drawImage(img, 0, 0); x.restore();
  if (!o.full && !o.hideLayers && !o.original) { drawInk(x, doc.ink, w, h); drawLayers(x, doc.layers, w, h); } return out;
}
export const usesSeg = (d: PhotoDoc) => d.bg.mode !== 'none' || d.locals.some((l) => l.area.ids.length > 0);

/** Fits a crop box of the given pixel ratio inside the frame, keeping its centre where possible. */
export function cropToRatio(g: Geometry, fw: number, fh: number, ratio: number): Geometry {
  const cx = g.x + g.w / 2, cy = g.y + g.h / 2; let w = 1, h = fw / ratio / fh; if (h > 1) { h = 1; w = fh * ratio / fw; } return { ...g, w, h, x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h) };
}
