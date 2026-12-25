export const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const ctx = (c: HTMLCanvasElement, read = false) => c.getContext('2d', { willReadFrequently: read })!;
export const fit = (w: number, h: number, max: number): [number, number] => { const k = Math.min(1, max / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
export const scaled = (s: HTMLCanvasElement, max: number) => {
  const [w, h] = fit(s.width, s.height, max); if (w === s.width) return s;
  const c = mk(w, h), x = ctx(c); x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, w, h); return c;
};
export const toBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Could not encode the image; it may be too large for this phone.'))), type, q));
export const toB64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(b); });
/** HEIC is the photo format of iPhones and some Android cameras. Android's browser engine cannot open it, so a small decoder is loaded when one turns up. */
export async function isHeic(b: Blob) { const s = new TextDecoder('latin1').decode(await b.slice(4, 40).arrayBuffer()); return s.startsWith('ftyp') && /hei[cxmsf]|hev[cxms]|mif1|msf1/.test(s); }
async function decodeHeic(b: Blob): Promise<HTMLCanvasElement> {
  const lib = (await import('libheif-js/wasm-bundle')).default, img = new lib.HeifDecoder().decode(new Uint8Array(await b.arrayBuffer()))[0]; if (!img) throw new Error('This HEIC photo is damaged and cannot be opened.');
  const w = img.get_width(), h = img.get_height(), c = mk(w, h), x = ctx(c), d = x.createImageData(w, h); await new Promise<void>((ok, no) => img.display(d, (r) => (r ? ok() : no(new Error('This HEIC photo is damaged and cannot be opened.'))))); x.putImageData(d, 0, 0); img.free?.(); return c;
}
/** Converts HEIC and camera RAW once, when it is added, so projects reopen quickly. Other files are kept as they are. */
export async function importFile<T extends Blob>(f: T): Promise<Blob> { if (f.type.startsWith('video/')) return f; const { isRaw, decodeRaw } = await import('./raw'); if (await isRaw(f)) return toBlob(await decodeRaw(f, () => window.dispatchEvent(new Event('raw-preview'))), 'image/jpeg', 0.97); return await isHeic(f) ? toBlob(await decode(f), 'image/jpeg', 0.97) : f; }
export async function decode(b: Blob, max = Infinity): Promise<HTMLCanvasElement> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(b, { imageOrientation: 'from-image' }); } catch { if (await isHeic(b)) return scaled(await decodeHeic(b), max); throw new Error('This image format cannot be opened. Try a JPEG, PNG, WebP, HEIC or camera RAW.'); }
  const [w, h] = fit(bmp.width, bmp.height, max), c = mk(w, h), x = ctx(c); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, w, h); bmp.close(); return c;
}
export const uid = () => crypto.randomUUID();
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
