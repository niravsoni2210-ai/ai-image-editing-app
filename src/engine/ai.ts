import { clamp, ctx, decode, fit, mk, toB64, toBlob } from './canvas';
import { maskBounds } from './mask';
const API = 'https://generativelanguage.googleapis.com/v1beta';
/** Where requests go: straight to Google with the person's own key, or through Edit Studio's server when signed in. ACCOUNT stands in for the key then. Set when the app starts. */
export const ACCOUNT = 'account', cloud = { base: '', token: async () => '', seen: (_r: Response) => {} };
const via = async (key: string): Promise<{ base: string; h: Record<string, string> }> => (key === ACCOUNT ? { base: `${cloud.base}/ai/v1beta`, h: { Authorization: `Bearer ${await cloud.token()}` } } : { base: API, h: { 'x-goog-api-key': key } });
const RATIOS: [string, number][] = [['1:1', 1], ['2:3', 2 / 3], ['3:2', 1.5], ['3:4', 0.75], ['4:3', 4 / 3], ['4:5', 0.8], ['5:4', 1.25], ['9:16', 9 / 16], ['16:9', 16 / 9]];
// Google bills each picture plus the model's thinking and any reference picture. Live requests came to 4.0 to 4.8 cents at 1K, not the 3.36 on the price list.
export const IMAGE_MODELS = [{ id: 'gemini-nano-banana-2.1', label: 'Best quality', price: { '1K': 0.046, '2K': 0.063 } }, { id: 'gemini-3.1-flash-lite-image', label: 'Fastest', price: { '1K': 0.046, '2K': 0.046 } }] as const;
/** Changing the whole look of a photo always uses the stronger model: the fast one hardly changes it. */
export const STYLE_MODEL = IMAGE_MODELS[0].id;
export const VIDEO_MODEL = 'gemini-omni-1.2-flash', VIDEO_PRICE_PER_SEC = 0.07, DRAFT_PRICE_PER_SEC = 0.0232; // Google price list, checked 2026-12-24 and 2026-12-25 (360p)
export type Res = '360p' | '720p'; export const filmPrice = (r?: Res) => (r === '360p' ? DRAFT_PRICE_PER_SEC : VIDEO_PRICE_PER_SEC);
export type Quality = '1K' | '2K';
export const imagePrice = (m: string, q: Quality) => (IMAGE_MODELS.find((x) => x.id === m) || IMAGE_MODELS[0]).price[q];

