import { ALL_FORMATS, AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Input, InputAudioTrack, Mp4OutputFormat, Output } from 'mediabunny'; import { registerAacEncoder } from '@mediabunny/aac-encoder'; import { Cam, Key, valueAt } from './keys'; import { Pcm, Stretcher } from './stretch';
registerAacEncoder(); // Same tested sound encoder on every phone, instead of whatever the phone happens to have
import { clamp, ctx, decode, fit, mk, uid } from './canvas'; import { Adjust, filterAdjust, isNeutral, neutral } from './params'; import { Pass, renderer } from './gl'; import { drawLayers, Layer } from './layers'; import { getAsset } from '../db';

export type TransKind = 'none' | 'dissolve' | 'black' | 'slide' | 'wipe' | 'zoom';
export const TRANSITIONS: { id: TransKind; label: string }[] = [{ id: 'none', label: 'None' }, { id: 'dissolve', label: 'Dissolve' }, { id: 'black', label: 'Dip to black' }, { id: 'slide', label: 'Slide' }, { id: 'wipe', label: 'Wipe' }, { id: 'zoom', label: 'Zoom' }];
export interface Clip { id: string; asset: string; kind: 'video' | 'image'; name: string; srcDur: number; vw: number; vh: number; hasAudio: boolean; in: number; out: number; speed: number; volume: number; fit: 'contain' | 'cover'; zoom: number; px: number; py: number; motion: 'none' | 'in' | 'out'; adjust: Adjust; filter: { id: string; amount: number }; trans: { kind: TransKind; dur: number }; keys?: Key<Cam>[]; rev?: { asset: string; in: number; out: number; srcDur: number }; voice?: Voice; scene?: Scene } // key times are in the clip's own footage; rev = the original of a reversed clip
/** Spoken line that belongs to a clip, so it moves, copies and goes with it. It starts `delay` seconds into the clip and always plays to its end. */
export interface Voice { asset: string; dur: number; delay: number; volume: number }
/** What a clip made by the creator was made from, so it can be made again. */
export interface Scene { say: string; show: string; footage: boolean }
export interface Story { look: string; voice: string; lang: string; subject: string; ref?: string }
export interface Music { asset: string; name: string; srcDur: number; offset: number; start: number; volume: number; fade: boolean; duck?: boolean; loop?: boolean }
export interface VideoDoc { aspect: Aspect; fps: 24 | 30 | 60; clips: Clip[]; layers: Layer[]; music: Music | null; story?: Story }
export type Aspect = '9:16' | '16:9' | '1:1' | '4:5'; export const ASPECTS: Record<Aspect, number> = { '9:16': 9 / 16, '16:9': 16 / 9, '1:1': 1, '4:5': 0.8 };
export const newVideoDoc = (): VideoDoc => ({ aspect: '9:16', fps: 30, clips: [], layers: [], music: null });
export const clipDur = (c: Clip) => (c.out - c.in) / c.speed;
export interface Slot { clip: Clip; i: number; start: number; end: number; over: number } // over = seconds shared with the next clip
export function layout(d: VideoDoc): { slots: Slot[]; total: number } {
  const slots: Slot[] = []; let t = 0; d.clips.forEach((clip, i) => { const n = d.clips[i + 1], len = clipDur(clip), over = n && clip.trans.kind !== 'none' ? Math.min(clip.trans.dur, len / 2, clipDur(n) / 2) : 0; slots.push({ clip, i, start: t, end: t + len, over }); t += len - over; });
  return { slots, total: slots.length ? slots[slots.length - 1].end : 0 };
}
export const activeSlots = (slots: Slot[], t: number) => slots.filter((s) => t >= s.start && t < s.end).slice(0, 2);
export const srcTime = (s: Slot, t: number) => clamp(s.clip.in + (t - s.start) * s.clip.speed, s.clip.in, Math.max(s.clip.in, s.clip.out - 0.001));
export function splitAt(d: VideoDoc, t: number): VideoDoc | null {
  const s = activeSlots(layout(d).slots, t).at(-1); if (!s) return null; const at = srcTime(s, t); if (at - s.clip.in < 0.1 || s.clip.out - at < 0.1) return null;
  const a: Clip = { ...s.clip, out: at, trans: { kind: 'none', dur: 0.5 } }, b: Clip = { ...s.clip, id: uid(), in: at, voice: undefined, scene: undefined }; return { ...d, clips: d.clips.flatMap((c) => (c.id === s.clip.id ? [a, b] : [c])) };
}
/** Captions follow the clip they belong to when clips are moved, trimmed or removed. */
export function reflow(old: VideoDoc, d: VideoDoc): VideoDoc {
  if (old.clips === d.clips || !d.layers.some((l) => l.of)) return d; const a = new Map(layout(old).slots.map((s) => [s.clip.id, s.start])), b = new Map(layout(d).slots.map((s) => [s.clip.id, s.start]));
  return { ...d, layers: d.layers.flatMap((l) => { if (!l.of) return [l]; const y = b.get(l.of), x = a.get(l.of) ?? y; return y === undefined ? [] : y === x ? [l] : [{ ...l, start: l.start! + y - x!, end: l.end! + y - x! }]; }) };
}
/** A second copy of a clip right after it, with its own captions. */
export function copyClip(d: VideoDoc, id: string): VideoDoc { const n = uid(), clips = d.clips.flatMap((c) => (c.id === id ? [c, { ...c, id: n }] : [c])), at = (q: Clip[], k: string) => layout({ ...d, clips: q }).slots.find((s) => s.clip.id === k)?.start ?? 0, by = at(clips, n) - at(d.clips, id); const caps = d.layers.filter((l) => l.of === id).map((l) => ({ ...l, id: uid(), of: n, start: l.start! + by, end: l.end! + by })); return { ...d, clips, layers: [...d.layers, ...caps] }; }
export const outputSize = (a: Aspect, short: number): [number, number] => { const r = ASPECTS[a], e = (v: number) => Math.round(v / 2) * 2; return r >= 1 ? [e(short * r), e(short)] : [e(short), e(short / r)]; };

