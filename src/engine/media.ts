import { decode } from './canvas'; import { getAsset } from '../db'; import { Adjust, filterAdjust, isNeutral } from './params'; import type { Pass } from './gl';
/** Pictures used by layers and backdrops, kept decoded so a frame can be drawn without waiting. */
const pics = new Map<string, HTMLCanvasElement>(), coming = new Map<string, Promise<HTMLCanvasElement>>();
export const pic = (a?: string) => (a ? pics.get(a) || null : null);
export function loadPic(a: string): Promise<HTMLCanvasElement> {
  const h = pics.get(a); if (h) return Promise.resolve(h); let p = coming.get(a);
  if (!p) { p = getAsset(a).then((b) => decode(b, 2048)).then((c) => { pics.set(a, c); if (pics.size > 30) pics.delete(pics.keys().next().value!); return c; }).finally(() => coming.delete(a)); coming.set(a, p); } return p;
}
/** Loaded .cube colour tables. */
export interface Lut { n: number; data: Uint8Array } const luts = new Map<string, Lut>(); export const lut = (a: string) => luts.get(a) || null;
export function parseCube(t: string): Lut {
  let n = 0; const v: number[] = [], lo = [0, 0, 0], hi = [1, 1, 1];
  for (const raw of t.split(/\r?\n/)) { const s = raw.trim(); if (!s || s[0] === '#') continue; const p = s.split(/\s+/); if (p[0] === 'LUT_3D_SIZE') n = +p[1]; else if (p[0] === 'LUT_1D_SIZE') throw new Error('Only 3D .cube files can be used.'); else if (p[0] === 'DOMAIN_MIN') p.slice(1).forEach((q, i) => { lo[i] = +q; }); else if (p[0] === 'DOMAIN_MAX') p.slice(1).forEach((q, i) => { hi[i] = +q; }); else if (/^[-+.\d]/.test(s)) v.push(+p[0], +p[1], +p[2]); }
  if (!(n >= 2 && n <= 65) || v.length !== n ** 3 * 3 || v.some((q) => !Number.isFinite(q)) || lo.some((q) => q !== 0) || hi.some((q) => q !== 1)) throw new Error('That .cube file could not be read.');
  const data = new Uint8Array(n ** 3 * 4); for (let i = 0; i < n ** 3; i++) { for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(Math.min(1, Math.max(0, v[i * 3 + c])) * 255); data[i * 4 + 3] = 255; } return { n, data };
}
export async function loadLut(a: string) { let l = luts.get(a); if (!l) { l = parseCube(await (await getAsset(a)).text()); luts.set(a, l); } return l; }
/** A filter id that points at an imported colour table. */
export const lutOf = (id: string) => (id.startsWith('lut:') ? id.slice(4) : null);
export interface Look { adjust?: Adjust; filter?: { id: string; amount: number } }
/** Colour settings and filter as renderer passes. Photos, clips, overlays and batch edits all use this. */
export function lookPasses(l: Look, vig?: [number, number, number, number]): Pass[] {
  const P: Pass[] = []; if (l.adjust && !isNeutral(l.adjust)) P.push({ t: 'adjust', a: l.adjust, vig }); const f = l.filter; if (!f?.id || !f.amount) return P;
  const own = lutOf(f.id); if (own) { const t = lut(own); if (t) P.push({ t: 'lut', lut: t, amount: f.amount / 100 }); return P; } const a = filterAdjust(f.id); if (a) P.push({ t: 'adjust', a, amount: f.amount / 100, vig }); return P;
}
/** Loads everything a layer or look needs before a frame is drawn. Missing files are skipped, so one lost picture never blocks a project. */
export const preload = (pics: (string | undefined)[], filters: (string | undefined)[]) => Promise.all([...pics.filter(Boolean).map((a) => loadPic(a!).catch(() => null)), ...filters.map((f) => f && lutOf(f)).filter(Boolean).map((a) => loadLut(a!).catch(() => null))]);
