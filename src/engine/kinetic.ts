/** Headlines whose most important words are bigger, coloured and arrive one after the other. The words are picked by simple rules on the phone; the user can pick others. */
export type KinMove = 'pop' | 'slide' | 'slam';
export interface Kin { move: KinMove; color: string; keys?: number[] } // keys = which words are big, by position; left out = the phone picks them
export const KIN_MOVES: [KinMove, string][] = [['pop', 'Pop in'], ['slide', 'Slide up'], ['slam', 'Slam down']];
export const wordsOf = (t: string) => t.split(/\s+/).filter(Boolean);
const SMALL = new Set(('a an the and or but so if of to in on at by for from with as is are was were be been am do does did has have had it its this that these those i you he she we they me him her us them my your his our their what which who when where how why there here then than just very really will would can could should about into over up down out not no yes all some any more most also too only '
  + 'है हैं था थे थी हो का की के को से में पर और या तो ही भी यह वह ये वे मैं हम तुम आप ने एक कि जो क्या कर रहा रहे रही इस उस ka ki ke ko se mein par aur ya to hi bhi yeh woh hai hain tha the main hum aap ne ek jo kya').split(' '));
const LOUD = /^(free|never|always|stop|best|worst|new|now|love|hate|win|secret|only|first|last|biggest|huge|मुफ्त|मुफ़्त|नया|सबसे)$/i;
/** The words worth making big: numbers and prices first, then strong and long words. About one in four, and always at least one. */
export function keyWords(text: string): number[] {
  const ws = wordsOf(text), shout = /\p{Ll}/u.test(text); if (!ws.length) return [];
  const score = ws.map((w) => { const bare = w.replace(/^[^\p{L}\p{N}₹$€£#]+|[^\p{L}\p{N}\p{M}%]+$/gu, ''), low = bare.toLowerCase(), n = [...bare].length; if (!n) return 0; if (/\p{N}/u.test(bare)) return 9; if (LOUD.test(bare)) return 7; if (SMALL.has(low)) return 0.1; return Math.min(n, 11) / 2 + (shout && n > 1 && bare === bare.toUpperCase() && bare !== low ? 4 : 0) + (/!$/.test(w) ? 0.5 : 0); });
  const most = Math.max(1, Math.min(5, Math.round(ws.length / 4))), order = score.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s || b.i - a.i), out: number[] = []; for (const { s, i } of order) { if (out.length >= most) break; if (out.length && s < 2) break; if (out.some((k) => Math.abs(k - i) === 1) && s < 9) continue; out.push(i); } return out.sort((a, b) => a - b);
}
export const keysOf = (k: Kin, text: string) => { const n = wordsOf(text).length, own = k.keys?.filter((i) => i >= 0 && i < n); return own ?? keyWords(text); };
export interface KinWord { i: number; text: string; x: number; y: number; w: number; k: number; key: boolean } // x = left edge, y = middle, both from the middle of the block; k = how many times the normal size
/** Where every word goes. width = how wide some words are at normal size, s = the height of normal letters, max = the widest a line may be. */
export function kinLayout(text: string, keys: number[], width: (t: string) => number, s: number, max: number, align: 'left' | 'center' | 'right' = 'center'): { w: number; h: number; words: KinWord[] } {
  const big = new Set(keys), gap = width(' ') || s * 0.25, rows: { ws: { i: number; text: string; w: number }[]; w: number; k: number; key: boolean }[] = []; let i = 0;
  const all = text.split('\n').map((l) => wordsOf(l).map((t) => ({ i: i++, text: t, w: width(t) }))), wideKey = Math.max(0, ...all.flat().filter((w) => big.has(w.i)).map((w) => w.w * 1.85)), room = Math.min(max, Math.max(wideKey, s * 7.5));
  for (const line of all) { let row: (typeof rows)[number] | null = null; for (const w of line) { const key = big.has(w.i); if (!row || row.key !== key || row.w + gap + w.w > (key ? max / 1.85 : room)) rows.push((row = { ws: [], w: 0, k: 1, key })); row.w += (row.ws.length ? gap : 0) + w.w; row.ws.push(w); } }
  for (const r of rows) r.k = Math.min(r.key ? 1.85 : 1, max / Math.max(1, r.w)); const W = Math.max(0, ...rows.map((r) => r.w * r.k)), H = rows.reduce((a, r) => a + s * 1.12 * r.k, 0), words: KinWord[] = []; let y = -H / 2;
  for (const r of rows) { const rw = r.w * r.k, rh = s * 1.12 * r.k; let x = align === 'left' ? -W / 2 : align === 'right' ? W / 2 - rw : -rw / 2; for (const w of r.ws) { words.push({ i: w.i, text: w.text, x, y: y + rh / 2, w: w.w * r.k, k: r.k, key: r.key }); x += (w.w + gap) * r.k; } y += rh; } return { w: W, h: H, words };
}
/** How a word looks a moment after it arrives: how solid, how large, how far below its place in letter heights. */
export function kinAt(move: KinMove, since: number, key: boolean): { a: number; z: number; y: number } | null {
  if (since < 0) return null; const p = Math.min(1, since / (key ? 0.28 : 0.2)), e = 1 - (1 - p) ** 3, a = Math.min(1, p * 3); if (p >= 1) return { a: 1, z: 1, y: 0 };
  if (move === 'slide') return { a, z: 1, y: (1 - e) * 0.7 }; if (move === 'slam' && key) return { a, z: 1 + (1 - e) * 1.3, y: 0 }; const b = 1 + 2.2 * (p - 1) ** 3 + 1.2 * (p - 1) ** 2; return { a, z: move === 'slam' ? 1 : 0.45 + 0.55 * b, y: 0 };
}