/** Zoom and position of a clip at a moment in its footage. */
export const clipAt = (c: Clip, src: number): Clip => (c.keys?.length ? { ...c, ...valueAt(c.keys, src) } : c);
export const docAssets = (d: VideoDoc) => [...new Set([...d.clips.flatMap((c) => (c.rev ? [c.asset, c.rev.asset] : [c.asset])), ...(d.music ? [d.music.asset] : []), ...d.clips.flatMap((c) => (c.voice ? [c.voice.asset] : [])), ...(d.story?.ref ? [d.story.ref] : [])])];

export async function probe(file: Blob, name: string, asset: string): Promise<Clip> {
  const base = { id: uid(), asset, name, in: 0, speed: 1, volume: 1, fit: 'contain' as const, zoom: 1, px: 0, py: 0, motion: 'none' as const, adjust: neutral(), filter: { id: '', amount: 100 }, trans: { kind: 'none' as const, dur: 0.5 } };
  if (file.type.startsWith('image/')) { const c = await decode(file, 2560); return { ...base, kind: 'image', srcDur: 60, vw: c.width, vh: c.height, hasAudio: false, out: 3 }; }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try { const v = await input.getPrimaryVideoTrack(); if (!v) throw new Error('That file has no video in it.'); if (!(await v.canDecode())) throw new Error('This phone cannot decode that video format.'); const a = await input.getPrimaryAudioTrack(), dur = await v.computeDuration();
    return { ...base, kind: 'video', srcDur: dur, out: dur, vw: await v.getDisplayWidth(), vh: await v.getDisplayHeight(), hasAudio: !!a && await a.canDecode() }; } catch (e) { if (/unsupported or unrecogni/i.test((e as Error).message)) throw new Error('That video cannot be opened. It may be damaged or in a format this app does not support.'); throw e; } finally { input.dispose(); }
}
export async function inspect(f: Blob) { const i = new Input({ source: new BlobSource(f), formats: ALL_FORMATS }); try { return { video: await (await i.getPrimaryVideoTrack())?.getCodec(), audio: await (await i.getPrimaryAudioTrack())?.getCodec() }; } finally { i.dispose(); } }
export async function probeAudio(file: Blob): Promise<number> { const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS }); try { const a = await input.getPrimaryAudioTrack(); if (!a || !(await a.canDecode())) throw new Error('This phone cannot read that audio file.'); return await a.computeDuration(); } finally { input.dispose(); } }

