/** Every tone/colour value is -100..100 or 0..100; 0 always means "no change". */
export interface Adjust {
  exposure: number; contrast: number; highlights: number; shadows: number; whites: number; blacks: number;
  temp: number; tint: number; saturation: number; vibrance: number; clarity: number; sharpen: number; smooth: number;
  fade: number; vignette: number; grain: number; dehaze: number; denoise: number; glow: number; halation: number;
  hsl: number[]; // 8 colour bands x (hue, sat, light)
  curves: { rgb: Pt[]; r: Pt[]; g: Pt[]; b: Pt[] };
  shadowTint: [string, number]; highlightTint: [string, number];
  recolor: [string, number]; // colour replacement that keeps light and texture
}
export type Pt = [number, number];
export type ScalarKey = 'exposure' | 'contrast' | 'highlights' | 'shadows' | 'whites' | 'blacks' | 'temp' | 'tint' | 'saturation'
  | 'vibrance' | 'clarity' | 'sharpen' | 'smooth' | 'fade' | 'vignette' | 'grain' | 'dehaze' | 'denoise' | 'glow' | 'halation';

const line = (): Pt[] => [[0, 0], [1, 1]];
export const neutral = (): Adjust => ({
  exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, temp: 0, tint: 0, saturation: 0, vibrance: 0,
  clarity: 0, sharpen: 0, smooth: 0, fade: 0, vignette: 0, grain: 0, dehaze: 0, denoise: 0, glow: 0, halation: 0, hsl: Array(24).fill(0),
  curves: { rgb: line(), r: line(), g: line(), b: line() },
  shadowTint: ['#204060', 0], highlightTint: ['#ffd9a0', 0], recolor: ['#7a3b1e', 0],
});
export const isNeutral = (a: Adjust) => JSON.stringify({ ...neutral(), ...a, shadowTint: a.shadowTint[1], highlightTint: a.highlightTint[1], recolor: a.recolor[1] })
  === JSON.stringify({ ...neutral(), shadowTint: 0, highlightTint: 0, recolor: 0 });

export const SCALARS: { key: ScalarKey; label: string; min: number; group: 'Light' | 'Color' | 'Detail' | 'Effects' }[] = [
  { key: 'exposure', label: 'Exposure', min: -100, group: 'Light' }, { key: 'contrast', label: 'Contrast', min: -100, group: 'Light' },
  { key: 'highlights', label: 'Highlights', min: -100, group: 'Light' }, { key: 'shadows', label: 'Shadows', min: -100, group: 'Light' },
  { key: 'whites', label: 'Whites', min: -100, group: 'Light' }, { key: 'blacks', label: 'Blacks', min: -100, group: 'Light' },
  { key: 'temp', label: 'Warmth', min: -100, group: 'Color' }, { key: 'tint', label: 'Tint', min: -100, group: 'Color' },
  { key: 'vibrance', label: 'Vibrance', min: -100, group: 'Color' }, { key: 'saturation', label: 'Saturation', min: -100, group: 'Color' },
  { key: 'clarity', label: 'Clarity', min: -100, group: 'Detail' }, { key: 'sharpen', label: 'Sharpen', min: 0, group: 'Detail' },
  { key: 'smooth', label: 'Smooth', min: 0, group: 'Detail' }, { key: 'dehaze', label: 'Dehaze', min: -100, group: 'Detail' }, { key: 'denoise', label: 'Reduce noise', min: 0, group: 'Detail' },
  { key: 'fade', label: 'Fade', min: 0, group: 'Effects' }, { key: 'vignette', label: 'Vignette', min: -100, group: 'Effects' },
  { key: 'grain', label: 'Grain', min: 0, group: 'Effects' }, { key: 'glow', label: 'Glow', min: 0, group: 'Effects' }, { key: 'halation', label: 'Halation', min: 0, group: 'Effects' },
];
export const BANDS: [string, string][] = [['Red', '#e5484d'], ['Orange', '#f08a3c'], ['Yellow', '#e8cf3f'], ['Green', '#4fae5b'],
  ['Aqua', '#3fb8b8'], ['Blue', '#4279e0'], ['Purple', '#8a5cd6'], ['Magenta', '#d64fa8']];

