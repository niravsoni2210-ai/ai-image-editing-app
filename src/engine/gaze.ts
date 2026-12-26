import { clamp, ctx, mk } from './canvas'; import { Face, faceSize, findFaces } from './face'; import { Clip, remakeClip } from './video';
// Outline of each eye opening, its corners (outer, inner), lids (top, bottom), and the middle and edge of the iris.
const EYES = [{ ring: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], ends: [33, 133], lids: [159, 145], iris: 468, rim: [469, 470, 471, 472] }, { ring: [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249], ends: [263, 362], lids: [386, 374], iris: 473, rim: [474, 475, 476, 477] }];
export interface Look1 { x: number; y: number; r: number; dx: number; dy: number; open: number; wide: number; ring: [number, number][] }
/** Where each iris is, and how far it has to move for the person to look into the lens. All in pixels. */
export function looks(f: Face, W: number, H: number): Look1[] | null {
  if (f.length < 478) return null; const P = (i: number): [number, number] => [f[i][0] * W, f[i][1] * H], mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return EYES.map((e) => { const [a, b] = e.ends.map(P), [t, l] = e.lids.map(P), c = mid(a, b), wide = Math.hypot(a[0] - b[0], a[1] - b[1]), open = Math.hypot(t[0] - l[0], t[1] - l[1]) / Math.max(1, wide), [x, y] = P(e.iris), r = e.rim.reduce((q, i) => { const p = P(i); return q + Math.hypot(p[0] - x, p[1] - y) / 4; }, 0), lid = mid(t, l); return { x, y, r, dx: c[0] - x, dy: lid[1] - y, open, wide, ring: e.ring.map(P) }; });
}
/** How far the head is turned to one side: 0 straight on, 1 in profile. */
export const turned = (f: Face) => { const l = Math.abs(f[1][0] - f[234][0]), r = Math.abs(f[454][0] - f[1][0]); return Math.abs(l - r) / Math.max(1e-6, l + r); };
/** How much of the correction to use now. A blink, a glance away on purpose and a turned head stay as they were filmed. */
export function share(es: Look1[], turn: number): number { const open = Math.min(...es.map((e) => e.open)), off = Math.max(...es.map((e) => Math.hypot(e.dx, e.dy) / e.wide)), ease = (v: number, a: number, b: number) => clamp((v - a) / (b - a), 0, 1); return ease(open, 0.12, 0.2) * (1 - ease(off, 0.2, 0.3)) * (1 - ease(turn, 0.3, 0.5)); }
/** Slides the iris inside the eye opening. The lids, lashes and skin are not touched. */
export function moveIris(x: CanvasRenderingContext2D, e: Look1, k: number, W: number, H: number) {
  const dx = clamp(e.dx * k, -0.2 * e.wide, 0.2 * e.wide), dy = clamp(e.dy * k, -0.1 * e.wide, 0.1 * e.wide); if (Math.hypot(dx, dy) < 0.4) return; const pad = 4, xs = e.ring.map((p) => p[0]), ys = e.ring.map((p) => p[1]), x0 = Math.max(0, Math.floor(Math.min(...xs) - pad)), y0 = Math.max(0, Math.floor(Math.min(...ys) - pad)), w = Math.min(W, Math.ceil(Math.max(...xs) + pad)) - x0, h = Math.min(H, Math.ceil(Math.max(...ys) + pad)) - y0; if (w < 6 || h < 4) return;
  const im = x.getImageData(x0, y0, w, h), s = im.data, o = new Uint8ClampedArray(s), m = mk(w, h), y = ctx(m, true); y.fillStyle = '#fff'; y.filter = `blur(${Math.max(0.6, e.wide * 0.015)}px)`; y.beginPath(); e.ring.forEach((p) => y.lineTo(p[0] - x0, p[1] - y0)); y.closePath(); y.fill(); const inside = y.getImageData(0, 0, w, h).data, cx = e.x + dx - x0, cy = e.y + dy - y0, keep = e.r * 1.12, end = Math.max(keep * 1.6, e.wide * 0.55);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const q = j * w + i, a = inside[q * 4 + 3] / 255; if (a < 0.02) continue; const d = Math.hypot(i - cx, j - cy), t = clamp((end - d) / (end - keep), 0, 1), g = t * t * (3 - 2 * t); if (g <= 0) continue; let u = i - dx * g, v = j - dy * g;
    // Never take a lid or lashes for the white of the eye: stay inside the opening
    for (let n = 0; n < 6 && inside[(clamp(Math.round(v), 0, h - 1) * w + clamp(Math.round(u), 0, w - 1)) * 4 + 3] < 140; n++) { u += (i - u) * 0.3; v += (j - v) * 0.3; }
    u = clamp(u, 0, w - 1.001); v = clamp(v, 0, h - 1.001); const u0 = u | 0, v0 = v | 0, fu = u - u0, fv = v - v0; for (let c = 0; c < 3; c++) { const A = (v0 * w + u0) * 4 + c, z = (s[A] * (1 - fu) + s[A + 4] * fu) * (1 - fv) + (s[A + w * 4] * (1 - fu) + s[A + w * 4 + 4] * fu) * fv; o[q * 4 + c] = s[q * 4 + c] * (1 - a) + z * a; } }
  im.data.set(o); x.putImageData(im, x0, y0);
}
/** Makes someone who reads beside the camera look into it. Changes the pictures of the clip only, its sound stays. */
export async function lookAtLens(c: Clip, signal: AbortSignal, onP: (p: number) => void) {
  let k = 0, seen = 0, count = 0, was: [number, number][] | null = null; const r = await remakeClip(c, async (f, x, w, h) => { x.drawImage(f, 0, 0, w, h); count++; const src = mk(w, h); ctx(src).drawImage(x.canvas, 0, 0); const fs = await findFaces(src), best = fs.sort((a, b) => faceSize(b, w / h) - faceSize(a, w / h))[0], es = best && looks(best, w, h); if (!es || es[0].wide < 14) { k = 0; was = null; return; } seen++;
    const to = share(es, turned(best)); k += clamp(to - k, -0.34, 0.2); /* Both eyes move together, and small errors from frame to frame are evened out */ const mx = (es[0].dx / es[0].wide + es[1].dx / es[1].wide) / 2, my = (es[0].dy / es[0].wide + es[1].dy / es[1].wide) / 2; es.forEach((e, i) => { const n: [number, number] = [mx * e.wide * 0.6 + e.dx * 0.4, my * e.wide], p = was?.[i], jump = p ? Math.hypot(n[0] - p[0], n[1] - p[1]) / e.wide : 1, s = jump > 0.06 ? 1 : 0.55; e.dx = p ? p[0] + (n[0] - p[0]) * s : n[0]; e.dy = p ? p[1] + (n[1] - p[1]) * s : n[1]; }); was = es.map((e): [number, number] => [e.dx, e.dy]); if (k > 0.02) for (const e of es) moveIris(x, e, k, w, h); }, signal, onP, 1920);
  if (seen < count * 0.1) throw new Error('No face was found that is large enough. This works when the face fills a good part of the picture.'); return r;
}