type Img = CanvasImageSource & TexImageSource; const lw = (s: Img) => (s instanceof HTMLVideoElement ? s.videoWidth : (s as HTMLCanvasElement).width), lh = (s: Img) => (s instanceof HTMLVideoElement ? s.videoHeight : (s as HTMLCanvasElement).height);
function drawClip(x: CanvasRenderingContext2D, s: Slot, img: Img, t: number, W: number, H: number) {
  const c = clipAt(s.clip, srcTime(s, t)); let src: Img = img; const iw = lw(img), ih = lh(img); if (!iw) return; const P: Pass[] = []; if (!isNeutral(c.adjust)) P.push({ t: 'adjust', a: c.adjust }); const f = filterAdjust(c.filter.id); if (f && c.filter.amount) P.push({ t: 'adjust', a: f, amount: c.filter.amount / 100 });
  if (P.length) src = renderer().run(img, ...fit(iw, ih, Math.max(W, H)), P); const contain = Math.min(W / iw, H / ih), cover = Math.max(W / iw, H / ih), p = clamp((t - s.start) / (s.end - s.start), 0, 1), k = (c.fit === 'cover' ? cover : contain) * c.zoom * (c.motion === 'in' ? 1 + 0.18 * p : c.motion === 'out' ? 1.18 - 0.18 * p : 1);
  if (c.fit === 'contain' && cover / contain > 1.01) { x.save(); x.filter = `blur(${Math.round(Math.max(W, H) / 40)}px) brightness(.55)`; const b = cover * 1.12; x.drawImage(src, (W - iw * b) / 2, (H - ih * b) / 2, iw * b, ih * b); x.restore(); }
  x.drawImage(src, (W - iw * k) / 2 + c.px * W, (H - ih * k) / 2 + c.py * H, iw * k, ih * k);
}
let bufA: HTMLCanvasElement | null = null;
/** Draws one finished frame. Preview and export both call this, so what is previewed is what is saved. */
export function drawFrame(x: CanvasRenderingContext2D, d: VideoDoc, slots: Slot[], t: number, W: number, H: number, get: (s: Slot) => Img | null, hideLayers = false) {
  x.save(); x.globalAlpha = 1; x.fillStyle = '#000'; x.fillRect(0, 0, W, H); const act = activeSlots(slots, t), one = (c: CanvasRenderingContext2D, s: Slot) => { const g = get(s); if (g) drawClip(c, s, g, t, W, H); };
  if (act.length === 1) one(x, act[0]); else if (act.length === 2) {
    const [a, b] = act, p = clamp((t - b.start) / a.over, 0, 1), e = p < 0.5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2; one(x, a); if (!bufA || bufA.width !== W || bufA.height !== H) bufA = mk(W, H); const bx = ctx(bufA); bx.fillStyle = '#000'; bx.fillRect(0, 0, W, H); one(bx, b); const k = a.clip.trans.kind;
    if (k === 'dissolve') { x.globalAlpha = p; x.drawImage(bufA, 0, 0); } else if (k === 'black') { if (p >= 0.5) x.drawImage(bufA, 0, 0); x.globalAlpha = 1 - Math.abs(2 * p - 1); x.fillRect(0, 0, W, H); }
    else if (k === 'slide') { x.drawImage(x.canvas, -e * W, 0); x.drawImage(bufA, (1 - e) * W, 0); } else if (k === 'wipe') { x.beginPath(); x.rect(0, 0, e * W, H); x.clip(); x.drawImage(bufA, 0, 0); }
    else { x.globalAlpha = e; const z = 1.35 - 0.35 * e; x.drawImage(bufA, W / 2 * (1 - z), H / 2 * (1 - z), W * z, H * z); }
  } x.restore(); if (!hideLayers) drawLayers(x, d.layers, W, H, t);
}
/** Volume of a clip at time t, crossfading under a transition. */
export function gainAt(slots: Slot[], s: Slot, t: number) { const prev = slots[s.i - 1]; let g = s.clip.volume; if (prev?.over && t < s.start + prev.over) g *= (t - s.start) / prev.over; if (s.over && t > s.end - s.over) g *= (s.end - t) / s.over; return Math.max(0, g); }
export interface Line { id: string; v: Voice; start: number; end: number }
/** Every spoken line with its place on the timeline. */
export const spoken = (slots: Slot[], total: number): Line[] => slots.flatMap((s) => { const v = s.clip.voice; if (!v || v.volume <= 0) return []; const start = s.start + v.delay; return start < total ? [{ id: 'voice' + s.clip.id, v, start, end: Math.min(total, start + v.dur) }] : []; });
const DUCK = 0.3, RAMP = 0.35;
/** 1 while nobody speaks, easing down to a third during speech. Short gaps between lines stay low, so the music does not pump. */
export function duckAt(lines: Line[], t: number) { let k = 0; for (const l of lines) k = Math.max(k, clamp(Math.min((t - l.start) / RAMP + 1, (l.end - t) / RAMP + 2.6), 0, 1)); return 1 - (1 - DUCK) * k; }
export const musicEnd = (m: Music, total: number) => (m.loop ? total : Math.min(total, m.start + m.srcDur - m.offset));
export const musicGain = (m: Music, t: number, total: number, lines: Line[] = []) => (t < m.start ? 0 : m.volume * (m.fade ? clamp(Math.min((t - m.start) / 1, (total - t) / 2), 0, 1) : 1) * (m.duck ? duckAt(lines, t) : 1));

