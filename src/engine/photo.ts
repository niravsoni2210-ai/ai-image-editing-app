import { Adjust, isNeutral, neutral } from './params'; import { lookPasses, pic } from './media'; import type { Field } from './reshape'; import type { Part } from './face';
import { Pass, renderer } from './gl';
import { Area, buildMask, Seg, isObj, ObjId } from './mask';
import { clamp, ctx, fit, mk, scaled } from './canvas';
import { drawInk, drawLayers, Ink, Layer, layerAssets } from './layers'; import { lutOf, preload } from './media';

export interface Geometry { rot: 0 | 1 | 2 | 3; flipX: boolean; flipY: boolean; angle: number; x: number; y: number; w: number; h: number; pv?: number; ph?: number } // pv, ph: perspective, -100..100, as seen on screen
/** Space around the photo: a border, or a wider canvas for a given shape. */
export interface Pad { ratio: number; border: number; round: number; low: boolean; fill: 'color' | 'blur'; color: string }
/** Lens blur: everything outside a band or a circle. x and y are on the base photo. */
export interface Lens { kind: 'band' | 'circle'; x: number; y: number; size: number; amount: number; angle: number }
export interface Local { id: string; name: string; area: Area; adjust: Adjust; on: boolean; make?: { part: Part; v: number; color: string } } // make: put there by the make-up tool
export interface PhotoDoc {
  base: string; // asset id of the current pixels; AI and heal write a new asset, everything else stays a parameter
  geo: Geometry; adjust: Adjust; filter: { id: string; amount: number }; locals: Local[];
  bg: { mode: 'none' | 'blur' | 'color' | 'clear' | 'pic'; amount: number; color: string; area: Area; pic?: string };
  layers: Layer[]; ink: Ink[]; pad?: Pad; lens?: Lens;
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
  const c = mk(1, 1), x = ctx(c); place(x, W, H, g, true); const m = x.getTransform().inverse(), [ow, oh] = outSize(W, H, g); const p = m.transformPoint({ x: px * ow, y: py * oh }), k = tilt(g); if (!k) return [p.x / W, p.y / H];
  const X = p.x / W * 2 - 1, Y = p.y / H * 2 - 1, w = 1 + k[0] * X + k[1] * Y, s = 1 - Math.abs(k[0]) - Math.abs(k[1]); return [(s * X / w + 1) / 2, (s * Y / w + 1) / 2];
}
/** The on-screen perspective turned into the photo's own axes, before rotation and flips. */
function tilt(g: Geometry): [number, number] | null { let a = (g.ph || 0) / 100 * 0.3 * (g.flipX ? -1 : 1), b = (g.pv || 0) / 100 * 0.3 * (g.flipY ? -1 : 1); if (!a && !b) return null; for (let i = 0; i < g.rot; i++) [a, b] = [b, -a]; return [a, b]; }
/** The same mapping for the renderer, whose y axis points up. Scaled so that no blank corners show. */
function warpPass(g: Geometry): Pass[] { const k = tilt(g); if (!k) return []; const [a, b] = k, s = 1 - Math.abs(a) - Math.abs(b), c = (1 - a + b - s) / 2; return [{ t: 'warp', m: [s + a, a, 2 * a, -b, s - b, -2 * b, c, c, 1 - a + b] }]; }
export const newPad = (): Pad => ({ ratio: 0, border: 0, round: 0, low: false, fill: 'color', color: '#ffffff' });
/** Canvas size with its border, and where the photo sits on it, in pixels. */
export function padBox(w: number, h: number, p?: Pad) { if (!p) return { W: w, H: h, x: 0, y: 0 }; const s = Math.min(w, h), b = p.border / 100 * 0.2 * s, iw = w + 2 * b, ih = h + 2 * b + (p.low ? 0.16 * s : 0); let W = iw, H = ih; if (p.ratio) { if (iw / ih < p.ratio) W = ih * p.ratio; else H = iw / p.ratio; } return { W: Math.round(W), H: Math.round(H), x: Math.round((W - w) / 2), y: Math.round((H - ih) / 2 + b) }; }
/** Final size of the picture, with its border. */
export const docSize = (W: number, H: number, d: PhotoDoc): [number, number] => { const [w, h] = outSize(W, H, d.geo), b = padBox(w, h, d.pad); return [b.W, b.H]; };
/** Like outToBase, for a picture that may have a border. */
export const docToBase = (px: number, py: number, W: number, H: number, d: PhotoDoc): [number, number] => { const [w, h] = outSize(W, H, d.geo), b = padBox(w, h, d.pad); return outToBase((px * b.W - b.x) / w, (py * b.H - b.y) / h, W, H, d.geo); };
/** Files a photo project needs besides its base. */
export const photoAssets = (d: PhotoDoc) => [...layerAssets(d.layers), ...(d.bg.pic ? [d.bg.pic] : []), ...[lutOf(d.filter.id)].filter((a): a is string => !!a)];
export const loadDoc = (d: PhotoDoc) => preload([...d.layers.map((l) => l.asset), d.bg.pic], [d.filter.id, ...d.layers.map((l) => l.look?.filter?.id)]);
function lensMask(l: Lens, W: number, H: number, g: Geometry) { const [w, h] = fit(W, H, 512), c = mk(w, h), x = ctx(c), long = Math.max(w, h), r = Math.max(2, l.size / 100 * 0.6 * long), soft = r + 0.16 * long, stop = (q: CanvasGradient) => { q.addColorStop(0, 'rgba(255,255,255,0)'); q.addColorStop(r / soft, 'rgba(255,255,255,0)'); q.addColorStop(1, '#fff'); return q; }; x.translate(l.x * w, l.y * h);
  if (l.kind === 'circle') { x.fillStyle = stop(x.createRadialGradient(0, 0, 0, 0, 0, soft)); x.fillRect(-2 * long, -2 * long, 4 * long, 4 * long); } else { x.rotate((l.angle * (g.flipX !== g.flipY ? -1 : 1) - g.rot * 90) * Math.PI / 180); for (const s of [-1, 1]) { x.fillStyle = stop(x.createLinearGradient(0, 0, 0, s * soft)); x.fillRect(-3 * long, s < 0 ? -3 * long : 0, 6 * long, 3 * long); } } return c; }

