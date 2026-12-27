import { ctx, mk } from './canvas'; import { drawCollage, Shot } from './collage'; import { drawLayers, Layer, newLayer } from './layers';
/** One page of a post that people swipe through. */
export interface Page { shot: Shot; text: string }
export interface Look { gap: number; color: string; place: 'top' | 'middle' | 'bottom'; count: boolean }
/** Breaks words into lines that fit, a little under what the page is wide. */
export function wrap(t: string, max: number): string { return t.split('\n').map((q) => { const out: string[] = []; for (const w of q.split(/\s+/)) { const l = out.at(-1); if (l !== undefined && (l + ' ' + w).length <= max) out[out.length - 1] = l + ' ' + w; else out.push(w); } return out.join('\n'); }).join('\n'); }
export function pageLayers(p: Page, i: number, n: number, o: Look, W: number, H: number): Layer[] {
  const out: Layer[] = [], t = p.text.trim(), first = i === 0; if (t) { const size = (first ? 0.095 : 0.06) * (t.length > 70 ? 0.8 : 1), text = wrap(t, first ? 16 : 26), lines = text.split('\n').length, h = lines * size * 1.2 * Math.min(W, H) / H; out.push({ ...newLayer('t', 'text', text), size, font: first ? 'Anton' : 'Inter Variable', box: 'solid', boxColor: '#111111', shadow: false, y: o.place === 'middle' ? 0.5 : o.place === 'top' ? 0.07 + h / 2 + 0.02 : 0.91 - h / 2 }); } if (o.count && n > 1) out.push({ ...newLayer('n', 'text', `${i + 1}/${n}`), size: 0.034, x: 0.92, y: 0.045, box: 'solid', boxColor: '#111111', shadow: false }); return out;
}
export function drawPage(p: Page, i: number, n: number, o: Look, W: number, H: number): HTMLCanvasElement { const c = drawCollage([p.shot], [[0, 0, 1, 1]], W, H, o.gap, o.gap ? 14 : 0, o.color); drawLayers(ctx(c), pageLayers(p, i, n, o, W, H), W, H); return c; }
/** Page i of one wide picture that runs on over n pages. */
export function widePage(shot: Shot, i: number, n: number, W: number, H: number): HTMLCanvasElement { const k = Math.max(W * n / shot.c.width, H / shot.c.height) * shot.zoom, w = shot.c.width * k, h = shot.c.height * k, o = mk(W, H), x = ctx(o); x.imageSmoothingQuality = 'high'; x.drawImage(shot.c, (W * n - w) / 2 + shot.x * (w - W * n) / 2 - i * W, (H - h) / 2 + shot.y * (h - H) / 2, w, h); return o; }