export interface Plan { sx: number; sy: number; sw: number; sh: number; aspect: string; pw: number; ph: number; ox: number; oy: number; k: number }
/** Chooses which part of the photo to send. A tight crop around the area gives the model, and so the result, far more detail there. */
export function planCrop(W: number, H: number, b: { x: number; y: number; w: number; h: number } | null, long: number): Plan {
  if (b) {
    const cx = (b.x + b.w / 2) * W, cy = (b.y + b.h / 2) * H, m = 0.35 * Math.max(b.w * W, b.h * H); const need = Math.min(512, Math.min(W, H)), nw = Math.max(b.w * W + 2 * m, need), nh = Math.max(b.h * H + 2 * m, need); let best: Plan | null = null, area = Infinity;
    for (const [n, r] of RATIOS) { let w = Math.max(nw, nh * r), h = w / r; if (w > W || h > H) continue; w = Math.round(w); h = Math.round(h); if (w * h < area) { area = w * h; best = { sx: Math.round(clamp(cx - w / 2, 0, W - w)), sy: Math.round(clamp(cy - h / 2, 0, H - h)), sw: w, sh: h, aspect: n, pw: 0, ph: 0, ox: 0, oy: 0, k: 1 }; } }
    if (best && best.sw * best.sh < W * H * 0.8) { const [pw, ph] = fit(best.sw, best.sh, long); return { ...best, pw, ph, k: pw / best.sw }; }
  }
  const r = W / H, a = RATIOS.reduce((p, c) => (Math.abs(Math.log(c[1] / r)) < Math.abs(Math.log(p[1] / r)) ? c : p)); const [w, h] = fit(W, H, long); const pw = r > a[1] ? w : Math.round(h * a[1]), ph = r > a[1] ? Math.round(w / a[1]) : h;
  return { sx: 0, sy: 0, sw: W, sh: H, aspect: a[0], pw, ph, ox: Math.round((pw - w) / 2), oy: Math.round((ph - h) / 2), k: w / W };
}
export function cutCrop(base: HTMLCanvasElement, p: Plan) {
  const c = mk(p.pw, p.ph), x = ctx(c); x.imageSmoothingQuality = 'high'; if (p.ox || p.oy) { x.filter = 'blur(24px)'; x.drawImage(base, -20, -20, p.pw + 40, p.ph + 40); x.filter = 'none'; }
  x.drawImage(base, p.sx, p.sy, p.sw, p.sh, p.ox, p.oy, p.pw - 2 * p.ox, p.ph - 2 * p.oy); return c;
}
/** Puts the AI result back: removes any overall colour drift, then copies only the masked pixels. */
export function composite(base: HTMLCanvasElement, edit: HTMLCanvasElement, p: Plan, mask: HTMLCanvasElement | null): { out: HTMLCanvasElement; drift: number } {
  const e = mk(p.sw, p.sh), ex = ctx(e, true); ex.imageSmoothingQuality = 'high'; const fx = edit.width / p.pw, fy = edit.height / p.ph; ex.drawImage(edit, p.ox * fx, p.oy * fy, (p.pw - 2 * p.ox) * fx, (p.ph - 2 * p.oy) * fy, 0, 0, p.sw, p.sh);
  let drift = 0; const out = mk(base.width, base.height), x = ctx(out); x.drawImage(base, 0, 0); if (!mask) { x.drawImage(e, p.sx, p.sy); return { out, drift }; }
  const m = mk(p.sw, p.sh), mx = ctx(m); mx.imageSmoothingQuality = 'high'; mx.drawImage(mask, -p.sx, -p.sy, base.width, base.height);
  { const [w, h] = fit(p.sw, p.sh, 160), g = (s: CanvasImageSource, sx = 0, sy = 0) => { const c = mk(w, h), q = ctx(c, true); q.drawImage(s, sx, sy, p.sw, p.sh, 0, 0, w, h); return q.getImageData(0, 0, w, h).data; }; const a = g(base, p.sx, p.sy), b = g(e), mm = g(m); const dl: number[][] = [[], [], []];
    for (let i = 0; i < a.length; i += 4) if (mm[i + 3] < 4) for (let c = 0; c < 3; c++) dl[c].push(a[i + c] - b[i + c]);
    if (dl[0].length > 60) { const off = dl.map((v) => { const s = Float32Array.from(v).sort(); return s[s.length >> 1]; }); const rest = dl.reduce((t, v, c) => t + v.reduce((q, z) => q + Math.abs(z - off[c]), 0) / v.length, 0) / 3; drift = rest;
      if (off.some((v) => Math.abs(v) >= 1.5) && off.every((v) => Math.abs(v) < 40)) { const im = ex.getImageData(0, 0, p.sw, p.sh), d = im.data; for (let i = 0; i < d.length; i += 4) { d[i] += off[0]; d[i + 1] += off[1]; d[i + 2] += off[2]; } ex.putImageData(im, 0, 0); } } }
  ex.globalCompositeOperation = 'destination-in'; ex.drawImage(m, 0, 0); x.drawImage(e, p.sx, p.sy); return { out, drift };
}

