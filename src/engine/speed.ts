/** Speed curves. A curve is a list of [place in the clip 0..1, speed multiplier], straight lines in between. */
export type Ramp = [number, number][];
export const RAMPS: { id: string; name: string; r: Ramp }[] = [{ id: 'hero', name: 'Hero moment', r: [[0, 2.5], [0.35, 2.5], [0.45, 0.4], [0.6, 0.4], [0.7, 2.5], [1, 2.5]] }, { id: 'rushin', name: 'Rush in', r: [[0, 3.5], [0.4, 1], [1, 1]] }, { id: 'rushout', name: 'Rush out', r: [[0, 1], [0.6, 1], [1, 3.5]] },
  { id: 'waves', name: 'Waves', r: [[0, 0.6], [0.2, 2.4], [0.4, 0.6], [0.6, 2.4], [0.8, 0.6], [1, 2.4]] }, { id: 'freeze', name: 'Slow finish', r: [[0, 1.6], [0.6, 1.6], [0.8, 0.35], [1, 0.35]] }, { id: 'snap', name: 'Snap', r: [[0, 0.7], [0.45, 0.7], [0.5, 4], [0.55, 0.7], [1, 0.7]] }];
const seg = (a: [number, number], b: [number, number], p: number) => { const w = b[0] - a[0], k = (b[1] - a[1]) / (w || 1), d = p - a[0]; return Math.abs(k) < 1e-6 ? d / a[1] : Math.log((a[1] + k * d) / a[1]) / k; };
/** Playing time needed to reach p, for footage one second long at normal speed. */
export function timeTo(r: Ramp, p: number) { let t = 0; for (let i = 0; i < r.length - 1; i++) { if (p <= r[i][0]) break; t += seg(r[i], r[i + 1], Math.min(p, r[i + 1][0])); } return t; }
export function placeAt(r: Ramp, t: number) { for (let i = 0; i < r.length - 1; i++) { const a = r[i], b = r[i + 1], d = seg(a, b, b[0]); if (t > d && i < r.length - 2) { t -= d; continue; } const k = (b[1] - a[1]) / ((b[0] - a[0]) || 1); return Math.min(1, Math.max(0, a[0] + (Math.abs(k) < 1e-6 ? t * a[1] : a[1] * (Math.exp(k * t) - 1) / k))); } return 1; }
export function speedAt(r: Ramp, p: number) { const i = Math.max(0, r.findIndex((q, k) => k < r.length - 1 && p <= r[k + 1][0])), a = r[i], b = r[i + 1]; return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (p - a[0]) / ((b[0] - a[0]) || 1))); }
/** The part of a curve between two places, stretched back to 0..1. */
export const cutRamp = (r: Ramp, a: number, b: number): Ramp => [[0, speedAt(r, a)], ...r.filter((q) => q[0] > a + 1e-6 && q[0] < b - 1e-6).map((q): [number, number] => [(q[0] - a) / (b - a), q[1]]), [1, speedAt(r, b)]];
export const flipRamp = (r: Ramp): Ramp => r.map((q): [number, number] => [1 - q[0], q[1]]).reverse();
