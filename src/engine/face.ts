import type { FaceLandmarker } from '@mediapipe/tasks-vision'; import { clamp, scaled, uid } from './canvas'; import { Area, emptyArea, visionFiles } from './mask'; import { Adjust, neutral } from './params'; import type { Local } from './photo'; import { Field, newField } from './reshape';
/** 478 points of one face, 0..1 of the photo, in the order Google's face model gives them. */
export type Face = [number, number][];
let P: Promise<FaceLandmarker> | null = null;
const get = () => (P ??= (async () => { const { FaceLandmarker } = await import('@mediapipe/tasks-vision'); return FaceLandmarker.createFromOptions(await visionFiles(), { baseOptions: { modelAssetPath: './models/face_landmarker.task', delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 5 }); })().catch((e) => { P = null; throw e; }));
export async function findFaces(img: HTMLCanvasElement): Promise<Face[]> { const r = (await get()).detect(scaled(img, 1280)); return r.faceLandmarks.map((f) => f.map((p): [number, number] => [p.x, p.y])); }

const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185], MOUTH = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
// Each pair: the person's right side, then their left. Lids and brows run from the outer corner inwards.
const LID = [[33, 246, 161, 160, 159, 158, 157, 173, 133], [263, 466, 388, 387, 386, 385, 384, 398, 362]], UNDER = [[133, 155, 154, 153, 145, 144, 163, 7, 33], [362, 382, 381, 380, 374, 373, 390, 249, 263]];
const BROW = [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]], BROW_LOW = [[46, 53, 52, 65, 55], [276, 283, 282, 295, 285]], CHEEK = [50, 280];
const JAW = [[234, 93, 132, 58, 172, 136, 150], [454, 323, 361, 288, 397, 365, 379]], NOSE = [[129, 98], [358, 327]];
export type Part = 'lips' | 'cheeks' | 'shadow' | 'liner' | 'brows' | 'eyes' | 'teeth';
export const PARTS: { id: Part; name: string; colors?: string[]; start: number }[] = [
  { id: 'lips', name: 'Lip colour', colors: ['#b3324a', '#8f1d2c', '#c9576a', '#d9826f', '#a34b3c', '#7a2440'], start: 55 }, { id: 'cheeks', name: 'Cheek colour', colors: ['#e2707a', '#e88a6a', '#c95f86', '#b8654a'], start: 40 },
  { id: 'shadow', name: 'Eye shadow', colors: ['#8a5a44', '#6b4a5e', '#a8763e', '#4a5a78', '#9c4f5c', '#4b4a48'], start: 45 }, { id: 'liner', name: 'Eye liner', start: 60 }, { id: 'brows', name: 'Fuller brows', start: 40 }, { id: 'eyes', name: 'Brighter eyes', start: 40 }, { id: 'teeth', name: 'Whiter teeth', start: 50 }];
export interface Look { [k: string]: [number, string?] }
export const LOOKS: [string, Look][] = [['Natural', { lips: [35, '#c9576a'], cheeks: [30, '#e88a6a'], brows: [25], eyes: [30] }], ['Fresh', { lips: [45, '#d9826f'], cheeks: [45, '#e2707a'], liner: [30], eyes: [40], brows: [20] }], ['Evening', { lips: [75, '#8f1d2c'], cheeks: [40, '#c95f86'], shadow: [60, '#6b4a5e'], liner: [80], brows: [45], eyes: [45] }]];

