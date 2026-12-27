import { ctx } from './canvas'; import { Clip, probe, remakeClip } from './video';
/** Where a picture of this shape lies inside a tall or a wide frame. The AI only takes those two. */
export function frameFor(vw: number, vh: number): { aspect: '16:9' | '9:16'; W: number; H: number; x: number; y: number; w: number; h: number } { const wide = vw >= vh, W = wide ? 1280 : 720, H = wide ? 720 : 1280, k = Math.min(W / vw, H / vh), w = Math.round(vw * k), h = Math.round(vh * k); return { aspect: wide ? '16:9' : '9:16', W, H, x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h }; }
/** The used part of a clip in the size the AI likes, without sound. */
export async function squeeze(c: Clip, signal: AbortSignal): Promise<{ blob: Blob; aspect: '16:9' | '9:16' }> { const f = frameFor(c.vw, c.vh), { blob } = await remakeClip({ ...c, vw: f.W, vh: f.H }, (img, x, w, h) => { const k = w / f.W, q = h / f.H; x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.drawImage(img, f.x * k, f.y * q, f.w * k, f.h * q); }, signal, () => {}); return { blob, aspect: f.aspect }; }
/** Takes the empty edges off again, when there were any. */
export async function unsqueeze(b: Blob, c: Clip, signal: AbortSignal): Promise<Blob> {
  const f = frameFor(c.vw, c.vh); if (f.w >= f.W - 8 && f.h >= f.H - 8) return b; const { putAsset, dropAsset } = await import('../db'), id = await putAsset(b, 'part'); try { const p = await probe(b, c.name, id), sx = p.vw / f.W, sy = p.vh / f.H, r = await remakeClip({ ...p, vw: Math.round(f.w * sx), vh: Math.round(f.h * sy) }, (img, x, w, h) => { ctx(x.canvas); x.drawImage(img, -f.x / f.w * w, -f.y / f.h * h, f.W / f.w * w, f.H / f.h * h); }, signal, () => {}); return r.blob; } finally { await dropAsset(id); }
}
