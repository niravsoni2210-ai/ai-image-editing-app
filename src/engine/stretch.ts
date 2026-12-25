/** Changes the speed of sound without changing its pitch (WSOLA): overlaps short pieces, each shifted to where it best continues the last one. */
const N = 2048, HOP = N / 2, SEEK = 480;
const WIN = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
export type Pcm = [Float32Array, Float32Array];
export class Stretcher {
  private buf: Pcm = [new Float32Array(0), new Float32Array(0)]; private base = 0; private hop = 0; private prev = 0; private tail: Pcm = [new Float32Array(HOP), new Float32Array(HOP)]; private ready: Pcm[] = []; private have = 0; private ended = false;
  private want: (n: number) => number;
  /** speed: a fixed number, or a function from playing position to source position, both in samples. */
  constructor(speed: number | ((n: number) => number), private read: () => Promise<Pcm | null>) { this.want = typeof speed === 'number' ? (n) => n * speed : speed; }
  private async fill(to: number) { while (!this.ended && this.base + this.buf[0].length < to) { const p = await this.read(); if (!p) { this.ended = true; break; } this.buf = this.buf.map((b, c) => { const o = new Float32Array(b.length + p[c].length); o.set(b); o.set(p[c], b.length); return o; }) as Pcm; } }
  private at(c: number, i: number) { const k = i - this.base; return k >= 0 && k < this.buf[c].length ? this.buf[c][k] : 0; }
  private async step() {
    const want = Math.round(this.want(this.hop * HOP)); await this.fill(want + N + SEEK); let pos = want;
    if (this.hop > 0) { const nat = this.prev + HOP; let best = -Infinity; const score = (p: number, by: number) => { let s = 0, e = 1e-6; for (let i = 0; i < HOP; i += by) { const a = this.at(0, nat + i) + this.at(1, nat + i), b = this.at(0, p + i) + this.at(1, p + i); s += a * b; e += b * b; } return s / Math.sqrt(e); };
      for (let d = -SEEK; d <= SEEK; d += 6) { const p = want + d; if (p < 0) continue; const s = score(p, 5); if (s > best) { best = s; pos = p; } } const mid = pos; best = -Infinity; for (let p = Math.max(0, mid - 5); p <= mid + 5; p++) { const s = score(p, 3); if (s > best) { best = s; pos = p; } } }
    const out: Pcm = [new Float32Array(HOP), new Float32Array(HOP)]; for (let c = 0; c < 2; c++) for (let i = 0; i < HOP; i++) { out[c][i] = this.hop ? this.tail[c][i] + this.at(c, pos + i) * WIN[i] : this.at(c, pos + i); this.tail[c][i] = this.at(c, pos + HOP + i) * WIN[HOP + i]; }
    this.prev = pos; this.hop++; this.ready.push(out); this.have += HOP; const drop = Math.min(this.buf[0].length, Math.min(pos + HOP, Math.round(this.want(this.hop * HOP)) - SEEK) - this.base - 16); if (drop > 65536) { this.buf = this.buf.map((b) => b.slice(drop)) as Pcm; this.base += drop; }
  }
  /** The next n output samples; silence once the source has run out. */
  async pull(n: number): Promise<Pcm> {
    while (this.have < n) await this.step(); const o: Pcm = [new Float32Array(n), new Float32Array(n)]; let k = 0;
    while (k < n) { const p = this.ready[0], m = Math.min(n - k, p[0].length); for (let c = 0; c < 2; c++) o[c].set(p[c].subarray(0, m), k); if (m === p[0].length) this.ready.shift(); else this.ready[0] = p.map((q) => q.subarray(m)) as Pcm; k += m; } this.have -= n; return o;
  }
}