export interface RenderOpts { full?: boolean; hideLayers?: boolean; original?: boolean; mesh?: Field }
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
  const W = src.width, H = src.height, g = doc.geo; let img: HTMLCanvasElement = src; const end: Pass[] = [...(o.mesh ? [{ t: 'mesh' as const, ...o.mesh }] : []), ...warpPass(g)];
  if (!o.original) {
    const P: Pass[] = []; const [bx, by] = outToBase(0.5, 0.5, W, H, g); const hw = g.rot % 2 ? g.h : g.w, hh = g.rot % 2 ? g.w : g.h; const vig: [number, number, number, number] = [bx, 1 - by, hw / 2, hh / 2];
    P.push(...lookPasses(doc, vig));
    for (const l of doc.locals) if (l.on && !isNeutral(l.adjust)) { const m = cachedMask(l.area, seg, W, H); if (m) P.push({ t: 'adjust', a: l.adjust, mask: m }); }
    if (doc.bg.mode !== 'none') { const m = cachedMask(doc.bg.area, seg, W, H); if (m) { let bm = m; if (doc.bg.mode !== 'blur') { bm = tighten(m); const pre = P.splice(0); img = cleanEdges(pre.length ? renderer().run(src, W, H, pre) : src, bm); } P.push({ t: 'bg', mode: doc.bg.mode === 'pic' ? 'clear' : doc.bg.mode, amount: doc.bg.amount, color: doc.bg.color, mask: bm }); } }
    if (doc.lens?.amount && doc.bg.mode !== 'pic') P.push({ t: 'bg', mode: 'blur', amount: doc.lens.amount, color: '#000000', mask: lensMask(doc.lens, W, H, g) });
    P.push(...end); if (P.length) img = renderer().run(img, W, H, P);
  } else if (end.length) img = renderer().run(src, W, H, end);
  const [w, h] = o.full ? frameSize(W, H, g) : outSize(W, H, g), out = mk(w, h), x = ctx(out); x.imageSmoothingQuality = 'high'; x.save(); place(x, W, H, g, !o.full); x.drawImage(img, 0, 0); x.restore();
  if (doc.bg.mode === 'pic' && !o.original) { const p = pic(doc.bg.pic); x.globalCompositeOperation = 'destination-over'; if (p) { const k = Math.max(w / p.width, h / p.height); x.drawImage(p, (w - p.width * k) / 2, (h - p.height * k) / 2, p.width * k, p.height * k); } else { x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h); } x.globalCompositeOperation = 'source-over';
    // The new backdrop belongs in the lens blur too, so here the blur comes last
    if (doc.lens?.amount) { const lm = lensMask(doc.lens, W, H, g), m = mk(w, h), z = ctx(m); z.save(); place(z, W, H, g, !o.full); z.drawImage(end.length ? renderer().run(lm, W, H, end) : lm, 0, 0, W, H); z.restore(); const b = renderer().run(out, w, h, [{ t: 'bg', mode: 'blur', amount: doc.lens.amount, color: '#000000', mask: m }]); x.globalCompositeOperation = 'copy'; x.drawImage(b, 0, 0); x.globalCompositeOperation = 'source-over'; } }
  if (o.full) return out; let final = out, y = x; if (doc.pad) { const b = padBox(w, h, doc.pad); final = mk(b.W, b.H); y = ctx(final); if (!o.original) { if (doc.pad.fill === 'blur') { const t = scaled(out, 96), k = Math.max(b.W / t.width, b.H / t.height) * 1.15; y.imageSmoothingQuality = 'high'; y.filter = `blur(${Math.max(b.W, b.H) * 0.02}px) brightness(.8)`; y.drawImage(t, (b.W - t.width * k) / 2, (b.H - t.height * k) / 2, t.width * k, t.height * k); y.filter = 'none'; } else { y.fillStyle = doc.pad.color; y.fillRect(0, 0, b.W, b.H); } }
    y.save(); if (doc.pad.round) { y.beginPath(); y.roundRect(b.x, b.y, w, h, doc.pad.round / 100 * Math.min(w, h) / 2); y.clip(); } y.drawImage(out, b.x, b.y); y.restore(); }
  if (!o.hideLayers && !o.original) { drawInk(y, doc.ink, final.width, final.height); drawLayers(y, doc.layers, final.width, final.height); } return final;
}
export const usesSeg = (d: PhotoDoc) => d.bg.mode !== 'none' || d.locals.some((l) => l.area.ids.length > 0);

/** Fits a crop box of the given pixel ratio inside the frame, keeping its centre where possible. */
export function cropToRatio(g: Geometry, fw: number, fh: number, ratio: number): Geometry {
  const cx = g.x + g.w / 2, cy = g.y + g.h / 2; let w = 1, h = fw / ratio / fh; if (h > 1) { h = 1; w = fh * ratio / fw; } return { ...g, w, h, x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h) };
}
