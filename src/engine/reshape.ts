import { clamp, fit } from './canvas';
/** How far each spot of the picture is moved. x and y are 0..1 of the photo, on a coarse grid that is smoothed when drawn. */
export interface Field { w: number; h: number; ar: number; d: Float32Array }
export const newField = (W: number, H: number): Field => { const [w, h] = fit(W, H, 160); return { w, h, ar: W / H, d: new Float32Array(w * h * 4) }; };
export const copyField = (f: Field): Field => ({ ...f, d: f.d.slice() });
const at = (f: Field, x: number, y: number): [number, number] => { const X = clamp(x, 0, 1) * (f.w - 1), Y = clamp(y, 0, 1) * (f.h - 1), i = Math.min(f.w - 2, Math.floor(X)), j = Math.min(f.h - 2, Math.floor(Y)), a = X - i, b = Y - j, q = (n: number) => { const k = (j * f.w + i) * 4 + n; return (f.d[k] * (1 - a) + f.d[k + 4] * a) * (1 - b) + (f.d[k + f.w * 4] * (1 - a) + f.d[k + f.w * 4 + 4] * a) * b; }; return [q(0), q(1)]; };
/** Applies one dab. `mode` push drags along (dx, dy); grow and shrink scale around the point. r is a share of the long edge. */
export function dab(f: Field, mode: 'push' | 'grow' | 'shrink', x: number, y: number, dx: number, dy: number, r: number, k = 0.06) {
  const long = Math.max(f.ar, 1), sx = f.ar / long, sy = 1 / long, src = copyField(f); // sx, sy turn 0..1 distances into shares of the long edge
  const i0 = Math.max(0, Math.floor((x - r / sx) * (f.w - 1))), i1 = Math.min(f.w - 1, Math.ceil((x + r / sx) * (f.w - 1))), j0 = Math.max(0, Math.floor((y - r / sy) * (f.h - 1))), j1 = Math.min(f.h - 1, Math.ceil((y + r / sy) * (f.h - 1)));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const px = i / (f.w - 1), py = j / (f.h - 1), q = Math.hypot((px - x) * sx, (py - y) * sy) / r; if (q >= 1) continue; const w = (1 - q * q) ** 2, s = mode === 'grow' ? -k * w : k * w, ox = mode === 'push' ? -dx * w : (px - x) * s, oy = mode === 'push' ? -dy * w : (py - y) * s, [a, b] = at(src, px + ox, py + oy), n = (j * f.w + i) * 4; f.d[n] = clamp(ox + a, -0.5, 0.5); f.d[n + 1] = clamp(oy + b, -0.5, 0.5); }
}
export const moved = (f: Field) => f.d.some((v) => v !== 0);