export class AiError extends Error { /** paid = Google may have done the work, so it counts towards the monthly limit */ constructor(m: string, public status = 0, public paid = false) { super(m); } }
const CAPPED = /spend(ing)? cap/i;
export function friendly(status: number, msg: string) {
  if (/api key/i.test(msg)) return 'Your API key was not accepted. Connect again in Settings, under AI.'; if (status === 403) return 'This API key is not allowed to use the model. Check that billing is on for its Google project.';
  if (status === 429 && CAPPED.test(msg)) return 'Google has paused this key because it is close to the monthly spending limit set for it. Raise that limit in Google AI Studio, under Spend, or carry on next month. Everything made so far is kept.'; if (status === 402 || /credits? (are|is) depleted/i.test(msg)) return 'The prepaid credit on your Google account is used up. Add credit in Google AI Studio, under Billing, then try again. Everything made so far is kept.'; if (status === 429) return 'Google is limiting requests for this key right now. Wait a minute, or check your quota and billing.'; if (status >= 500) return 'Google’s AI service had a problem. Try again shortly.'; return msg || `The AI service returned an error (${status}).`;
}
/** Seconds Google asks us to wait when too many requests came in one minute, or 0 when it does not say or it is longer than a minute or so (a daily limit). */
export const waitFor = (m: string) => { const q = /retry (?:in|after) ([\d.]+)\s*(ms|s\b|sec)/i.exec(m), n = q ? Number(q[1]) / (q[2] === 'ms' ? 1000 : 1) : 0; return n > 0 && n <= 70 ? n : 0; };
/** An answer from Edit Studio's own server is already in plain words. */
const own = (j: unknown) => !!(j as { error?: { app?: boolean } } | null)?.error?.app;
const rest = (ms: number, signal: AbortSignal) => new Promise<void>((ok) => { const h = setTimeout(done, ms); function done() { clearTimeout(h); signal.removeEventListener('abort', done); ok(); } signal.addEventListener('abort', done); });
/** Gives up on a request that gets no answer at all. A film may take minutes, everything else is quicker. */
export async function inTime<T>(ms: number, signal: AbortSignal, f: (s: AbortSignal) => Promise<T>): Promise<T> {
  const a = new AbortController(), stop = () => a.abort(); let late = false; if (signal.aborted) stop(); signal.addEventListener('abort', stop); const h = setTimeout(() => { late = true; stop(); }, ms); try { return await f(a.signal); } catch (e) { if (late && !signal.aborted) throw new AiError('The AI service did not answer in time, so this was stopped. Google may still charge for it. Try again later; everything else in the app keeps working.', 0, true); throw e; } finally { clearTimeout(h); signal.removeEventListener('abort', stop); }
}
/** store: false tells Google not to keep the request. Without it Google stores photos and words for up to 55 days. Google refuses it for clips, so those are deleted as soon as the clip is made. */
async function post(body: unknown, key: string, signal: AbortSignal) {
  const limit = (body as { response_format?: { type?: string } }).response_format?.type === 'video' ? 900000 : 300000; let waits = 0; for (let i = 0; ; i++) {
    let r: Response, j; const t0 = Date.now(); try { [r, j] = await inTime(limit, signal, async (s) => { const w = await via(key), q = await fetch(`${w.base}/interactions`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...w.h }, body: JSON.stringify({ ...body as object, ...(!/"delivery":"uri"/.test(JSON.stringify((body as { response_format?: unknown }).response_format ?? '')) && { store: false }) }), signal: s }); if (key === ACCOUNT) cloud.seen(q); return [q, await q.json().catch((e) => { if (q.ok || s.aborted) throw e; return null; })] as const; }); }
    catch (e) { if (signal.aborted || e instanceof AiError) throw e; throw new AiError('Could not reach the AI service. Check your internet connection.', 0, Date.now() - t0 > 3000); }
    if (r.ok) return j; const m = (Array.isArray(j) ? j[0] : j)?.error?.message || '';
    if (own(j)) throw new AiError(m, r.status);
    // A refused request is free. Small accounts may only make a few a minute, so wait as long as Google says and go on.
    const sec = r.status === 429 && !CAPPED.test(m) ? waitFor(m) : 0; if (sec && waits < 12) { waits++; i--; await rest(sec * 1000 + 700, signal); if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); continue; }
    if (!CAPPED.test(m) && (r.status === 429 || r.status === 503) && i < 2) { await new Promise((ok) => setTimeout(ok, 2000 * 2 ** i)); if (!signal.aborted) continue; } throw new AiError(friendly(r.status, m), r.status);
  }
}
export function findMedia(n: unknown, type: 'image' | 'video' | 'audio'): { data?: string; uri?: string; mime: string } | null {
  const steps = (n as { steps?: { type: string; content?: Record<string, string>[] }[] })?.steps || []; for (const s of [...steps].reverse()) if (s.type === 'model_output') for (const c of [...(s.content || [])].reverse()) if (c.type === type && (c.data || c.uri)) return { data: c.data, uri: c.uri, mime: c.mime_type || (type === 'image' ? 'image/png' : type === 'audio' ? 'audio/wav' : 'video/mp4') }; return null;
}
const refusal = (j: unknown) => { const t = ((j as { steps?: { type: string; content?: { text?: string }[] }[] })?.steps || []).filter((s) => s.type === 'model_output').flatMap((s) => s.content || []).map((c) => c.text || '').join(' ').trim(); return t ? `The AI declined: ${t.slice(0, 220)}` : 'The AI returned nothing. Its safety filter may have blocked this request; try different wording.'; };
const b64Blob = (s: string, type: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Blob([u], { type }); };