const at = (f: Face, ids: number[]) => ids.flatMap((i) => f[i]);
/** Width of a face as a share of the photo's long edge. ar is width divided by height. */
export const faceSize = (f: Face, ar: number) => { const l = Math.max(ar, 1); return Math.hypot((f[454][0] - f[234][0]) * ar / l, (f[454][1] - f[234][1]) / l); };
const along = (f: Face, ids: number[], t: number): [number, number] => { const k = t * (ids.length - 1), i = Math.min(ids.length - 2, Math.floor(k)), a = f[ids[i]], b = f[ids[i + 1]]; return [a[0] + (b[0] - a[0]) * (k - i), a[1] + (b[1] - a[1]) * (k - i)]; };
/** How far the mouth is open, as a share of its width. */
export const mouthOpen = (f: Face, ar: number) => Math.hypot((f[13][0] - f[14][0]) * ar, f[13][1] - f[14][1]) / Math.max(1e-6, Math.hypot((f[78][0] - f[308][0]) * ar, f[78][1] - f[308][1]));
/** The outline of one make-up part on every face. */
export function partArea(p: Part, faces: Face[], ar: number): Area {
  const a: Area = emptyArea(), size = Math.max(...faces.map((f) => faceSize(f, ar))), soft = (k: number) => clamp(k * size / 0.04 * 100, 0.1, 100), polys: number[][][] = []; a.feather = soft({ lips: 0.008, cheeks: 0.075, shadow: 0.022, liner: 0.004, brows: 0.012, eyes: 0.007, teeth: 0.008 }[p]);
  for (const f of faces) { const s = faceSize(f, ar);
    if (p === 'lips') polys.push(mouthOpen(f, ar) > 0.03 ? [at(f, LIPS), at(f, MOUTH)] : [at(f, LIPS)]); else if (p === 'teeth') { if (mouthOpen(f, ar) > 0.06) polys.push([at(f, MOUTH)]); }
    else for (const k of [0, 1]) {
      if (p === 'brows') polys.push([at(f, BROW[k])]); else if (p === 'eyes') polys.push([[...at(f, LID[k]), ...at(f, UNDER[k].slice(1, -1))]]);
      else if (p === 'liner') a.strokes.push({ mode: 'add', size: 0.013 * s, pts: at(f, LID[k].slice(0, -1)) });
      else if (p === 'shadow') { const top: number[] = []; for (let i = 0; i <= 8; i++) { const [lx, ly] = along(f, LID[k], 1 - i / 8), [bx, by] = along(f, BROW_LOW[k], 1 - i / 8); top.push(lx + (bx - lx) * 0.62, ly + (by - ly) * 0.62); } polys.push([[...at(f, LID[k]), ...top]]); }
      else { const c = f[CHEEK[k]], o = f[JAW[k][0]], l = Math.max(ar, 1), x = c[0] * 0.8 + o[0] * 0.2, y = c[1] * 0.8 + o[1] * 0.2, turn = Math.atan2(f[454][1] - f[234][1], (f[454][0] - f[234][0]) * ar) + (k ? -0.45 : 0.45), e: number[] = []; for (let i = 0; i < 20; i++) { const q = i / 20 * 2 * Math.PI, u = Math.cos(q) * 0.13 * s, v = Math.sin(q) * 0.075 * s; e.push(x + (u * Math.cos(turn) - v * Math.sin(turn)) * l / ar, y + (u * Math.sin(turn) + v * Math.cos(turn)) * l); } polys.push([e]); } } }
  return { ...a, polys };
}
/** Both eyes of every face with their lids, so that closed ones can be opened. */
export function eyesArea(faces: Face[], ar: number): Area { const polys: number[][][] = []; for (const f of faces) for (const [o, i] of [[33, 133], [263, 362]]) { const a = [f[o][0] * ar, f[o][1]], b = [f[i][0] * ar, f[i][1]], w = Math.hypot(a[0] - b[0], a[1] - b[1]), t = Math.atan2(b[1] - a[1], b[0] - a[0]), e: number[] = []; for (let q = 0; q < 24; q++) { const u = Math.cos(q / 12 * Math.PI) * w * 0.8, v = Math.sin(q / 12 * Math.PI) * w * 0.5; e.push(((a[0] + b[0]) / 2 + u * Math.cos(t) - v * Math.sin(t)) / ar, (a[1] + b[1]) / 2 + u * Math.sin(t) + v * Math.cos(t)); } polys.push([e]); } return { ...emptyArea(), feather: clamp(Math.max(...faces.map((f) => faceSize(f, ar))) * 60, 1, 14), polys }; }
const bright = (c: string) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 0.3 + (n >> 8 & 255) * 0.59 + (n & 255) * 0.11) / 255; };
export function partAdjust(p: Part, v: number, color: string): Adjust { const a = neutral(), k = v / 100;
  if (p === 'lips') { a.recolor = [color, 80 * k]; a.exposure = -130 * k * clamp(0.5 - bright(color), 0, 0.5); } else if (p === 'cheeks') a.recolor = [color, 60 * k]; else if (p === 'shadow') { a.recolor = [color, 80 * k]; a.exposure = -14 * k; } else if (p === 'liner') { a.exposure = -100 * k; a.blacks = -60 * k; a.saturation = -60 * k; } else if (p === 'brows') { a.exposure = -45 * k; a.contrast = 20 * k; } else if (p === 'eyes') { a.exposure = 26 * k; a.clarity = 45 * k; a.saturation = 14 * k; } else { a.exposure = 22 * k; a.saturation = -65 * k; a.temp = -14 * k; } return a; }
