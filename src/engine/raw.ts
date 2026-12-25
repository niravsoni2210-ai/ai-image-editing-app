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
interface Pixels { width: number; height: number; data: Uint8Array; colors?: number }
/** Runs the decoder in the background and always answers, also when it breaks on a file it does not know. */
async function develop(d: Uint8Array<ArrayBuffer>, halfSize: boolean): Promise<Pixels> {
  const w = new Worker(new URL('raw/worker.js', document.baseURI), { type: 'module' }), ask = <T,>(fn: string, ...args: unknown[]) => new Promise<T>((ok, no) => { const t = setTimeout(() => no(new Error('The RAW decoder took too long.')), 90000), end = (f: () => void) => { clearTimeout(t); f(); }; w.onmessage = ({ data }) => end(() => (data?.error ? no(new Error(String(data.error))) : ok(data?.out))); w.onerror = (e) => end(() => no(new Error(e.message || 'The RAW decoder stopped.'))); w.postMessage({ fn, args }); });
  try { await ask('open', d, { useCameraWb: true, outputColor: 1, outputBps: 8, userQual: 3, halfSize }); const p = await ask<Pixels>('imageData'); if (!p?.width || !p.data || p.data.length < p.width * p.height * 3) throw new Error('The RAW decoder found no picture.'); return p; } finally { w.terminate(); }
}
/** Full-size development first, then half size for very large sensors, then the camera's own preview. */
export async function decodeRaw(b: Blob, tell: (preview: boolean) => void = () => {}): Promise<HTMLCanvasElement> {
  const d = new Uint8Array(await b.arrayBuffer());
  for (const half of [false, true]) try { const p = await develop(d, half), c = mk(p.width, p.height), im = new ImageData(p.width, p.height), o = im.data, s = p.data; for (let i = 0, k = 0, n = p.width * p.height; i < n; i++, k += 3) { o[i * 4] = s[k]; o[i * 4 + 1] = s[k + 1]; o[i * 4 + 2] = s[k + 2]; o[i * 4 + 3] = 255; } ctx(c).putImageData(im, 0, 0); return c; } catch (e) { console.info('RAW', (e as Error).message); if (/unsupported|not RAW|format/i.test((e as Error).message)) break; }
  for (const q of previews(d).slice(0, 4)) if (q.w * q.h > 3e5) try { const m = await createImageBitmap(b.slice(q.at, b.size, 'image/jpeg'), { imageOrientation: 'from-image' }), [w, h] = fit(m.width, m.height, Infinity), c = mk(w, h); ctx(c).drawImage(m, 0, 0); m.close(); tell(true); return c; } catch { /* the next one */ }
  throw new Error('This RAW photo cannot be opened. Your camera app can save a JPEG copy, which will work.');
}