export function editPrompt(cmd: string, words: string, i: number, n: number, padded: boolean) {
  return `Edit this photo according to this instruction: "${cmd}".\n${words ? `Change only the ${words}. ` : ''}Keep everything else exactly as it is: identity and face of anyone shown, pose, framing, ${/background/.test(words) ? '' : 'background, '}lighting and colours. Do not crop, zoom, shift or reframe; the result must line up exactly with the input photo. Match the photo's grain and sharpness and keep it photorealistic.${padded ? ' The blurred border is padding: leave it as it is.' : ''}${n > 1 ? ` This is option ${i + 1} of ${n}: give a distinct, plausible interpretation.` : ''}`;
}
/** Told to the AI when a second photo comes along. */
export const SECOND = ' Two pictures are attached. The first is the photo to edit, and the result must be that photo. The second only shows what to use for the edit: take the clothing, object, pattern or style named in the instruction from it, true to its shape, colours, patterns and labels, and fit it to the first photo’s pose, size, perspective and light. Take nothing else from the second picture: not its background, and not its people.';
export const removePrompt = 'Remove the object or person marked in solid magenta and fill the space with what would naturally be behind it. Keep everything outside the magenta area exactly as it is: do not crop, zoom, shift or reframe. No magenta may remain.';
/** Counts a request that was stopped part-way too: Google may still bill it, and the monthly limit relies on this total. */
export const billed = async <T,>(ask: Promise<T>, signal: AbortSignal, pay: (usd: number) => void, usd: number) => { try { return await ask; } catch (e) { const known = e instanceof AiError ? e : null; if (known?.paid || (signal.aborted && !known?.status)) pay(usd); throw e; } };
export async function editImage(o: { key: string; model: string; quality: Quality; prompt: string; input: HTMLCanvasElement; second?: Blob; aspect: string; signal: AbortSignal }) {
  const flat = mk(o.input.width, o.input.height), fx = ctx(flat); fx.fillStyle = '#fff'; fx.fillRect(0, 0, flat.width, flat.height); fx.drawImage(o.input, 0, 0); const data = await toB64(await toBlob(flat, 'image/jpeg', 0.94)); const f: Record<string, string> = { type: 'image', mime_type: 'image/jpeg', aspect_ratio: o.aspect }; if (o.quality !== '1K') f.image_size = o.quality;
  const j = await post({ model: o.model, input: [{ type: 'text', text: o.prompt }, { type: 'image', mime_type: 'image/jpeg', data }, ...(o.second ? [{ type: 'image', mime_type: 'image/jpeg', data: await toB64(await toBlob(await decode(o.second, 1280), 'image/jpeg', 0.92)) }] : [])], response_format: f }, o.key, o.signal); const im = findMedia(j, 'image'); if (!im?.data) throw new AiError(refusal(j)); return decode(b64Blob(im.data, im.mime));
}
/** Sends a file to the account's own Google storage, waits until it can be used, and gives back its address. Google removes it by itself after two days; the app does so at once. */
async function sendFile(b: Blob, key: string, signal: AbortSignal): Promise<{ uri: string; id: string }> {
  const mark = 'part' + crypto.randomUUID(), body = new Blob([`--${mark}\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${JSON.stringify({ file: { display_name: 'clip' } })}\r\n--${mark}\r\nContent-Type: ${b.type}\r\n\r\n`, b, `\r\n--${mark}--`]); let r: Response; try { r = await inTime(600000, signal, async (s) => { const w = await via(key); return fetch(w.base.replace(/\/v1beta$/, '/upload/v1beta') + '/files', { method: 'POST', headers: { ...w.h, 'X-Goog-Upload-Protocol': 'multipart', 'Content-Type': `multipart/related; boundary=${mark}` }, body, signal: s }); }); } catch (e) { if (signal.aborted) throw e; throw new AiError('The clip could not be sent. Check your internet connection.'); }
  const j = await r.json().catch(() => null); if (!r.ok) throw new AiError(own(j) ? j.error.message : friendly(r.status, j?.error?.message || ''), r.status); let f = j?.file as { uri?: string; name?: string; state?: string } | undefined; const id = /files\/([\w-]+)/.exec(f?.name || f?.uri || '')?.[1]; if (!id || !f?.uri) throw new AiError('The AI service did not accept the clip.'); const uri = f.uri;
  for (let i = 0; i < 60 && f?.state !== 'ACTIVE'; i++) { if (f?.state === 'FAILED') throw new AiError('The AI service could not read this clip.'); await rest(2000, signal); if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); const q = await inTime(30000, signal, async (s) => { const w = await via(key); return fetch(`${w.base}/files/${id}`, { headers: w.h, signal: s }); }).catch((e) => { if (signal.aborted) throw e; return null; }); if (q?.ok) f = await q.json(); } if (f?.state !== 'ACTIVE') throw new AiError('The AI service took too long to read the clip. Try again later.'); return { uri, id };
}
/** What changing a clip costs: the new seconds, and a little for the ones that are sent. */
export const EDIT_MAX = 10, changePrice = (sec: number, r?: Res) => sec * (filmPrice(r) + 0.0087); export const changePrompt = (cmd: string) => `${cmd.trim().replace(/[.\s]+$/, '')}. Keep everything else the same.`;
export async function makeVideo(o: { key: string; prompt: string; clip?: Blob; sent?: string; image?: HTMLCanvasElement; aspect: '16:9' | '9:16'; seconds?: number; res?: Res; signal: AbortSignal; onStatus: (s: string) => void }): Promise<Blob> {
  if (o.clip) { o.onStatus('Sending the clip…'); const f = await sendFile(o.clip, o.key, o.signal), { clip: _c, ...rest } = o; try { return await makeVideo({ ...rest, sent: f.uri }); } catch (e) { if (e instanceof AiError && /returned nothing/.test(e.message)) throw new AiError('Google returned no video. It does not offer changing videos in the EEA, Switzerland, the UK and some US states, and its safety filter blocks some requests. If you are elsewhere, try other words.'); throw e; } finally { void via(o.key).then((w) => fetch(`${w.base}/files/${f.id}`, { method: 'DELETE', headers: w.h })).catch(() => {}); } }
  const input: unknown = o.sent ? [{ type: 'video', uri: o.sent, mime_type: 'video/mp4' }, { type: 'text', text: o.prompt }] : o.image ? [{ type: 'image', mime_type: 'image/jpeg', data: await toB64(await toBlob(o.image, 'image/jpeg', 0.92)) }, { type: 'text', text: o.prompt }] : o.prompt; o.onStatus('Creating your clip. This can take a few minutes.');
  const j = await post({ model: VIDEO_MODEL, input, response_format: { type: 'video', aspect_ratio: o.aspect, ...(o.seconds ? { duration: `${o.seconds}s` } : {}), ...(o.res === '360p' ? { resolution: '360p' } : {}), delivery: 'uri' } }, o.key, o.signal), kept = (j as { id?: string } | null)?.id; if (kept && o.key !== ACCOUNT) void via(o.key).then((w) => fetch(`${w.base}/interactions/${encodeURIComponent(kept)}`, { method: 'DELETE', headers: w.h })).catch(() => {}); const v = findMedia(j, 'video'); if (v?.data) return b64Blob(v.data, v.mime); if (!v?.uri) throw new AiError(refusal(j));
  const id = /files\/([\w-]+)/.exec(v.uri)?.[1]; if (!id) throw new AiError('The AI service returned a video link the app does not recognise.'); o.onStatus('Finishing the clip…');
  // The clip is already paid for at this point, so a dropped connection must not lose it.
  const get = async <T,>(url: string, ms: number, read: (r: Response) => Promise<T>): Promise<T> => { for (let n = 0; ; n++) { try { const r = await inTime(ms, o.signal, async (s) => { const w = await via(o.key), q = await fetch(w.base + url, { headers: w.h, signal: s }); return { q, v: q.ok ? await read(q) : null }; }); if (r.q.ok) return r.v as T; if (r.q.status < 500 && r.q.status !== 429) throw new AiError(friendly(r.q.status, 'The clip could not be downloaded.'), r.q.status); } catch (e) { if (o.signal.aborted || (e instanceof AiError && e.status)) throw e; } if (n >= 7) throw new AiError('The clip was made, but the connection dropped before it could be downloaded.'); o.onStatus('Connection lost. Trying again…'); await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** n, 15000))); } };
  let ready = false; for (let i = 0; i < 150 && !ready; i++) { const s = await get(`/files/${id}`, 30000, (r) => r.json()); if (s.state === 'FAILED') throw new AiError('The AI service could not finish this clip.'); ready = s.state === 'ACTIVE'; if (!ready) await new Promise((r) => setTimeout(r, 4000)); } if (!ready) throw new AiError('The clip is taking too long. Try again later.');
  o.onStatus('Downloading…'); return new Blob([await get(`/files/${id}:download?alt=media`, 240000, (r) => r.arrayBuffer())], { type: 'video/mp4' });
}
export interface Word { text: string; start: number; end: number; who?: string } // who = which voice said it, when Google can tell
export function findWords(j: unknown): Word[] {
  const sec = (v?: string) => parseFloat(v || ''); const steps = (j as { steps?: { content?: { annotations?: { type: string; text?: string; start_offset?: string; end_offset?: string; speaker?: string }[] }[] }[] })?.steps || [];
  return steps.flatMap((s) => s.content || []).flatMap((c) => c.annotations || []).filter((a) => a.type === 'word_info' && a.text?.trim()).map((a) => ({ text: a.text!.trim(), start: sec(a.start_offset), end: sec(a.end_offset), ...(a.speaker && { who: a.speaker }) })).filter((w) => w.start >= 0 && w.end >= w.start).sort((a, b) => a.start - b.start);
}
/** Speech to text with a start and end time for every word, and who said it. Asked again without the speakers if Google turns that part down; a refused request is free. */
export const transcribe = async (key: string, wavB64: string, signal: AbortSignal, who = true): Promise<Word[]> => { try { return findWords(await post({ model: 'gemini-transcribe-1', input: [{ type: 'audio', data: wavB64, mime_type: 'audio/wav' }], generation_config: { transcription_config: { language_codes: [], mode: { type: 'verbatim', timestamp_granularities: ['word'], ...(who && { diarization_mode: 'speaker' }) } } } }, key, signal)); } catch (e) { if (who && e instanceof AiError && e.status === 400) return transcribe(key, wavB64, signal, false); throw e; } };
/** Free request that only asks whether this key may use a model. */
export async function checkKey(key: string, model: string) { let r: Response; try { r = await fetch(`${API}/models/${model}`, { headers: { 'x-goog-api-key': key } }); } catch { throw new AiError('Could not reach the AI service. Check your internet connection.'); } if (r.ok) return; const j = await r.json().catch(() => null); throw new AiError(friendly(r.status, (Array.isArray(j) ? j[0] : j)?.error?.message || ''), r.status); }
// Creator. Prices from Google's list, checked 2026-12-24. Voice and script use the rates that start on 1 January 2027, the higher ones.
export const SCRIPT_MODEL = 'gemini-3.8-flash', VOICE_MODEL = 'gemini-3.8-flash-tts', MUSIC_MODEL = 'lyria-4', VOICE_PRICE_PER_SEC = 0.00045, MUSIC_PRICE = 0.1;
// Text is billed per million tokens, and the model's thinking counts as output. The introductory rate is reported to end with 2026 and then double.
export const textRate = (at = Date.now()): [number, number] => (at < Date.UTC(2027, 0, 1) ? [0.75, 3.75] : [1.5, 7.5]);
export const SCRIPT_PRICE = 4000 / 1e6 * textRate()[1]; // what one request usually comes to; what it really came to is charged by askJson
export const textCost = (j: unknown, at?: number) => { const u = (j as { usage?: Record<string, number> })?.usage; return u?.total_output_tokens === undefined ? SCRIPT_PRICE : ((u.total_input_tokens || 0) * textRate(at)[0] + (u.total_output_tokens + (u.total_thought_tokens || 0)) * textRate(at)[1]) / 1e6; };
/** Set when the app starts, so this file does not depend on the settings. */
export const meter = { charge: (_usd: number) => {} };
export const findText = (j: unknown) => ((j as { steps?: { type: string; content?: { type?: string; text?: string }[] }[] })?.steps || []).filter((s) => s.type === 'model_output').flatMap((s) => s.content || []).map((c) => c.text || '').join('').trim();
/** Asks for an answer in a fixed shape. The answer is still checked by the caller. Charges what it really cost, so callers only pay for failures. quick = little thinking, for jobs that are not creative. */
export async function askJson(key: string, prompt: string, schema: unknown, signal: AbortSignal, quick = false, pics: Blob[] = []): Promise<unknown> {
  const j = await post({ model: SCRIPT_MODEL, input: pics.length ? [{ type: 'text', text: prompt }, ...(await Promise.all(pics.map(async (p) => ({ type: 'image', mime_type: 'image/jpeg', data: await toB64(await toBlob(await decode(p, 768), 'image/jpeg', 0.85)) }))))] : prompt, response_format: { type: 'text', mime_type: 'application/json', schema }, ...(quick && { generation_config: { thinking_level: 'low' } }) }, key, signal), t = findText(j), a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a < 0 || b < a) throw new AiError(refusal(j)); try { const r = JSON.parse(t.slice(a, b + 1)); meter.charge(textCost(j)); return r; } catch { throw new AiError('The AI’s script was cut off. Try again, or choose a shorter video.'); }
}
/** Reads text aloud exactly as written. */
export async function speak(key: string, text: string, voice: string, signal: AbortSignal, style = 'natural, engaging narrator of a short video'): Promise<Blob> {
  const j = await post({ model: VOICE_MODEL, input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }] }], response_format: { type: 'audio', mime_type: 'audio/wav' }, generation_config: { speech_config: [{ voice }] } }, key, signal), a = findMedia(j, 'audio'); if (!a?.data) throw new AiError(refusal(j)); return b64Blob(a.data, 'audio/wav');
}
export async function compose(key: string, mood: string, seconds: number, signal: AbortSignal): Promise<Blob> {
  const j = await post({ model: MUSIC_MODEL, input: `Create a ${Math.max(45, Math.round(seconds))}-second background track for a short narrated video. Mood: ${mood}. Instrumental only, no vocals, no speech. Steady level throughout, with room for a narrator's voice.` }, key, signal), a = findMedia(j, 'audio'); if (!a?.data) throw new AiError(refusal(j)); return b64Blob(a.data, a.mime === 'audio/wav' && !a.data.startsWith('UklGR') ? 'audio/mpeg' : a.mime);
}
export async function drawPicture(o: { key: string; model: string; quality: Quality; prompt: string; aspect: string; ref?: Blob | Blob[]; signal: AbortSignal }): Promise<Blob> {
  const input: unknown[] = [{ type: 'text', text: o.prompt }]; for (const r of o.ref ? [o.ref].flat() : []) input.push({ type: 'image', mime_type: 'image/jpeg', data: await toB64(await toBlob(await decode(r, 1024), 'image/jpeg', 0.9)) }); const f: Record<string, string> = { type: 'image', mime_type: 'image/jpeg', aspect_ratio: o.aspect }; if (o.quality !== '1K') f.image_size = o.quality;
  const j = await post({ model: o.model, input, response_format: f }, o.key, o.signal), im = findMedia(j, 'image'); if (!im?.data) throw new AiError(refusal(j)); return toBlob(await decode(b64Blob(im.data, im.mime)), 'image/jpeg', 0.95);
}
export { maskBounds };
