import { clamp, ctx, mk } from './canvas';
/** Cells as [x, y, w, h], 0..1 of the page. */
export type Cell = [number, number, number, number];
const cols = (n: number, y = 0, h = 1): Cell[] => Array.from({ length: n }, (_, i) => [i / n, y, 1 / n, h]), rows = (n: number, x = 0, w = 1): Cell[] => Array.from({ length: n }, (_, i) => [x, i / n, w, 1 / n]), grid = (...r: number[]): Cell[] => r.flatMap((n, i) => cols(n, i / r.length, 1 / r.length));
/** Layouts for a number of pictures, simplest first. */
export function layouts(n: number): Cell[][] {
  if (n <= 1) return [[[0, 0, 1, 1]]]; const big = (k: number): Cell[] => [[0, 0, 0.62, 1], ...rows(k, 0.62, 0.38)], top = (k: number): Cell[] => [[0, 0, 1, 0.62], ...cols(k, 0.62, 0.38)], out: Cell[][] = [cols(n), rows(n)]; if (n > 2) out.unshift(big(n - 1), top(n - 1));
  const g: Record<number, number[][]> = { 4: [[2, 2], [1, 3]], 5: [[2, 3], [3, 2]], 6: [[2, 2, 2], [3, 3]], 7: [[2, 3, 2], [3, 4]], 8: [[3, 2, 3], [2, 2, 2, 2]], 9: [[3, 3, 3], [2, 3, 4]] }; if (n === 2) out.push([[0, 0, 0.62, 1], [0.62, 0, 0.38, 1]]); return [...(g[n] || []).map((r) => grid(...r)), ...(n > 5 ? out.slice(0, 2) : out)];
}
export interface Shot { c: HTMLCanvasElement; zoom: number; x: number; y: number } // x, y: -1..1, how far the picture is slid inside its cell
export function drawCollage(shots: Shot[], cells: Cell[], W: number, H: number, gap: number, round: number, color: string): HTMLCanvasElement {
  const o = mk(W, H), x = ctx(o), g = gap / 100 * 0.08 * Math.min(W, H); x.fillStyle = color; x.fillRect(0, 0, W, H); x.imageSmoothingQuality = 'high';
  cells.forEach(([a, b, w, h], i) => { const s = shots[i]; if (!s) return; const X = g / 2 + a * (W - g) + g / 2, Y = g / 2 + b * (H - g) + g / 2, w2 = w * (W - g) - g, h2 = h * (H - g) - g, k = Math.max(w2 / s.c.width, h2 / s.c.height) * s.zoom, sw = s.c.width * k, sh = s.c.height * k; x.save(); x.beginPath(); x.roundRect(X, Y, w2, h2, round / 100 * Math.min(w2, h2) / 2); x.clip(); x.drawImage(s.c, X + (w2 - sw) / 2 + s.x * (sw - w2) / 2, Y + (h2 - sh) / 2 + s.y * (sh - h2) / 2, sw, sh); x.restore(); }); return o;
}
/** Slides a picture inside its cell by a share of the page. */
export const slide = (s: Shot, dx: number, dy: number, cell: Cell, W: number, H: number): Shot => { const w = cell[2] * W, h = cell[3] * H, k = Math.max(w / s.c.width, h / s.c.height) * s.zoom, rx = (s.c.width * k - w) / 2, ry = (s.c.height * k - h) / 2; return { ...s, x: rx > 1 ? clamp(s.x + dx * W / rx, -1, 1) : 0, y: ry > 1 ? clamp(s.y + dy * H / ry, -1, 1) : 0 }; };
