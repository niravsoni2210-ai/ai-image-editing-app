// What a request may be, and what it costs. Only the requests the app itself makes are let through, so nobody can use the key for anything else.
// Prices are US dollars from Google's list, the same as in src/engine/ai.ts. A test compares the two.
export const IMAGE = { 'gemini-nano-banana-2.1': { '1K': 0.046, '2K': 0.063 }, 'gemini-3.1-flash-lite-image': { '1K': 0.046, '2K': 0.046 } };
export const VIDEO = 'gemini-omni-1.2-flash', TEXT = 'gemini-3.8-flash', VOICE = 'gemini-3.8-flash-tts', MUSIC = 'lyria-4', LISTEN = 'gemini-transcribe-1';
export const PER_SEC = { '720p': 0.07, '360p': 0.0232 }, SENT_PER_SEC = 0.0087, CLIP_MAX = 15, CHANGE_MAX = 10, VOICE_PER_SEC = 0.00045, LISTEN_PER_MIN = 0.0032, MUSIC_EACH = 0.1, HEARD_MAX = 600, WORDS_MAX = 16000;
export const textRate = (at = Date.now()) => (at < Date.UTC(2027, 0, 1) ? [0.75, 3.75] : [1.5, 7.5]);
const RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9'];
export const FILE = 'https://generativelanguage.googleapis.com/v1beta/files/';
export class Refused extends Error { constructor(message, status = 400, code = 'refused') { super(message); this.status = status; this.code = code; } }
const no = (why) => { throw new Refused(`This request is not one the app makes (${why}).`); };
const text = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v : no('text'));
const data = (v) => (typeof v === 'string' && v.length > 20 && /^[A-Za-z0-9+/]+=*$/.test(v.slice(0, 200)) ? v : no('data'));
/** Length of the sound the app sends: plain 16-bit mono, with the header the app writes. Anything else is refused, as a header can lie about its length. */
export function heardSeconds(b64) { const b = Buffer.from(b64.slice(0, 60), 'base64'), size = Buffer.byteLength(b64, 'base64'), u = (n) => b.readUInt32LE(n), t = (a, z) => b.toString('latin1', a, z); if (b.length < 44 || t(0, 4) !== 'RIFF' || t(8, 16) !== 'WAVEfmt ' || u(16) !== 16 || b.readUInt16LE(20) !== 1 || b.readUInt16LE(22) !== 1 || u(24) !== 16000 || u(28) !== 32000 || b.readUInt16LE(32) !== 2 || b.readUInt16LE(34) !== 16 || t(36, 40) !== 'data') return 0; const sec = (size - 44) / 32000; return sec <= HEARD_MAX ? sec : 0; }
/** Length of the speech Google sent back. */
export function wavSeconds(b64) {
  const b = Buffer.from(b64.slice(0, 8192), 'base64'), size = Buffer.byteLength(b64, 'base64'); if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF') return 0;
  let at = 12, rate = 0; while (at + 8 <= b.length) { const id = b.toString('latin1', at, at + 4), n = b.readUInt32LE(at + 4); if (id === 'fmt ' && at + 24 <= b.length) rate = b.readUInt32LE(at + 12) * b.readUInt16LE(at + 20); if (id === 'data') return rate ? (size - at - 8) / rate : 0; at += 8 + n + (n & 1); } return 0;
}
/** Text and pictures, in the order they came. */
const parts = (input, maxText, maxPics) => { if (typeof input === 'string') return text(input, maxText); if (!Array.isArray(input) || !input.length) no('input'); let pics = 0; const out = input.map((p) => (p?.type === 'text' ? { type: 'text', text: text(p.text, maxText) } : p?.type === 'image' && ++pics <= maxPics ? { type: 'image', mime_type: 'image/jpeg', data: data(p.data) } : no('input part'))); if (!out.some((p) => p.type === 'text')) no('no words'); return out; };
export const media = (j, type) => (j?.steps || []).filter((s) => s.type === 'model_output').flatMap((s) => s.content || []).find((c) => c.type === type && (c.data || c.uri)) || null;
const said = (j) => (j?.steps || []).some((s) => s.type === 'model_output' && (s.content || []).some((c) => c.text || c.annotations));
const textCost = (j, guess, at) => { const u = j?.usage, [a, b] = textRate(at); return u?.total_output_tokens === undefined ? guess : ((u.total_input_tokens || 0) * a + (u.total_output_tokens + (u.total_thought_tokens || 0)) * b) / 1e6; };

