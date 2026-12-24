import { clamp, ctx, mk } from './canvas';
/**
 * On-device healing for spots, marks and small objects. Finds the nearby patch whose surroundings match best,
 * then blends it in by solving for a smooth correction, so texture comes from the patch and light from the spot.
 * mask: alpha canvas, any size, covering the whole image. Returns a new canvas; pixels outside the mask are untouched.
 */
export function heal(src: HTMLCanvasElement, mask: HTMLCanvasElement, b: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const W = src.width, H = src.height, out = mk(W, H); const ox = ctx(out, true); ox.drawImage(src, 0, 0);
  const pad = 4, x0 = clamp(Math.floor(b.x * W) - pad, 0, W - 1), y0 = clamp(Math.floor(b.y * H) - pad, 0, H - 1), x1 = clamp(Math.ceil((b.x + b.w) * W) + pad, 1, W), y1 = clamp(Math.ceil((b.y + b.h) * H) + pad, 1, H), w = x1 - x0, h = y1 - y0;
  const mc = mk(w, h), mx = ctx(mc, true); mx.drawImage(mask, -x0, -y0, W, H); const md = mx.getImageData(0, 0, w, h).data, inside = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) inside[i] = md[i * 4 + 3] > 24 ? 1 : 0;
  const reach = Math.round(Math.max(w, h) * 2.5) + 8, rx0 = Math.max(0, x0 - reach), ry0 = Math.max(0, y0 - reach), rx1 = Math.min(W, x1 + reach), ry1 = Math.min(H, y1 + reach), rw = rx1 - rx0; const R = ox.getImageData(rx0, ry0, rw, ry1 - ry0).data;
  const at = (x: number, y: number) => ((y - ry0) * rw + (x - rx0)) * 4; const ring: number[] = []; let cnt = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (inside[i]) { cnt++; continue; } let near = false; for (let dy = -3; dy <= 3 && !near; dy++) for (let dx = -3; dx <= 3; dx++) { const a = x + dx, c = y + dy; if (a >= 0 && c >= 0 && a < w && c < h && inside[c * w + a]) { near = true; break; } } if (near) ring.push(x, y); }
  if (!cnt || !ring.length) return out; const step = Math.max(2, Math.floor(ring.length / 2 / 220)) * 2; let best = Infinity, bx = 0, by = 0; const try1 = (dx: number, dy: number) => {
    if (x0 + dx < rx0 || y0 + dy < ry0 || x1 + dx > rx1 || y1 + dy > ry1) return; if (Math.abs(dx) < w * 0.9 && Math.abs(dy) < h * 0.9) return; let e = 0, n = 0, mr = 0, mg = 0, mb = 0;
    for (let k = 0; k < ring.length; k += step) { const p = at(x0 + ring[k], y0 + ring[k + 1]), q = at(x0 + ring[k] + dx, y0 + ring[k + 1] + dy), r = R[p] - R[q], g = R[p + 1] - R[q + 1], u = R[p + 2] - R[q + 2]; e += r * r + g * g + u * u; mr += r; mg += g; mb += u; n++; }
    // Texture mismatch counts fully; an even brightness offset is mostly forgiven because blending removes it.
    e = e / n - 0.7 * (mr * mr + mg * mg + mb * mb) / (n * n) + 0.02 * Math.hypot(dx, dy); if (e < best) { best = e; bx = dx; by = dy; } };
  const st = Math.max(2, Math.round(Math.max(w, h) / 10)); for (let dy = -reach; dy <= reach; dy += st) for (let dx = -reach; dx <= reach; dx += st) try1(dx, dy); if (best === Infinity) return out;
  { const cx = bx, cy = by; for (let dy = -st; dy <= st; dy++) for (let dx = -st; dx <= st; dx++) try1(cx + dx, cy + dy); }
  const D = ox.getImageData(x0, y0, w, h), d = D.data;
  for (let c = 0; c < 3; c++) {
    const f = new Float32Array(w * h); let avg = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!inside[i]) f[i] = d[i * 4 + c] - R[at(x0 + x + bx, y0 + y + by) + c]; }
    for (let k = 0; k < ring.length; k += 2) avg += f[ring[k + 1] * w + ring[k]]; avg /= ring.length / 2; for (let i = 0; i < w * h; i++) if (inside[i]) f[i] = avg;
    const it = clamp(Math.max(w, h) * 2, 60, 300); for (let n = 0; n < it; n++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!inside[i]) continue; const v = ((x ? f[i - 1] : f[i]) + (x < w - 1 ? f[i + 1] : f[i]) + (y ? f[i - w] : f[i]) + (y < h - 1 ? f[i + w] : f[i])) / 4; f[i] += 1.7 * (v - f[i]); }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (inside[i]) d[i * 4 + c] = clamp(R[at(x0 + x + bx, y0 + y + by) + c] + f[i], 0, 255); }
  } ox.putImageData(D, x0, y0); return out;
}
