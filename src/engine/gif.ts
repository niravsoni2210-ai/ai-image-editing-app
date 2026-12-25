/** Small GIF writer: each picture gets its own 255 colours, with light dithering. */
export class Gif {
  private o: number[] = []; private parts: Uint8Array[] = [];
  constructor(private w: number, private h: number, private delay: number) { this.txt('GIF89a'); this.u16(w); this.u16(h); this.o.push(0x70, 0, 0, 0x21, 0xff, 11); this.txt('NETSCAPE2.0'); this.o.push(3, 1, 0, 0, 0); }
  private txt(s: string) { for (const c of s) this.o.push(c.charCodeAt(0)); } private u16(v: number) { this.o.push(v & 255, v >> 8); }
  add(px: Uint8ClampedArray) {
    const { w, h } = this, n = w * h, hist = new Uint32Array(32768), key = (r: number, g: number, b: number) => (r >> 3) << 10 | (g >> 3) << 5 | b >> 3; for (let i = 0; i < n; i++) hist[key(px[i * 4], px[i * 4 + 1], px[i * 4 + 2])]++;
    // Splits the colours used into 255 groups of similar colours, always dividing the group with the widest spread.
    type Box = { c: number[]; n: number; ax: number; span: number }; const ch = (c: number, a: number) => c >> (10 - a * 5) & 31, box = (c: number[]): Box => { let ax = 0, span = -1, t = 0; for (const k of c) t += hist[k]; for (let a = 0; a < 3; a++) { let lo = 32, hi = -1; for (const k of c) { const v = ch(k, a); if (v < lo) lo = v; if (v > hi) hi = v; } if (hi - lo > span) { span = hi - lo; ax = a; } } return { c, n: t, ax, span }; };
    const used: number[] = []; for (let i = 0; i < 32768; i++) if (hist[i]) used.push(i); const bs = [box(used)]; while (bs.length < 255) { let k = -1, top = 0; bs.forEach((b, i) => { const s = b.span * Math.sqrt(b.n); if (b.c.length > 1 && b.span > 0 && s > top) { top = s; k = i; } }); if (k < 0) break; const b = bs[k]; b.c.sort((p, q) => ch(p, b.ax) - ch(q, b.ax)); let s = 0, m = 0; while (m < b.c.length - 1 && s < b.n / 2) s += hist[b.c[m++]]; m = Math.max(1, m); bs.splice(k, 1, box(b.c.slice(0, m)), box(b.c.slice(m))); }
    const pal = bs.map((b) => { let r = 0, g = 0, u = 0; for (const k of b.c) { r += ch(k, 0) * hist[k]; g += ch(k, 1) * hist[k]; u += ch(k, 2) * hist[k]; } return [r, g, u].map((v) => Math.min(255, Math.round((v / b.n + 0.5) * 8 - (v / b.n < 1 ? 4 : 0)))); });
    const near = new Int16Array(32768).fill(-1), find = (r: number, g: number, b: number) => { r = r < 0 ? 0 : r > 255 ? 255 : r; g = g < 0 ? 0 : g > 255 ? 255 : g; b = b < 0 ? 0 : b > 255 ? 255 : b; const k = key(r, g, b); if (near[k] >= 0) return near[k]; let best = 0, d = Infinity; pal.forEach((p, i) => { const e = (p[0] - r) ** 2 * 2 + (p[1] - g) ** 2 * 4 + (p[2] - b) ** 2 * 3; if (e < d) { d = e; best = i; } }); return (near[k] = best); };
    const M = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], ix = new Uint8Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, d = (M[(y & 3) * 4 + (x & 3)] - 7.5) * 0.9; ix[i] = find(px[i * 4] + d, px[i * 4 + 1] + d, px[i * 4 + 2] + d); }
    this.o.push(0x21, 0xf9, 4, 4); this.u16(this.delay); this.o.push(0, 0, 0x2c, 0, 0, 0, 0); this.u16(w); this.u16(h); this.o.push(0x87); for (let i = 0; i < 256; i++) this.o.push(...(pal[i] || [0, 0, 0])); this.lzw(ix); this.parts.push(Uint8Array.from(this.o)); this.o = [];
  }
  private lzw(ix: Uint8Array) {
    const out: number[] = []; let bits = 0, nb = 0, size = 9, next = 258; const emit = (c: number) => { bits |= c << nb; nb += size; while (nb >= 8) { out.push(bits & 255); bits >>>= 8; nb -= 8; } }; let d = new Map<number, number>(); emit(256); let cur = ix[0];
    for (let i = 1; i < ix.length; i++) { const k = cur << 8 | ix[i], f = d.get(k); if (f !== undefined) { cur = f; continue; } emit(cur); if (next < 4096) { d.set(k, next); if (next === 1 << size && size < 12) size++; next++; } else { emit(256); d = new Map(); size = 9; next = 258; } cur = ix[i]; }
    emit(cur); emit(257); if (nb) out.push(bits & 255); this.o.push(8); for (let i = 0; i < out.length; i += 255) { const p = out.slice(i, i + 255); this.o.push(p.length); for (const v of p) this.o.push(v); } this.o.push(0);
  }
  end() { return new Blob([...this.parts, new Uint8Array([0x3b])] as BlobPart[], { type: 'image/gif' }); }
}