/** What Google bills for an answer, also when nothing useful came back. Counts towards the limit for the day, whoever pays. */
export const billed = (j, at) => (j?.usage ? textCost(j, 0, at) : 0);
/** Checks a request and rebuilds it from the parts that are allowed. hold = what the person must have, most = the most it can come to, real(answer) = what they pay in the end; 0 when there was no result. */
export function plan(q, at = Date.now()) { const p = check(q, at); return { most: p.hold, ...p, body: { ...p.body, ...(p.body.response_format?.delivery !== 'uri' && { store: false }) } }; } // store: false = Google does not keep the request. It refuses that for clips
function check(q, at) {
  const f = q?.response_format || {}, m = q?.model;
  if (Object.hasOwn(IMAGE, m)) {
    if (!RATIOS.includes(f.aspect_ratio)) no('shape'); const size = f.image_size === undefined ? '1K' : f.image_size === '2K' ? '2K' : no('size'), usd = IMAGE[m][size];
    return { what: 'picture', hold: usd, real: (j) => (media(j, 'image') ? usd : 0), body: { model: m, input: parts(q.input, 20000, 8), response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: f.aspect_ratio, ...(size === '2K' && { image_size: size }) } } };
  }
  if (m === VIDEO) {
    if (!['16:9', '9:16'].includes(f.aspect_ratio)) no('shape'); const res = f.resolution === undefined ? '720p' : f.resolution === '360p' ? '360p' : no('size'), sent = Array.isArray(q.input) && q.input.find((p) => p?.type === 'video');
    const sec = f.duration === undefined ? 0 : Number(/^(\d{1,2})s$/.exec(f.duration)?.[1]) || no('length'); if (sec > CLIP_MAX || (!sec && !sent)) no('length');
    const input = sent ? [{ type: 'video', uri: FILE + (/^https:\/\/[\w.-]+\/v1beta\/files\/([\w-]{1,60})$/.exec(text(sent.uri, 200))?.[1] || no('file')), mime_type: 'video/mp4' }, { type: 'text', text: text(q.input.find((p) => p?.type === 'text')?.text, 20000) }] : parts(q.input, 20000, 1), usd = (sec || CHANGE_MAX) * (PER_SEC[res] + (sent ? SENT_PER_SEC : 0));
    // A changed clip is as long as the one that was sent. Google's count of what it made says how long that was.
    const real = (j) => { if (!media(j, 'video')) return 0; const n = j.usage?.output_tokens_by_modality?.find((x) => x.modality === 'video')?.tokens; return sent && n ? n / (res === '360p' ? 1931 : 5833) * (PER_SEC[res] + SENT_PER_SEC) : usd; };
    return { what: sent ? 'changed clip' : 'clip', hold: usd, real, file: sent ? input[0].uri : '', body: { model: m, input, response_format: { type: 'video', aspect_ratio: f.aspect_ratio, ...(sec && { duration: `${sec}s` }), ...(res === '360p' && { resolution: res }), delivery: 'uri' } } };
  }
  if (m === TEXT) {
    if (f.mime_type !== 'application/json' || !f.schema || typeof f.schema !== 'object' || JSON.stringify(f.schema).length > 20000) no('answer'); const input = parts(q.input, 200000, 24), chars = typeof input === 'string' ? input.length : input.reduce((n, p) => n + (p.text?.length || 4400), 0), [a, b] = textRate(at), guess = (chars / 4 * a + 5000 * b) / 1e6;
    return { what: 'script', hold: guess, most: (chars / 4 * a + WORDS_MAX * b) / 1e6, real: (j) => (said(j) ? textCost(j, guess, at) : 0), body: { model: m, input, response_format: { type: 'text', mime_type: 'application/json', schema: f.schema }, generation_config: { max_output_tokens: WORDS_MAX, ...(q.generation_config?.thinking_level === 'low' && { thinking_level: 'low' }) } } };
  }
  if (m === VOICE) {
    const c = q.input?.[0]?.content?.[0], say = text(c?.text, 6000), style = text(c?.annotations?.[0]?.style, 1000), voice = q.generation_config?.speech_config?.[0]?.voice; if (!/^[A-Za-z]{2,30}$/.test(voice || '')) no('voice');
    return { what: 'voice', hold: Math.max(0.002, say.length / 6 * VOICE_PER_SEC), real: (j) => { const x = media(j, 'audio'); return x?.data ? (wavSeconds(x.data) || say.length / 13) * VOICE_PER_SEC : 0; }, body: { model: m, input: [{ type: 'user_input', content: [{ type: 'text', text: say, annotations: [{ type: 'speech_metadata', style }] }] }], response_format: { type: 'audio', mime_type: 'audio/wav' }, generation_config: { speech_config: [{ voice }] } } };
  }
  if (m === LISTEN) {
    const x = q.input?.[0], sec = x?.type === 'audio' ? heardSeconds(data(x.data)) : 0; if (!sec) no('sound'); const usd = sec / 60 * LISTEN_PER_MIN, who = q.generation_config?.transcription_config?.mode?.diarization_mode === 'speaker';
    return { what: 'captions', hold: usd, real: () => usd, body: { model: m, input: [{ type: 'audio', data: x.data, mime_type: 'audio/wav' }], generation_config: { transcription_config: { language_codes: [], mode: { type: 'verbatim', timestamp_granularities: ['word'], ...(who && { diarization_mode: 'speaker' }) } } } } };
  }
  if (m === MUSIC) return { what: 'music', hold: MUSIC_EACH, real: (j) => (media(j, 'audio') ? MUSIC_EACH : 0), body: { model: m, input: text(q.input, 4000) } };
  return no('model');
}
/** 1 credit = 1 US cent of AI. Balances are kept in thousandths of a credit, so small jobs are not rounded up to a whole one. */
export const units = (usd) => Math.ceil(usd * 1e5 - 1e-6);