const images = new Map<string, HTMLCanvasElement>(); export async function clipImage(asset: string) { let c = images.get(asset); if (!c) { c = await decode(await getAsset(asset), 2560); images.set(asset, c); if (images.size > 12) images.delete(images.keys().next().value!); } return c; }

export class Player {
  t = 0; playing = false; private els = new Map<string, HTMLVideoElement>(); private imgs = new Map<string, HTMLCanvasElement>(); private music: HTMLAudioElement | null = null; private musicAsset = ''; private lines: Line[] = []; private voices = new Map<string, HTMLAudioElement>(); private raf = 0; private last = 0; private slots: Slot[] = []; private total = 0; private urls = new Map<string, string>(); private dead = false; hideLayers = false;
  constructor(private canvas: HTMLCanvasElement, private doc: VideoDoc, private onTime: (t: number, playing: boolean) => void) { this.setDoc(doc); }
  setDoc(d: VideoDoc) { this.doc = d; const l = layout(d); this.slots = l.slots; this.total = l.total; this.lines = spoken(l.slots, l.total); this.t = Math.min(this.t, Math.max(0, l.total - 0.001)); const [w, h] = outputSize(d.aspect, 540); if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    for (const [id, e] of this.els) if (!d.clips.some((c) => c.id === id && c.asset === e.dataset.asset)) this.drop(id, e); for (const [id, a] of this.voices) if (!this.lines.some((q) => q.id === id && q.v.asset === a.dataset.asset)) { a.pause(); this.voices.delete(id); } void this.syncMusic(); this.sync(); this.draw(); }
  private async url(a: string) { let u = this.urls.get(a); if (!u) { u = URL.createObjectURL(await getAsset(a)); this.urls.set(a, u); } return u; }
  private drop(id: string, e: HTMLVideoElement) { e.pause(); e.removeAttribute('src'); e.load(); this.els.delete(id); }
  private ensure(s: Slot) { const c = s.clip; if (c.kind === 'image') { if (!this.imgs.has(c.asset)) void clipImage(c.asset).then((i) => { this.imgs.set(c.asset, i); this.draw(); }); return; } if (this.els.has(c.id)) return;
    const e = document.createElement('video'); e.playsInline = true; e.preload = 'auto'; e.dataset.asset = c.asset; e.onseeked = e.onloadeddata = () => { if (!this.playing) this.draw(); }; this.els.set(c.id, e); void this.url(c.asset).then((u) => { if (this.dead || this.els.get(c.id) !== e) return; e.src = u; e.currentTime = srcTime(s, this.t); }).catch(() => {}); }
  private async syncMusic() { const m = this.doc.music; if (!m) { this.music?.pause(); this.music = null; this.musicAsset = ''; return; } if (this.musicAsset === m.asset) return; this.musicAsset = m.asset; this.music?.pause(); const a = new Audio(); this.music = a; a.src = await this.url(m.asset); }
  /** Keeps only the current and next clip decoding; phones allow few video decoders at once. */
  private sync() {
    const act = activeSlots(this.slots, this.t), next = this.slots.find((s) => s.start > this.t && s.start - this.t < 2.5), keep = new Set([...act, ...(next ? [next] : [])].map((s) => s.clip.id)); for (const [id, e] of this.els) if (!keep.has(id)) this.drop(id, e);
    for (const s of act) { this.ensure(s); const e = this.els.get(s.clip.id); if (!e || !e.src) continue; const st = srcTime(s, this.t); e.playbackRate = clamp(s.clip.speed, 0.25, 4); e.volume = clamp(gainAt(this.slots, s, this.t), 0, 1);
      if (this.playing) { if (Math.abs(e.currentTime - st) > 0.3 && !e.seeking) e.currentTime = st; if (e.paused) void e.play().catch(() => {}); } else { if (!e.paused) e.pause(); if (Math.abs(e.currentTime - st) > 0.015) e.currentTime = st; } }
    if (next && !act.includes(next)) { this.ensure(next); const e = this.els.get(next.clip.id); if (e?.src) { if (!e.paused) e.pause(); if (Math.abs(e.currentTime - next.clip.in) > 0.05 && !e.seeking) e.currentTime = next.clip.in; } }
    const m = this.doc.music, a = this.music; if (m && a) { const span = Math.max(0.1, m.srcDur - m.offset), mt = m.offset + (m.loop ? Math.max(0, this.t - m.start) % span : this.t - m.start), on = this.playing && this.t >= m.start && mt < m.srcDur; a.volume = clamp(musicGain(m, this.t, this.total, this.lines), 0, 1); if (on) { if (Math.abs(a.currentTime - mt) > 0.25) a.currentTime = mt; if (a.paused) void a.play().catch(() => {}); } else if (!a.paused) a.pause(); }
    for (const l of this.lines) { const near = this.t > l.start - 3 && this.t < l.end; let v = this.voices.get(l.id); if (!near) { if (v) { v.pause(); this.voices.delete(l.id); } continue; } if (!v) { v = new Audio(); v.preload = 'auto'; v.dataset.asset = l.v.asset; this.voices.set(l.id, v); const e = v; void this.url(l.v.asset).then((u) => { if (!this.dead) e.src = u; }).catch(() => {}); continue; }
      if (!v.src) continue; const at = this.t - l.start; v.volume = clamp(l.v.volume, 0, 1); if (this.playing && at >= 0) { if (Math.abs(v.currentTime - at) > 0.2 && !v.seeking) v.currentTime = at; if (v.paused && !v.ended) void v.play().catch(() => {}); } else if (!v.paused) v.pause(); }
  }
  draw = () => { if (this.dead) return; drawFrame(ctx(this.canvas), this.doc, this.slots, this.t, this.canvas.width, this.canvas.height, (s) => (s.clip.kind === 'image' ? this.imgs.get(s.clip.asset) || null : ((e) => (e && e.readyState >= 2 ? e : null))(this.els.get(s.clip.id))), this.hideLayers); };
  private tick = (now: number) => { if (!this.playing) return; const act = activeSlots(this.slots, this.t), waiting = act.some((s) => s.clip.kind === 'video' && (this.els.get(s.clip.id)?.readyState || 0) < 2); if (!waiting) this.t += Math.min(0.1, (now - this.last) / 1000); this.last = now; if (this.t >= this.total) { this.t = 0; this.pause(); return; } this.sync(); this.draw(); this.onTime(this.t, true); this.raf = requestAnimationFrame(this.tick); };
  play() { if (this.playing || !this.total) return; if (this.t >= this.total - 0.05) this.t = 0; this.playing = true; this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); this.onTime(this.t, true); }
  pause() { this.playing = false; cancelAnimationFrame(this.raf); this.sync(); this.draw(); this.onTime(this.t, false); }
  seek(t: number) { this.t = clamp(t, 0, Math.max(0, this.total - 0.001)); this.sync(); this.draw(); this.onTime(this.t, this.playing); }
  destroy() { this.dead = true; this.playing = false; cancelAnimationFrame(this.raf); for (const [id, e] of this.els) this.drop(id, e); this.music?.pause(); this.voices.forEach((v) => v.pause()); this.urls.forEach((u) => URL.revokeObjectURL(u)); }
}

