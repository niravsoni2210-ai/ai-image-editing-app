import { ctx, mk } from './canvas'; import { Key, Place, valueAt } from './keys';
export type FontId = 'Inter Variable' | 'Anton' | 'Oswald' | 'Playfair Display' | 'Caveat';
export const FONTS: { id: FontId; label: string; weight: number }[] = [{ id: 'Inter Variable', label: 'Clean', weight: 700 }, { id: 'Anton', label: 'Poster', weight: 400 },
  { id: 'Oswald', label: 'Narrow', weight: 500 }, { id: 'Playfair Display', label: 'Serif', weight: 700 }, { id: 'Caveat', label: 'Hand', weight: 700 }];
export type Shape = 'rect' | 'ring' | 'arrow' | 'line' | 'heart' | 'star' | 'bubble';
export interface Layer {
  id: string; kind: 'text' | 'emoji' | 'shape'; text: string; shape?: Shape; font: FontId; color: string; box: 'none' | 'solid' | 'outline'; boxColor: string; shadow: boolean; align: 'left' | 'center' | 'right';
  x: number; y: number; size: number; rot: number; opacity: number; // centre 0..1, size relative to the short edge
  start?: number; end?: number; anim?: 'none' | 'fade' | 'rise' | 'pop'; keys?: Key<Place>[]; cap?: boolean; of?: string; // video only; of = the clip this caption belongs to; key times count from the start of the layer
}
/** The layer as it stands at a moment, with its keyframes applied. */
export const layerAt = (l: Layer, t: number): Layer => (l.keys?.length ? { ...l, ...valueAt(l.keys, t - (l.start || 0)) } : l);
export interface Ink { color: string; size: number; pts: number[]; erase?: boolean }
export const newLayer = (id: string, kind: Layer['kind'], text: string): Layer => ({ id, kind, text, font: 'Inter Variable', color: '#ffffff', box: 'none', boxColor: '#111111', shadow: true, align: 'center', x: 0.5, y: 0.5, size: kind === 'text' ? 0.09 : 0.24, rot: 0, opacity: 1 });
let measure: CanvasRenderingContext2D | undefined; const m2 = () => (measure ??= ctx(mk(1, 1))); const fontOf = (l: Layer, px: number) => `${l.kind === 'text' ? FONTS.find((f) => f.id === l.font)?.weight || 700 : 400} ${px}px "${l.kind === 'text' ? l.font : 'sans-serif'}", system-ui, sans-serif`;

