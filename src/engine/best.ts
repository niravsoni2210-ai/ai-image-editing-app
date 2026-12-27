import { clamp, ctx, mk, scaled } from './canvas'; import { Face, faceSize, findFaces } from './face'; import { gray } from './motion'; import { crisp } from './recap';
/** What the phone sees in one photo. sharp = of the largest face, or of the whole photo without one; whole = of the whole photo; size = of the largest face, as a part of the photo; open = how open the most closed eyes are. */
export interface Shot { tiny: Uint8ClampedArray; at: number; sharp: number; whole: number; size: number; light: number; faces: number; open: number; smile: number }
const gap = (f: Face, ar: number, a: number, b: number) => Math.hypot((f[a][0] - f[b][0]) * ar, f[a][1] - f[b][1]);
/** How open the eyes of a face are: the height of the opening against its width. Open eyes are about 0.3, closed ones under 0.15. The less open eye counts, unless the head is turned and hides one. */
export const eyesOpen = (f: Face, ar: number) => { const l = gap(f, ar, 33, 133), r = gap(f, ar, 263, 362), a = gap(f, ar, 159, 145) / Math.max(1e-6, l), b = gap(f, ar, 386, 374) / Math.max(1e-6, r); return l > r * 1.7 ? a : r > l * 1.7 ? b : (a + b) / 2; };
const smiles = (f: Face, ar: number) => gap(f, ar, 61, 291) / Math.max(1e-6, gap(f, ar, 33, 263));
export async function lookAt(img: HTMLCanvasElement, at: number): Promise<Shot> {
  const W = img.width, H = img.height, ar = W / H, all = (await findFaces(img)), size = (f: Face) => faceSize(f, ar), most = Math.max(0, ...all.map(size)), fs = all.filter((f) => size(f) > 0.035 && size(f) > most * 0.35), top = fs.sort((a, b) => size(b) - size(a))[0];
  const cut = (x: number, y: number, w: number, h: number) => { const k = Math.min(1, 320 / Math.max(w, h)), c = mk(Math.max(8, w * k), Math.max(8, h * k)), z = ctx(c, true); z.drawImage(img, x, y, w, h, 0, 0, c.width, c.height); return gray(z.getImageData(0, 0, c.width, c.height).data, c.width, c.height); };
  // The sharpest places count, so a soft background is no fault
  const n: number[] = [], s = Math.min(W, H, 320); for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.2, 0.5, 0.8]) n.push(crisp(cut(clamp(W * fx - s / 2, 0, W - s), clamp(H * fy - s / 2, 0, H - s), s, s))); n.sort((a, b) => b - a); const whole = (n[0] + n[1] + n[2]) / 3; let sharp = whole;
  if (top) { const xs = top.map((p) => p[0] * W), ys = top.map((p) => p[1] * H), x = Math.max(0, Math.min(...xs)), y = Math.max(0, Math.min(...ys)); sharp = crisp(cut(x, y, Math.min(W - x, Math.max(...xs) - x), Math.min(H - y, Math.max(...ys) - y))); }
  const t = mk(12, 12), x = ctx(t, true); x.imageSmoothingQuality = 'high'; x.drawImage(scaled(img, 96), 0, 0, 12, 12); const tiny = x.getImageData(0, 0, 12, 12).data; let l = 0; for (let i = 0; i < tiny.length; i += 4) l += tiny[i] * 0.3 + tiny[i + 1] * 0.59 + tiny[i + 2] * 0.11;
  return { tiny, at, sharp, whole, size: top ? size(top) : 0, light: l / 144 / 255, faces: fs.length, open: fs.length ? Math.min(...fs.map((f) => eyesOpen(f, ar))) : 1, smile: top ? smiles(top, ar) : 0 };
}
const apart = (a: Shot, b: Shot) => { let s = 0; for (let i = 0; i < a.tiny.length; i += 4) for (let k = 0; k < 3; k++) s += Math.abs(a.tiny[i + k] - b.tiny[i + k]); return s / 432; };
/** Which photos show the same thing. Photos taken within seconds of each other may differ more. Positions in the list, in order. */
export function alike(ss: Shot[]): number[][] {
  const g: number[][] = []; ss.forEach((s, i) => { const hit = g.find((q) => q.some((k) => { const near = Math.abs(ss[k].at - s.at) < 12000 && s.at > 0; return apart(ss[k], s) < (near ? 22 : 10); })); if (hit) hit.push(i); else g.push([i]); }); return g;
}
export interface Verdict { i: number; score: number; flaws: string[]; best: boolean }
/** Rates the photos of one group against each other. */
export function judge(ss: Shot[], group: number[]): Verdict[] {
  const q = group.map((i) => ss[i]), ref = q.reduce((a, b) => (b.sharp > a.sharp ? b : a)), all = Math.max(...q.map((s) => s.whole), 1e-6), counts = q.map((s) => s.faces).sort((a, b) => b - a), most = counts[Math.ceil(q.length * 0.3) - 1], // a head seen in only a few of many photos was probably just missed in the rest
    clear = (s: Shot) => (ref.size && s.size > ref.size * 0.75 && s.size < ref.size * 1.33 ? s.sharp / Math.max(1e-6, ref.sharp) : s.whole / all), // faces are only compared at about the same size
    grin = Math.max(...q.map((s) => s.smile), 1e-6);
  const v = group.map((i): Verdict => { const s = ss[i], flaws: string[] = [], shut = s.faces > 0 && s.open < 0.17, sure = Math.min(1, clear(s)), soft = sure < 0.55 || s.whole < 1.6; if (shut) flaws.push('Eyes closed'); if (soft) flaws.push('Blurred'); if (s.faces < most) flaws.push('A face turned away'); if (s.light < 0.13) flaws.push('Too dark'); else if (s.light > 0.88) flaws.push('Too bright'); return { i, flaws, best: false, score: sure * 0.45 + (most ? Math.min(1, s.faces / most) * 0.2 : 0) + (shut ? 0 : 0.25) + s.smile / grin * 0.05 + (1 - Math.min(1, Math.abs(s.light - 0.48) * 2)) * 0.05 - (s.light < 0.13 || s.light > 0.88 ? 0.2 : 0) }; });
  const b = v.reduce((x, y) => (y.score > x.score ? y : x)); b.best = true; return v;
}