export async function filmstrip(c: Clip, n: number, h = 64): Promise<string> {
  const ar = c.vw / c.vh, w = Math.max(24, Math.round(h * Math.min(ar, 1.2))), out = mk(w * n, h), x = ctx(out); const put = (s: CanvasImageSource, i: number, iw: number, ih: number) => { const k = Math.max(w / iw, h / ih); x.save(); x.beginPath(); x.rect(i * w, 0, w, h); x.clip(); x.drawImage(s, i * w + (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k); x.restore(); };
  if (c.kind === 'image') { const i = await clipImage(c.asset); for (let k = 0; k < n; k++) put(i, k, i.width, i.height); } else { const input = new Input({ source: new BlobSource(await getAsset(c.asset)), formats: ALL_FORMATS }); try { const v = (await input.getPrimaryVideoTrack())!, sink = new CanvasSink(v, { height: h * 2, poolSize: 1 }); const ts = Array.from({ length: n }, (_, i) => c.srcDur * (i + 0.5) / n); let i = 0; for await (const f of sink.canvasesAtTimestamps(ts)) { if (f) put(f.canvas, i, f.canvas.width, f.canvas.height); i++; } } finally { input.dispose(); } } return out.toDataURL('image/jpeg', 0.7);
}

export interface ExportOpts { short: 720 | 1080 | 2160; fps: number; signal: AbortSignal; onProgress: (p: number) => void }
export interface ExportResult { blob: Blob; codec: string; audio: string | null }
const RATE = 48000, CHUNK = 10;
export async function exportVideo(d: VideoDoc, o: ExportOpts): Promise<ExportResult> {
  const { slots, total } = layout(d); if (!total) throw new Error('Add at least one clip first.'); const [w0, h0] = outputSize(d.aspect, o.short), bitrate = Math.round(w0 * h0 * o.fps * (o.short >= 2160 ? 0.09 : 0.13));
  // Some phone encoders reject sizes that are not a multiple of 16; pickCodec falls back to one that is.
  const { codec, W, H } = await pickCodec(w0, h0, bitrate), io = opener(), open = io.open, mx = new Mixer(d, slots, total, open);
  const canvas = mk(W, H), x = ctx(canvas); x.imageSmoothingQuality = 'high'; const out = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new BufferTarget() }), vs = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 }); out.addVideoTrack(vs, { frameRate: o.fps });
  const sound = slots.some((s) => s.clip.hasAudio && s.clip.volume > 0) || spoken(slots, total).length > 0 || (d.music && d.music.volume > 0), ac = sound ? await getFirstEncodableAudioCodec(['aac', 'opus', 'mp3'], { numberOfChannels: 2, sampleRate: RATE }) : null; if (sound && !ac) throw new Error('This phone cannot encode sound for video export.'); const as = ac ? new AudioBufferSource({ codec: ac, bitrate: 192000 }) : null; if (as) out.addAudioTrack(as);
  const N = Math.max(1, Math.round(total * o.fps)), stop = () => { if (o.signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }; const gens = new Map<string, AsyncGenerator<{ canvas: HTMLCanvasElement | OffscreenCanvas } | null, void, unknown>>(), cur = new Map<string, Img>();
  const frameT = (n: number) => Math.min(n / o.fps, total - 1e-4); const audioTo = async (from: number) => { if (as) await as.add(await mx.piece(from, Math.min(total, from + CHUNK))); };
  try {
    await out.start(); let audioAt = 0;
    for (let n = 0; n < N; n++) {
      stop(); const t = frameT(n); if (as && t >= audioAt) { await audioTo(audioAt); audioAt += CHUNK; }
      for (const s of activeSlots(slots, t)) { const c = s.clip; if (c.kind === 'image') { cur.set(c.id, await clipImage(c.asset)); continue; } let g = gens.get(c.id);
        if (!g) { const v = (await (await open(c.asset)).getPrimaryVideoTrack())!, first = await v.getFirstTimestamp(); const ts: number[] = []; for (let k = n; k < N && frameT(k) < s.end; k++) ts.push(Math.max(first, srcTime(s, frameT(k)))); const [fw, fh] = fit(c.vw, c.vh, Math.round(Math.max(W, H) * Math.max(1, Math.min(2, Math.max(c.zoom, ...(c.keys || []).map((k) => k.zoom)))))); g = new CanvasSink(v, { width: fw, height: fh, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(ts); gens.set(c.id, g); }
        const f = await g.next(); if (f.value) cur.set(c.id, f.value.canvas as Img); }
      drawFrame(x, d, slots, t, W, H, (s) => cur.get(s.clip.id) || null); await vs.add(n / o.fps, 1 / o.fps); for (const [id, g] of gens) if (slots.find((s) => s.clip.id === id)!.end <= t) { await g.return(); gens.delete(id); cur.delete(id); }
      if (n % 5 === 0) { o.onProgress(n / N); await new Promise((r) => setTimeout(r)); }
    }
    await out.finalize(); o.onProgress(1); return { blob: new Blob([out.target.buffer!], { type: 'video/mp4' }), codec, audio: ac };
  } catch (e) { await out.cancel().catch(() => {}); throw e; } finally { for (const g of gens.values()) await g.return().catch(() => {}); await mx.close(); io.close(); }
}
/** Decoded stereo sound of a stretch of a file, resampled, starting exactly at `from`. Gaps become silence. */
async function* pcm(tr: InputAudioTrack, from: number, to: number, rate: number): AsyncGenerator<Pcm, void, unknown> {
  let at = 0; const total = Math.max(0, Math.round((to - from) * rate));
  for await (const w of new AudioBufferSink(tr).buffers(from, to)) {
    const b = w.buffer, a0 = Math.round((w.timestamp - from) * rate), n = Math.round(w.duration * rate), L = b.getChannelData(0), R = b.numberOfChannels > 1 ? b.getChannelData(1) : L; if (a0 > at) { yield [new Float32Array(a0 - at), new Float32Array(a0 - at)]; at = a0; }
    const s = Math.max(0, at - a0), e = Math.min(n, total - a0); if (e <= s) continue; const o: Pcm = [new Float32Array(e - s), new Float32Array(e - s)], q = b.sampleRate / rate, last = b.length - 1;
    if (q > 2) for (let i = s; i < e; i++) { const f = Math.floor(i * q), g = Math.max(f + 1, Math.floor((i + 1) * q)); let l = 0, r = 0, c = 0; for (let k = f; k < g && k <= last; k++) { l += L[k]; r += R[k]; c++; } o[0][i - s] = l / (c || 1); o[1][i - s] = r / (c || 1); }
    else for (let i = s; i < e; i++) { const p = i * q, f = Math.min(last, Math.floor(p)), g = Math.min(last, f + 1), u = p - f; o[0][i - s] = L[f] + (L[g] - L[f]) * u; o[1][i - s] = R[f] + (R[g] - R[f]) * u; }
    yield o; at = a0 + e;
  } if (at < total) yield [new Float32Array(total - at), new Float32Array(total - at)];
}
/** Mixes all sound in order, a piece at a time, so a long project never needs its whole soundtrack in memory. */
class Mixer {
  private src = new Map<string, Stretcher | { speed: 1; pull: (n: number) => Promise<Pcm> } | null>(); private gens: AsyncGenerator<Pcm, void, unknown>[] = [];
  constructor(private d: VideoDoc, private slots: Slot[], private total: number, private open: (a: string) => Promise<Input>, private rate = RATE) {}
  private async voice(id: string, asset: string, a: number, b: number, speed: number) {
    let v = this.src.get(id); if (v !== undefined) return v; const tr = await (await this.open(asset)).getPrimaryAudioTrack(); if (!tr) { this.src.set(id, null); return null; } const g = pcm(tr, a, b, this.rate); this.gens.push(g); const read = async () => (await g.next()).value || null;
    if (speed !== 1) v = new Stretcher(speed, read); else { let rest: Pcm | null = null; v = { speed: 1, pull: async (n) => { const o: Pcm = [new Float32Array(n), new Float32Array(n)]; let k = 0; while (k < n) { rest ??= await read(); if (!rest) break; const m = Math.min(n - k, rest[0].length); for (let c = 0; c < 2; c++) o[c].set(rest[c].subarray(0, m), k); rest = m === rest[0].length ? null : rest.map((q) => q.subarray(m)) as Pcm; k += m; } return o; } }; } this.src.set(id, v); return v;
  }
  /** Must be called with pieces that follow each other. */
  async piece(from: number, to: number): Promise<AudioBuffer> {
    const R = this.rate, f0 = Math.round(from * R), f1 = Math.max(f0 + 1, Math.round(to * R)), out = new AudioBuffer({ numberOfChannels: 2, length: f1 - f0, sampleRate: R }), ch: Pcm = [out.getChannelData(0), out.getChannelData(1)];
    const add = async (id: string, asset: string, a: number, b: number, s0: number, s1: number, speed: number, gain: (t: number) => number) => { const A = Math.max(f0, Math.round(a * R)), B = Math.min(f1, Math.round(b * R)); if (B <= A) return; const v = await this.voice(id, asset, s0, s1, speed); if (!v) return; const p = await v.pull(B - A); let g0 = gain(A / R); for (let i = 0; i < B - A; i += 480) { const m = Math.min(480, B - A - i), g1 = gain((A + i + m) / R); for (let c = 0; c < 2; c++) for (let k = 0; k < m; k++) ch[c][A - f0 + i + k] += p[c][i + k] * (g0 + (g1 - g0) * k / m); g0 = g1; } };
    for (const s of this.slots) if (s.clip.hasAudio && s.clip.volume > 0) await add(s.clip.id, s.clip.asset, s.start, s.end, s.clip.in, s.clip.out, s.clip.speed, (t) => gainAt(this.slots, s, t));
    const m = this.d.music, lines = spoken(this.slots, this.total);
    for (const l of lines) await add(l.id, l.v.asset, l.start, l.end, 0, l.v.dur, 1, () => l.v.volume);
    if (m && m.volume > 0) { const span = Math.max(0.1, m.srcDur - m.offset), end = musicEnd(m, this.total); for (let k = 0, a = m.start; a < end; k++, a += span) if (a < to && a + span > from) await add('music' + k, m.asset, a, Math.min(end, a + span), m.offset, m.srcDur, 1, (t) => musicGain(m, t, this.total, lines)); }
    // Loud passages are eased down instead of cracking.
    for (const c of ch) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > 0.9) c[i] = Math.sign(c[i]) * (0.9 + 0.1 * Math.tanh((v - 0.9) * 10)); } return out;
  }
  async close() { for (const g of this.gens) await g.return().catch(() => {}); }
}
const opener = () => { const m = new Map<string, Input>(); return { open: async (a: string) => { let i = m.get(a); if (!i) { i = new Input({ source: new BlobSource(await getAsset(a)), formats: ALL_FORMATS }); m.set(a, i); } return i; }, close: () => m.forEach((i) => i.dispose()) }; };
/** The whole project's sound as one mono track. */
export async function soundtrack(d: VideoDoc, rate: number, signal: AbortSignal): Promise<Float32Array> {
  const { slots, total } = layout(d), io = opener(), mx = new Mixer(d, slots, total, io.open, rate), out = new Float32Array(Math.round(total * rate) + 1); try { for (let t = 0; t < total; t += CHUNK) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); const b = await mx.piece(t, Math.min(total, t + CHUNK)), l = b.getChannelData(0), r = b.getChannelData(1), k = Math.round(t * rate); for (let i = 0; i < b.length && k + i < out.length; i++) out[k + i] = (l[i] + r[i]) / 2; } return out; } finally { await mx.close(); io.close(); }
}
const pickCodec = async (W: number, H: number, bitrate: number) => { let codec = await getFirstEncodableVideoCodec(['avc'], { width: W, height: H, bitrate }); if (!codec) { W = Math.round(W / 16) * 16; H = Math.round(H / 16) * 16; codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1', 'vp8'], { width: W, height: H, bitrate }); } if (!codec) throw new Error('This phone cannot encode video at that size. Try 720p.'); return { codec, W, H }; };
/** Writes a backwards copy of the used part of a clip. Works from the end in short pieces, because video can only be decoded forwards. */
export async function reverseClip(c: Clip, signal: AbortSignal, onProgress: (p: number) => void): Promise<{ blob: Blob; dur: number }> {
  const io = opener(), stop = () => { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }; let out: Output<Mp4OutputFormat, BufferTarget> | null = null;
  try {
    const input = await io.open(c.asset), v = (await input.getPrimaryVideoTrack())!, au = c.hasAudio ? await input.getPrimaryAudioTrack() : null, first = await v.getFirstTimestamp(), a = Math.max(c.in, first), b = c.out, dur = b - a, fps = clamp(Math.round((await v.computePacketStats(120)).averagePacketRate) || 30, 10, 60), N = Math.max(1, Math.round(dur * fps));
    const [w0, h0] = fit(c.vw, c.vh, 1920), bitrate = Math.round(w0 * h0 * fps * 0.17), { codec, W, H } = await pickCodec(Math.round(w0 / 2) * 2, Math.round(h0 / 2) * 2, bitrate), canvas = mk(W, H), x = ctx(canvas), vs = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 1 }); out = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new BufferTarget() }); out.addVideoTrack(vs, { frameRate: fps });
    const as = au ? new AudioBufferSource({ codec: 'aac', bitrate: 192000 }) : null; if (as) out.addAudioTrack(as); await out.start(); const sink = new CanvasSink(v, { width: W, height: H, fit: 'fill', poolSize: 0 }), G = 12; let said = 0;
    for (let n = 0; n < N; n += G) { stop(); if (as && n / fps >= said) { const e = Math.min(dur, said + CHUNK), parts: Pcm[] = []; for await (const p of pcm(au!, b - e, b - said, RATE)) parts.push(p); const len = parts.reduce((s, p) => s + p[0].length, 0), buf = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, len), sampleRate: RATE }); for (let k = 0; k < 2; k++) { const o = buf.getChannelData(k); let i = len; for (const p of parts) for (const q of p[k]) o[--i] = q; } await as.add(buf); said = e; }
      const m = Math.min(G, N - n), ts = Array.from({ length: m }, (_, i) => clamp(b - (n + m - 1 - i + 0.5) / fps, first, b)), got: (CanvasImageSource | null)[] = []; for await (const f of sink.canvasesAtTimestamps(ts)) got.push(f?.canvas || null); for (let i = m - 1; i >= 0; i--) { if (got[i]) x.drawImage(got[i]!, 0, 0); await vs.add((n + m - 1 - i) / fps, 1 / fps); } onProgress((n + m) / N); await new Promise((r) => setTimeout(r)); }
    await out.finalize(); return { blob: new Blob([out.target.buffer!], { type: 'video/mp4' }), dur: N / fps };
  } catch (e) { await out?.cancel().catch(() => {}); throw e; } finally { io.close(); }
}