export function layerSize(l: Layer, W: number, H: number): [number, number] {
  const s = l.size * Math.min(W, H); if (l.kind === 'shape') return [s, l.shape === 'line' ? Math.max(s * 0.16, 12) : l.shape === 'bubble' ? s * 0.8 : s]; if (l.kind === 'emoji') return [s * 1.2, s * 1.15];
  m2().font = fontOf(l, s); const lines = l.text.split('\n'), w = Math.max(...lines.map((t) => m2().measureText(t || ' ').width)); return [w + s * 0.6, lines.length * s * 1.2 + s * 0.3];
}
function path(x: CanvasRenderingContext2D, k: Shape, s: number) {
  const r = s / 2; x.beginPath();
  if (k === 'heart') { x.moveTo(0, r * 0.85); x.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.75, -r * 1.15, 0, -r * 0.4); x.bezierCurveTo(r * 0.75, -r * 1.15, r * 1.5, -r * 0.1, 0, r * 0.85); }
  else if (k === 'star') for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * 0.42 : r; x.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
  else if (k === 'bubble') { x.roundRect(-r, -r * 0.8, s, s * 0.6, r * 0.3); x.moveTo(-r * 0.4, r * 0.35); x.lineTo(-r * 0.5, r * 0.78); x.lineTo(0, r * 0.35); }
  else if (k === 'rect') x.roundRect(-r, -r, s, s, r * 0.12); x.closePath();
}
export function drawLayers(x: CanvasRenderingContext2D, layers: Layer[], W: number, H: number, t?: number) {
  for (const raw of layers) {
    const l = t === undefined ? raw : layerAt(raw, t); let op = l.opacity, dy = 0, sc = 1;
    if (t !== undefined && l.start !== undefined && l.end !== undefined) {
      if (t < l.start || t >= l.end) continue; const d = Math.min(0.35, (l.end - l.start) / 3), i = Math.min(1, (t - l.start) / d), o = Math.min(1, (l.end - t) / d), e = 1 - (1 - i) ** 3;
      if (l.anim && l.anim !== 'none') op *= Math.min(e, o); if (l.anim === 'rise') dy = (1 - e) * 0.06 * H; if (l.anim === 'pop') sc = i < 1 ? 0.6 + 0.4 * (1 + 1.7 * (i - 1) ** 3 + 0.7 * (i - 1) ** 2) : 1;
    }
    const s = l.size * Math.min(W, H); x.save(); x.globalAlpha = Math.max(0, op); x.translate(l.x * W, l.y * H + dy); x.rotate(l.rot * Math.PI / 180); x.scale(sc, sc);
    if (l.kind === 'shape') {
      x.fillStyle = x.strokeStyle = l.color; x.lineWidth = Math.max(2, s * 0.06); x.lineCap = x.lineJoin = 'round'; const r = s / 2;
      if (l.shape === 'line' || l.shape === 'arrow') { x.beginPath(); x.moveTo(-r, 0); x.lineTo(r, 0); if (l.shape === 'arrow') { x.moveTo(r * 0.5, -r * 0.45); x.lineTo(r, 0); x.lineTo(r * 0.5, r * 0.45); } x.stroke(); }
      else if (l.shape === 'ring') { x.beginPath(); x.arc(0, 0, r - x.lineWidth / 2, 0, 7); x.stroke(); } else { path(x, l.shape!, s); x.fill(); }
    } else {
      x.font = fontOf(l, s); x.textBaseline = 'middle'; const lines = l.text.split('\n'), [w, h] = layerSize(l, W, H);
      if (l.kind === 'text' && l.box !== 'none') { x.beginPath(); x.roundRect(-w / 2, -h / 2, w, h, s * 0.18); if (l.box === 'solid') { x.fillStyle = l.boxColor; x.fill(); } else { x.strokeStyle = l.boxColor; x.lineWidth = s * 0.07; x.stroke(); } }
      if (l.shadow && l.box !== 'solid' && l.kind === 'text') { x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = s * 0.18; x.shadowOffsetY = s * 0.03; }
      x.fillStyle = l.color; x.textAlign = l.kind === 'emoji' ? 'center' : l.align; const ax = x.textAlign === 'left' ? -w / 2 + s * 0.3 : x.textAlign === 'right' ? w / 2 - s * 0.3 : 0;
      lines.forEach((ln, i) => x.fillText(ln, ax, (i - (lines.length - 1) / 2) * s * 1.2 + s * 0.04));
    } x.restore();
  }
}
export function drawInk(x: CanvasRenderingContext2D, ink: Ink[], W: number, H: number) {
  if (!ink.length) return; const c = mk(W, H), k = ctx(c), S = Math.min(W, H); k.lineCap = k.lineJoin = 'round';
  for (const s of ink) { k.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over'; k.strokeStyle = s.color; k.lineWidth = s.size * S; k.beginPath(); k.moveTo(s.pts[0] * W, s.pts[1] * H); if (s.pts.length === 2) k.lineTo(s.pts[0] * W + 0.01, s.pts[1] * H);
    for (let i = 2; i < s.pts.length; i += 2) k.lineTo(s.pts[i] * W, s.pts[i + 1] * H); k.stroke(); } x.drawImage(c, 0, 0);
}
/** Topmost layer under a point, using its rotated box with a finger-sized minimum. */
export function hitLayer(layers: Layer[], px: number, py: number, W: number, H: number, minPx: number, t?: number): Layer | null {
  for (let i = layers.length - 1; i >= 0; i--) { const l = t === undefined ? layers[i] : layerAt(layers[i], t); if (t !== undefined && l.start !== undefined && (t < l.start || t >= l.end!)) continue; const [w, h] = layerSize(l, W, H), dx = px * W - l.x * W, dy = py * H - l.y * H, a = -l.rot * Math.PI / 180;
    if (Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= Math.max(w, minPx) / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= Math.max(h, minPx) / 2) return l; } return null;
}
