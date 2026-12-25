import { ctx, fit, mk } from './canvas';
/** RAW files from cameras: the sensor's own data, which no browser can open. A decoder (LibRaw) is loaded when one turns up. */
export async function isRaw(b: Blob, name = (b as File).name || ''): Promise<boolean> {
  const s = new TextDecoder('latin1').decode(await b.slice(0, 16).arrayBuffer()); if (/^FUJIFILMCCD-RAW|^FOVb|^IIU\0|^IIR[OS]|^MMOR/.test(s) || s.slice(4, 12) === 'ftypcrx ') return true;
  return /^(II\*\0|MM\0\*)/.test(s) && (/\.(dng|cr2|nef|nrw|arw|sr2|srf|srw|pef|erf|mef|mos|iiq|3fr|fff|kdc|dcr|raw|rwl|orf|rw2)$/i.test(name) || /dng|nef|arw|cr2|x-[a-z]+-|raw/i.test(b.type) || s.slice(8, 10) === 'CR' || !/\.tiff?$/i.test(name));
}
export interface Inside { at: number; w: number; h: number }
/** Ordinary JPEG previews stored inside a RAW file, largest first. The sensor data itself may also be a (lossless) JPEG, which browsers cannot open, so that kind is left out. */
export function previews(d: Uint8Array): Inside[] {
  const out: Inside[] = []; for (let i = 0; (i = d.indexOf(0xff, i)) >= 0 && i < d.length - 4; i++) { if (d[i + 1] !== 0xd8 || d[i + 2] !== 0xff) continue;
    for (let k = i + 2, n = 0; k < d.length - 9 && d[k] === 0xff && n < 60; n++) { const m = d[k + 1]; if (m >= 0xc0 && m <= 0xc2) { out.push({ at: i, h: d[k + 5] << 8 | d[k + 6], w: d[k + 7] << 8 | d[k + 8] }); break; } if (m === 0xda || m === 0xd9 || (m >= 0xc3 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)) break; k += 2 + (d[k + 2] << 8 | d[k + 3]); } }
  return out.sort((a, b) => b.w * b.h - a.w * a.h);
}
const find = (d: Uint8Array, s: string, from = 0, to = d.length) => { const c = [...s].map((q) => q.charCodeAt(0)); for (let i = d.indexOf(c[0], from); i >= 0 && i < to - c.length; i = d.indexOf(c[0], i + 1)) if (c.every((v, k) => d[i + k] === v)) return i; return -1; };
/** Canon's compact RAW (C-RAW). The decoder does not just fail on it, it brings the whole app down, so it must never see one. */
export function compactCanon(d: Uint8Array): boolean { if (find(d, 'ftypcrx', 4, 24) < 0) return false; const end = Math.min(d.length, 1 << 20); for (let i = find(d, 'CMP1', 0, end); i >= 0; i = find(d, 'CMP1', i + 4, end)) if (d[i + 4 + 26] & 15) return true; return false; }
/** How the camera was held, as the usual number from 1 to 8. */
export function heldAs(d: Uint8Array): number {
  const c = find(d, 'ftypcrx', 4, 24) >= 0 ? find(d, 'CMT1', 0, Math.min(d.length, 1 << 20)) + 4 : 0, v = new DataView(d.buffer, d.byteOffset + c, Math.min(d.length - c, 1 << 22)), le = v.getUint16(0) === 0x4949; if (!le && v.getUint16(0) !== 0x4d4d) return 1;
  try { const o = v.getUint32(4, le); for (let i = 0, n = Math.min(200, v.getUint16(o, le)); i < n; i++) if (v.getUint16(o + 2 + i * 12, le) === 274) { const t = v.getUint16(o + 10 + i * 12, le); return t >= 1 && t <= 8 ? t : 1; } } catch { /* a damaged file */ } return 1;
}
/** One even tone all over means the sensor data was damaged, not that somebody photographed a wall: real photos always have some noise. */
export function blank(s: Uint8Array): boolean { let lo = 255, hi = 0; const step = Math.max(1, Math.floor(s.length / 20000)); for (let i = 0; i < s.length; i += step) { if (s[i] < lo) lo = s[i]; if (s[i] > hi) hi = s[i]; } return hi - lo < 3; }
interface Pixels { width: number; height: number; data: Uint8Array; colors?: number }
/** Runs the decoder in the background and always answers, also when it breaks on a file it does not know. */
async function develop(d: Uint8Array<ArrayBuffer>, halfSize: boolean): Promise<Pixels> {
  const w = new Worker(new URL('raw/worker.js', document.baseURI), { type: 'module' }), ask = <T,>(fn: string, ...args: unknown[]) => new Promise<T>((ok, no) => { const t = setTimeout(() => no(new Error('The RAW decoder took too long.')), 90000), end = (f: () => void) => { clearTimeout(t); f(); }; w.onmessage = ({ data }) => end(() => (data?.error ? no(new Error(String(data.error))) : ok(data?.out))); w.onerror = (e) => end(() => no(new Error(e.message || 'The RAW decoder stopped.'))); w.postMessage({ fn, args }); });
  try { await ask('open', d, { useCameraWb: true, outputColor: 1, outputBps: 8, userQual: 3, halfSize }); const p = await ask<Pixels>('imageData'); if (!p?.width || !p.data || p.data.length < p.width * p.height * 3) throw new Error('The RAW decoder found no picture.'); return p; } finally { w.terminate(); }
}
/** Full-size development first, then half size for very large sensors, then the camera's own preview. */
export async function decodeRaw(b: Blob, tell: (preview: boolean) => void = () => {}): Promise<HTMLCanvasElement> {
  const d = new Uint8Array(await b.arrayBuffer());
  if (!compactCanon(d)) for (const half of [false, true]) try { const p = await develop(d, half); if (blank(p.data)) { console.info('RAW', 'The sensor data is damaged.'); break; } const c = mk(p.width, p.height), im = new ImageData(p.width, p.height), o = im.data, s = p.data; for (let i = 0, k = 0, n = p.width * p.height; i < n; i++, k += 3) { o[i * 4] = s[k]; o[i * 4 + 1] = s[k + 1]; o[i * 4 + 2] = s[k + 2]; o[i * 4 + 3] = 255; } ctx(c).putImageData(im, 0, 0); return c; } catch (e) { console.info('RAW', (e as Error).message); if (/unsupported|not RAW|format/i.test((e as Error).message)) break; }
  for (const q of previews(d).slice(0, 4)) if (q.w * q.h > 3e5) try { const m = await createImageBitmap(b.slice(q.at, b.size, 'image/jpeg'), { imageOrientation: 'from-image' }), turn = find(d, 'Exif', q.at, q.at + 64) >= 0 ? 1 : heldAs(d), deg = { 3: 180, 6: 90, 8: 270 }[turn] || 0, [w, h] = fit(m.width, m.height, Infinity), c = deg % 180 ? mk(h, w) : mk(w, h), x = ctx(c); x.translate(c.width / 2, c.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(m, -m.width / 2, -m.height / 2); m.close(); tell(true); return c; } catch { /* the next one */ }
  throw new Error('This RAW photo cannot be opened. Your camera app can save a JPEG copy, which will work.');
}