/** Sets one part, and refits every other part to where the faces are now. */
export function makeUp(locals: Local[], faces: Face[], ar: number, set: Partial<Record<Part, [number, string?]>>, clear = false): Local[] {
  const had = Object.fromEntries(locals.filter((l) => l.make).map((l) => [l.make!.part, l])) as Partial<Record<Part, Local>>, out = locals.filter((l) => !l.make); if (!faces.length) return locals;
  for (const { id, name, colors } of PARTS) { const old = clear ? undefined : had[id], [v, c] = set[id] || (old ? [old.make!.v, old.make!.color] : [0]); if (!v) continue; const color = c || old?.make!.color || colors?.[0] || '#000000', area = partArea(id, faces, ar); if (!area.polys?.length && !area.strokes.length) continue; out.push({ id: old?.id || uid(), name, area, adjust: partAdjust(id, v, color), on: true, make: { part: id, v, color } }); } return out;
}

export interface Shape { slim: number; chin: number; eyes: number; nose: number; lips: number }
export const noShape = (): Shape => ({ slim: 0, chin: 0, eyes: 0, nose: 0, lips: 0 });
/** Works out how to move the photo so that the chosen features change, smoothly fading to nothing around them. */
export function shapeField(faces: Face[], W: number, H: number, s: Shape): Field {
  const f = newField(W, H), ar = W / H, l = Math.max(ar, 1), sx = ar / l, sy = 1 / l;
  for (const F of faces) { const size = faceSize(F, ar), X = (p: [number, number]): [number, number] => [p[0] * sx, p[1] * sy], push: [number, number, number, number, number][] = [], grow: [number, number, number, number][] = [], mid = X([(F[168][0] + F[1][0]) / 2, (F[168][1] + F[1][1]) / 2]), down = X(F[152]), up = X(F[10]), ax = down[0] - up[0], ay = down[1] - up[1], len = Math.hypot(ax, ay) || 1, nx = -ay / len, ny = ax / len;
    // Sideways, towards the line from forehead to chin
    const side = (p: [number, number]) => (p[0] - mid[0]) * nx + (p[1] - mid[1]) * ny, inwards = (i: number, k: number, r: number) => { const p = X(F[i]), d = side(p) * k; push.push([p[0], p[1], -nx * d, -ny * d, r]); };
    if (s.slim) for (const j of JAW) j.forEach((i, n) => inwards(i, 0.12 * s.slim / 100 * Math.min(1, 0.35 + n * 0.2), 0.5 * size)); if (s.nose) for (const j of NOSE) for (const i of j) inwards(i, 0.32 * s.nose / 100, 0.13 * size);
    if (s.chin) push.push([down[0], down[1], -ax / len * 0.09 * size * s.chin / 100, -ay / len * 0.09 * size * s.chin / 100, 0.34 * size]);
    if (s.eyes) for (const [o, i] of [[33, 133], [263, 362]]) { const a = X(F[o]), b = X(F[i]); grow.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0.22 * s.eyes / 100, 1.05 * Math.hypot(a[0] - b[0], a[1] - b[1])]); } if (s.lips) { const a = X(F[61]), b = X(F[291]); grow.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0.2 * s.lips / 100, 0.85 * Math.hypot(a[0] - b[0], a[1] - b[1])]); }
    for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) { const x = i / (f.w - 1) * sx, y = j / (f.h - 1) * sy; if (Math.hypot(x - mid[0], y - mid[1]) > 1.6 * size) continue; let dx = 0, dy = 0, t = 0; for (const [px, py, a, b, r] of push) { const q = Math.hypot(x - px, y - py) / r; if (q < 1) { const w = (1 - q * q) ** 2; dx += a * w; dy += b * w; t += w; } } if (t > 1) { dx /= t; dy /= t; } for (const [px, py, k, r] of grow) { const q = Math.hypot(x - px, y - py) / r; if (q < 1) { const w = (1 - q * q) ** 2; dx += (x - px) * k * w; dy += (y - py) * k * w; } } const n = (j * f.w + i) * 4; f.d[n] -= dx / sx; f.d[n + 1] -= dy / sy; } }
  return f;
}
/** Where a point of the photo ends up after a reshape, so outlines stay on what they belong to. */
export function carried(f: Field, x: number, y: number): [number, number] { let u = x, v = y; for (let i = 0; i < 4; i++) { const k = (Math.round(clamp(v, 0, 1) * (f.h - 1)) * f.w + Math.round(clamp(u, 0, 1) * (f.w - 1))) * 4; u = x - f.d[k]; v = y - f.d[k + 1]; } return [u, v]; }
export const carryArea = (f: Field, a: Area): Area => { const go = (p: number[]) => { const o: number[] = []; for (let i = 0; i < p.length; i += 2) o.push(...carried(f, p[i], p[i + 1])); return o; }; return { ...a, strokes: a.strokes.map((s) => ({ ...s, pts: go(s.pts) })), ...(a.polys ? { polys: a.polys.map((q) => q.map(go)) } : {}) }; };