export interface FilterDef { id: string; name: string; a: Partial<Adjust> }
export const FILTERS: FilterDef[] = [
  { id: 'daylight', name: 'Daylight', a: { exposure: 10, shadows: 25, vibrance: 22, temp: 6 } },
  { id: 'marigold', name: 'Marigold', a: { temp: 28, vibrance: 18, contrast: 8, highlightTint: ['#ffcf80', 28] } },
  { id: 'monsoon', name: 'Monsoon', a: { temp: -22, saturation: -18, contrast: 12, shadowTint: ['#1f4a5c', 38], fade: 10 } },
  { id: 'terrace', name: 'Terrace', a: { temp: 14, contrast: 14, highlights: -25, shadowTint: ['#0f4f55', 34], highlightTint: ['#ffb37a', 34] } },
  { id: 'chalk', name: 'Chalk', a: { exposure: 12, contrast: -18, saturation: -22, fade: 26 } },
  { id: 'velvet', name: 'Velvet', a: { contrast: 26, blacks: -20, saturation: 8, vignette: -28 } },
  { id: 'fern', name: 'Fern', a: { tint: -14, vibrance: 12, shadowTint: ['#2b4a2f', 30], fade: 8 } },
  { id: 'rosewater', name: 'Rosewater', a: { tint: 12, temp: 6, fade: 14, highlightTint: ['#ffc9d2', 34], contrast: -6 } },
  { id: 'film400', name: 'Reel 400', a: { grain: 32, fade: 16, contrast: 10, temp: 8, shadowTint: ['#274056', 24], highlightTint: ['#ffe0ad', 24] } },
  { id: 'midnight', name: 'Midnight', a: { exposure: -14, temp: -30, contrast: 18, shadowTint: ['#101c4a', 45] } },
  { id: 'graphite', name: 'Graphite', a: { saturation: -100, contrast: 14 } },
  { id: 'silver', name: 'Silver', a: { saturation: -100, contrast: -6, fade: 18, exposure: 10 } },
  { id: 'inkwell', name: 'Inkwell', a: { saturation: -100, contrast: 46, blacks: -24, grain: 18, vignette: -22 } },
  { id: 'sunbeam', name: 'Sunbeam', a: { exposure: 8, temp: 18, glow: 34, highlights: -15, vibrance: 12 } },
  { id: 'harbour', name: 'Harbour', a: { temp: -12, dehaze: 18, clarity: 16, vibrance: 16, contrast: 6 } },
  { id: 'cinema', name: 'Night show', a: { contrast: 18, saturation: -8, halation: 38, shadowTint: ['#12384a', 40], highlightTint: ['#ffc48a', 26], vignette: -20 } },
  { id: 'crisp', name: 'Crisp', a: { clarity: 28, sharpen: 24, contrast: 10, vibrance: 14, whites: 10 } },
  { id: 'thali', name: 'Thali', a: { temp: 12, saturation: 14, vibrance: 20, shadows: 18, clarity: 12 } },
  { id: 'dusk', name: 'Dusk', a: { exposure: -6, temp: 8, tint: 16, shadowTint: ['#3a1f5c', 42], highlightTint: ['#ff9f7a', 36], contrast: 10 } },
  { id: 'sepia', name: 'Sepia', a: { saturation: -100, fade: 14, shadowTint: ['#4a2f18', 45], highlightTint: ['#ffe2b8', 45] } },
];
export const filterAdjust = (id: string): Adjust | null => {
  const f = FILTERS.find((x) => x.id === id); return f ? { ...neutral(), ...f.a } : null;
};

/** Monotone cubic interpolation, so a curve never overshoots between its points. */
export function curveLut(pts: Pt[]): Uint8Array {
  const p = [...pts].sort((a, b) => a[0] - b[0]); const n = p.length; const out = new Uint8Array(256);
  const d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-5, p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  for (let k = 0; k < 256; k++) {
    const x = k / 255; let y: number;
    if (x <= p[0][0]) y = p[0][1]; else if (x >= p[n - 1][0]) y = p[n - 1][1];
    else {
      let i = 0; while (x > p[i + 1][0]) i++;
      const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
      y = (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
    }
    out[k] = Math.round(Math.min(1, Math.max(0, y)) * 255);
  }
  return out;
}
export const hexRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};

/** One-tap improvement: reads the photo's own light and colour and returns settings the sliders can still change. */
export function autoAdjust(px: Uint8ClampedArray): Partial<Adjust> {
  const h = new Uint32Array(256); let n = 0, r = 0, g = 0, b = 0, sat = 0; for (let i = 0; i < px.length; i += 4) { const R = px[i], G = px[i + 1], B = px[i + 2], l = Math.round(R * 0.2126 + G * 0.7152 + B * 0.0722), mx = Math.max(R, G, B), mn = Math.min(R, G, B); h[l]++; n++; sat += mx ? (mx - mn) / mx : 0; if (l > 40 && l < 225 && mx - mn < 60) { r += R; g += G; b += B; } }
  if (!n) return {}; const at = (q: number) => { let c = 0; for (let i = 0; i < 256; i++) { c += h[i]; if (c >= n * q) return i / 255; } return 1; }, lo = at(0.01), mid = at(0.5), hi = at(0.99), c = (v: number, a: number, z: number) => Math.round(Math.min(z, Math.max(a, v))), t = r + g + b;
  return { exposure: c((0.46 - mid) * 90, -25, 35), contrast: c((0.86 - (hi - lo)) * 60, 0, 26), shadows: c((0.2 - at(0.2)) * 170, 0, 34), highlights: c((at(0.9) - 0.86) * -260, -34, 0), blacks: c(-lo * 160, -26, 0), whites: c((0.97 - hi) * 90, 0, 26), vibrance: c((0.42 - sat / n) * 70, 4, 26), temp: t ? c((b - r) / t * 120, -18, 18) : 0, tint: t ? c((2 * g - r - b) / t * 60, -10, 10) : 0, clarity: 8 };
}
