import { ALL_FORMATS, AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Input, InputAudioTrack, Mp4OutputFormat, Output } from 'mediabunny'; import { registerAacEncoder } from '@mediabunny/aac-encoder'; import { Cam, Key, valueAt } from './keys'; import { Pcm, Stretcher } from './stretch';
registerAacEncoder(); // Same tested sound encoder on every phone, instead of whatever the phone happens to have
import { clamp, ctx, decode, fit, mk, uid } from './canvas'; import { Adjust, neutral } from './params'; import { Pass, renderer } from './gl'; import { Chroma, drawLayers, keyPass, Layer, layerAssets, Media, mediaSize, overSrc } from './layers'; import { lookPasses, lutOf, pic, preload } from './media'; import { cutRamp, placeAt, Ramp, speedAt, timeTo } from './speed'; import { Steady, steadyAt } from './motion'; import { getAsset } from '../db';

export type TransKind = 'none' | 'dissolve' | 'black' | 'slide' | 'wipe' | 'zoom' | 'white' | 'up' | 'spin' | 'circle' | 'blur' | 'glitch' | 'blinds';
export const TRANSITIONS: { id: TransKind; label: string }[] = [{ id: 'none', label: 'None' }, { id: 'dissolve', label: 'Dissolve' }, { id: 'black', label: 'Dip to black' }, { id: 'slide', label: 'Slide' }, { id: 'wipe', label: 'Wipe' }, { id: 'zoom', label: 'Zoom' }, { id: 'white', label: 'Flash white' }, { id: 'up', label: 'Push up' }, { id: 'spin', label: 'Spin' }, { id: 'circle', label: 'Circle' }, { id: 'blur', label: 'Blur' }, { id: 'glitch', label: 'Glitch' }, { id: 'blinds', label: 'Blinds' }];
export interface Clip { id: string; asset: string; kind: 'video' | 'image'; name: string; srcDur: number; vw: number; vh: number; hasAudio: boolean; in: number; out: number; speed: number; volume: number; fit: 'contain' | 'cover'; zoom: number; px: number; py: number; motion: 'none' | 'in' | 'out'; adjust: Adjust; filter: { id: string; amount: number }; trans: { kind: TransKind; dur: number }; keys?: Key<Cam>[]; rev?: { asset: string; in: number; out: number; srcDur: number; snd?: Clip['snd']; steady?: Steady; smooth?: Clip['smooth'] }; smooth?: { asset: string; in: number; srcDur: number; snd?: Clip['snd']; steady?: Steady; rev?: Clip['rev'] }; voice?: Voice; scene?: Scene;
  rot?: 0 | 1 | 2 | 3; flipX?: boolean; flipY?: boolean; fx?: { id: string; amount: number }; key?: Chroma; back?: { mode: 'blur' | 'color' | 'pic'; color: string; asset?: string }; ramp?: Ramp; fadeIn?: number; fadeOut?: number; steady?: Steady;
  snd?: { asset: string; fx: string; clean: boolean; raw?: string; off?: number; dur?: number } } // snd = the clip's own sound after cleaning or a voice effect, same length as the footage; raw = that sound untreated, when it is no longer in the clip's own file; off and dur = the part of the footage it covers, when that is not all of it. // key times are in the clip's own footage; rev = the original of a reversed clip
/** Spoken line that belongs to a clip, so it moves, copies and goes with it. It starts `delay` seconds into the clip and always plays to its end. */
export interface Voice { asset: string; dur: number; delay: number; volume: number }
/** What a clip made by the creator was made from, so it can be made again. */
export interface Scene { say: string; show: string; footage: boolean; lines?: Talk[]; place?: string; people?: string[] } // lines, place and people are for dramas
/** One line of dialogue. who = an actor's id, or empty for the narrator. */
export interface Talk { who: string; say: string; feel: string }
/** An invented character with a fixed face and voice. */
export interface Actor { id: string; name: string; look: string; voice: string; pic?: { asset: string; for: string } }
export interface Story { look: string; voice: string; lang: string; subject: string; ref?: string; cast?: Actor[]; res?: '360p' | '720p'; dub?: boolean; pace?: number }
export interface Music { asset: string; name: string; srcDur: number; offset: number; start: number; volume: number; fade: boolean; duck?: boolean; loop?: boolean; beats?: number[] }
/** A sound placed freely on the timeline: a recording, an effect, a second song or sound taken from a clip. raw = the file before cleaning or a voice effect. */
export interface Sound { id: string; asset: string; name: string; kind: 'sound' | 'voice' | 'effect'; srcDur: number; in: number; out: number; start: number; volume: number; fadeIn: number; fadeOut: number; speed?: number; fx?: string; clean?: boolean; raw?: string; off?: number; rawDur?: number } // off = where the treated part begins in the raw file
export interface VideoDoc { aspect: Aspect; fps: 24 | 30 | 60; clips: Clip[]; layers: Layer[]; music: Music | null; sounds?: Sound[]; story?: Story }
export type Aspect = '9:16' | '16:9' | '1:1' | '4:5' | '3:4' | '4:3' | '21:9'; export const ASPECTS: Record<Aspect, number> = { '9:16': 9 / 16, '16:9': 16 / 9, '1:1': 1, '4:5': 0.8, '3:4': 0.75, '4:3': 4 / 3, '21:9': 21 / 9 };
export const newVideoDoc = (): VideoDoc => ({ aspect: '9:16', fps: 30, clips: [], layers: [], music: null });
export const clipDur = (c: Clip) => (c.out - c.in) / c.speed * (c.ramp ? timeTo(c.ramp, 1) : 1);
/** Footage time after `dt` seconds of playing, and the other way round. */
export const srcOf = (c: Clip, dt: number) => (c.ramp ? c.in + (c.out - c.in) * placeAt(c.ramp, Math.max(0, dt) * c.speed / (c.out - c.in)) : c.in + dt * c.speed); export const clipTime = (c: Clip, src: number) => (c.ramp ? timeTo(c.ramp, clamp((src - c.in) / (c.out - c.in), 0, 1)) * (c.out - c.in) / c.speed : (src - c.in) / c.speed);
/** The part of the footage a clip can use, and where its sound is: [file, from, to]. */
export const reach = (c: Clip): [number, number] => (c.snd?.dur ? [c.snd.off || 0, (c.snd.off || 0) + c.snd.dur] : [0, c.kind === 'image' ? 60 : c.srcDur]); export const ownSound = (c: Clip): [string, number, number] => { const o = c.snd?.off || 0; return [c.snd?.asset || c.asset, c.in - o, c.out - o]; };
export const rateAt = (c: Clip, src: number) => c.speed * (c.ramp ? speedAt(c.ramp, clamp((src - c.in) / (c.out - c.in), 0, 1)) : 1); export const soundDur = (s: Sound) => (s.out - s.in) / (s.speed || 1);
export interface Slot { clip: Clip; i: number; start: number; end: number; over: number } // over = seconds shared with the next clip
export function layout(d: VideoDoc): { slots: Slot[]; total: number } {
  const slots: Slot[] = []; let t = 0; d.clips.forEach((clip, i) => { const n = d.clips[i + 1], len = clipDur(clip), over = n && clip.trans.kind !== 'none' ? Math.min(clip.trans.dur, len / 2, clipDur(n) / 2) : 0; slots.push({ clip, i, start: t, end: t + len, over }); t += len - over; });
  return { slots, total: slots.length ? slots[slots.length - 1].end : 0 };
}
export const activeSlots = (slots: Slot[], t: number) => slots.filter((s) => t >= s.start && t < s.end).slice(0, 2);
export const srcTime = (s: Slot, t: number) => clamp(srcOf(s.clip, t - s.start), s.clip.in, Math.max(s.clip.in, s.clip.out - 0.001));
export function splitAt(d: VideoDoc, t: number, of?: string): VideoDoc | null {
  const act = activeSlots(layout(d).slots, t), s = act.find((q) => q.clip.id === of) || act.at(-1); if (!s) return null; const at = srcTime(s, t); if (at - s.clip.in < 0.1 || s.clip.out - at < 0.1) return null;
  const c = s.clip, p = (at - c.in) / (c.out - c.in), a: Clip = { ...c, out: at, trans: { kind: 'none', dur: 0.5 }, fadeOut: undefined, ramp: c.ramp && cutRamp(c.ramp, 0, p) }, b: Clip = { ...c, id: uid(), in: at, voice: undefined, scene: undefined, fadeIn: undefined, ramp: c.ramp && cutRamp(c.ramp, p, 1) }; return { ...d, clips: d.clips.flatMap((c) => (c.id === s.clip.id ? [a, b] : [c])), layers: c.voice ? d.layers : d.layers.map((l) => (l.of === c.id && l.start! >= t - 0.05 ? { ...l, of: b.id } : l)) };
}
/** Captions follow the clip they belong to when clips are moved, trimmed, sped up or removed, staying on the same words. */
const placed = new WeakSet<VideoDoc>(); /** Marks a video whose captions are already in the right place. */ export const settled = (d: VideoDoc) => { placed.add(d); return d; };
export const toFilm = (s: Slot, t: number) => { const c = s.clip, len = s.end - s.start, dt = t - s.start; return dt < 0 ? c.in + dt * c.speed : dt > len ? c.out + (dt - len) * c.speed : srcOf(c, dt); }, fromFilm = (s: Slot, f: number) => { const c = s.clip, q = clamp(f, c.in, c.out); return s.start + clipTime(c, q) + (f - q) / c.speed; };
export function reflow(old: VideoDoc, d: VideoDoc): VideoDoc {
  if (old.clips === d.clips || placed.has(d) || !d.layers.some((l) => l.of)) return d; const a = new Map(layout(old).slots.map((s) => [s.clip.id, s])), b = new Map(layout(d).slots.map((s) => [s.clip.id, s]));
  return { ...d, layers: d.layers.flatMap((l) => { if (!l.of) return [l]; const y = b.get(l.of), x = a.get(l.of) || y; if (!y || !x) return []; if (x.clip === y.clip && x.start === y.start) return [l]; if (x.clip.kind === 'video' && !y.clip.voice && x.clip.asset === y.clip.asset) { const at = (t: number) => fromFilm(y, toFilm(x, t)), start = at(l.start!); if (Math.abs(start - l.start!) < 1e-6 && Math.abs(at(l.end!) - l.end!) < 1e-6) return [l]; return [{ ...l, start, end: at(l.end!), words: l.words?.map(([p, q]): [number, number] => [at(l.start! + p) - start, at(l.start! + q) - start]) }]; } return y.start === x.start ? [l] : [{ ...l, start: l.start! + y.start - x.start, end: l.end! + y.start - x.start }]; }) };
}
/** Leaves out captions whose words were trimmed off their clip. They come back if the clip is made longer again. */
export function heardLayers(ls: Layer[], slots: Slot[]): Layer[] { if (!ls.some((l) => l.of)) return ls; const m = new Map(slots.map((s) => [s.clip.id, s])); return ls.filter((l) => { const s = l.of && m.get(l.of); return !s || !!s.clip.voice || (l.start! < s.end - 0.05 && l.end! > s.start + 0.05); }); }
/** A second copy of a clip right after it, with its own captions. */
export function copyClip(d: VideoDoc, id: string): VideoDoc { const n = uid(), clips = d.clips.flatMap((c) => (c.id === id ? [c, { ...c, id: n }] : [c])), at = (q: Clip[], k: string) => layout({ ...d, clips: q }).slots.find((s) => s.clip.id === k)?.start ?? 0, by = at(clips, n) - at(d.clips, id); const caps = d.layers.filter((l) => l.of === id).map((l) => ({ ...l, id: uid(), of: n, start: l.start! + by, end: l.end! + by })); return { ...d, clips, layers: [...d.layers, ...caps] }; }
export const outputSize = (a: Aspect, short: number): [number, number] => { const r = ASPECTS[a], e = (v: number) => Math.round(v / 2) * 2; return r >= 1 ? [e(Math.min(short * r, short * 16 / 9)), e(Math.min(short, short * 16 / 9 / r))] : [e(short), e(short / r)]; };

/** Zoom and position of a clip at a moment in its footage. */
export const clipAt = (c: Clip, src: number): Clip => (c.keys?.length ? { ...c, ...valueAt(c.keys, src) } : c);
/** A clip's file and everything needed to undo what was done to it. */
const kept = (c?: Pick<Clip, 'asset' | 'snd' | 'rev' | 'smooth'>): (string | undefined)[] => (c ? [c.asset, c.snd?.asset, c.snd?.raw, ...kept(c.rev), ...kept(c.smooth)] : []);
export const docAssets = (d: VideoDoc) => [...new Set([...d.clips.flatMap(kept).filter((a): a is string => !!a), ...(d.music ? [d.music.asset] : []), ...d.clips.flatMap((c) => (c.voice ? [c.voice.asset] : [])), ...(d.story?.ref ? [d.story.ref] : []), ...(d.story?.cast || []).flatMap((a) => (a.pic ? [a.pic.asset] : [])), ...d.clips.flatMap((c) => [c.back?.asset, lutOf(c.filter.id)]).filter((a): a is string => !!a), ...(d.sounds || []).flatMap((s) => (s.raw ? [s.asset, s.raw] : [s.asset])), ...layerAssets(d.layers)])];
/** Loads backdrops, stickers and colour tables, so the first frame drawn is complete. */
export const preloadDoc = (d: VideoDoc) => preload([...d.layers.filter((l) => l.kind === 'pic').map((l) => l.asset), ...d.clips.map((c) => c.back?.asset)], [...d.clips.map((c) => c.filter.id), ...d.layers.map((l) => l.look?.filter?.id)]);

export async function probe(file: Blob, name: string, asset: string): Promise<Clip> {
  const base = { id: uid(), asset, name, in: 0, speed: 1, volume: 1, fit: 'contain' as const, zoom: 1, px: 0, py: 0, motion: 'none' as const, adjust: neutral(), filter: { id: '', amount: 100 }, trans: { kind: 'none' as const, dur: 0.5 } };
  if (file.type.startsWith('image/')) { const c = await decode(file, 2560); return { ...base, kind: 'image', srcDur: 60, vw: c.width, vh: c.height, hasAudio: false, out: 3 }; }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try { const v = await input.getPrimaryVideoTrack(); if (!v) throw new Error('That file has no video in it.'); if (!(await v.canDecode())) throw new Error('This phone cannot decode that video format.'); const a = await input.getPrimaryAudioTrack(), dur = await v.computeDuration();
    return { ...base, kind: 'video', srcDur: dur, out: dur, vw: await v.getDisplayWidth(), vh: await v.getDisplayHeight(), hasAudio: !!a && await a.canDecode() }; } catch (e) { if (/unsupported or unrecogni/i.test((e as Error).message)) throw new Error('That video cannot be opened. It may be damaged or in a format this app does not support.'); throw e; } finally { input.dispose(); }
}
/** The final picture of a clip, for carrying on from it. */
export async function lastFrame(f: Blob): Promise<HTMLCanvasElement> { const i = new Input({ source: new BlobSource(f), formats: ALL_FORMATS }); try { const v = (await i.getPrimaryVideoTrack())!, c = mk(await v.getDisplayWidth(), await v.getDisplayHeight()), end = await v.computeDuration(); for (const back of [0.02, 0.3, 1]) { const r = await new CanvasSink(v).getCanvas(Math.max(await v.getFirstTimestamp(), end - back)); if (r) { ctx(c).drawImage(r.canvas, 0, 0, c.width, c.height); return c; } } throw new Error('The clip has no pictures in it.'); } finally { i.dispose(); } }
export async function inspect(f: Blob) { const i = new Input({ source: new BlobSource(f), formats: ALL_FORMATS }); try { return { video: await (await i.getPrimaryVideoTrack())?.getCodec(), audio: await (await i.getPrimaryAudioTrack())?.getCodec() }; } finally { i.dispose(); } }
export async function probeAudio(file: Blob): Promise<number> { const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS }); try { const a = await input.getPrimaryAudioTrack(); if (!a || !(await a.canDecode())) throw new Error('This phone cannot read that audio file.'); return await a.computeDuration(); } finally { input.dispose(); } }

type Img = Media;
function drawClip(x: CanvasRenderingContext2D, s: Slot, img: Img, t: number, W: number, H: number) {
  const at = srcTime(s, t), c = clipAt(s.clip, at), [iw, ih] = mediaSize(img); let src: Img = img; if (!iw) return; const P: Pass[] = [...(c.key ? [keyPass(c.key)] : []), ...lookPasses(c), ...(c.fx?.id && c.fx.amount ? [{ t: 'fx' as const, id: c.fx.id, amount: c.fx.amount / 100, time: t - s.start }] : [])];
  if (P.length) src = renderer().run(img, ...fit(iw, ih, Math.max(W, H)), P); const turn = (c.rot || 0) % 2, bw = turn ? ih : iw, bh = turn ? iw : ih, contain = Math.min(W / bw, H / bh), cover = Math.max(W / bw, H / bh), p = clamp((t - s.start) / (s.end - s.start), 0, 1), st = c.steady && steadyAt(c.steady, at), k = (c.fit === 'cover' ? cover : contain) * c.zoom * (c.steady?.zoom || 1) * (c.motion === 'in' ? 1 + 0.18 * p : c.motion === 'out' ? 1.18 - 0.18 * p : 1);
  const put = (cx: number, cy: number, z: number) => { x.save(); x.translate(cx, cy); x.scale(c.flipX ? -1 : 1, c.flipY ? -1 : 1); x.rotate((c.rot || 0) * Math.PI / 2); x.scale(z, z); if (st) x.translate(st[0] * iw, st[1] * ih); x.drawImage(src, -iw / 2, -ih / 2, iw, ih); x.restore(); }, B = c.back;
  if (B?.mode === 'color') { x.fillStyle = B.color; x.fillRect(0, 0, W, H); } else if (B?.mode === 'pic') { const b = pic(B.asset); if (b) { const q = Math.max(W / b.width, H / b.height); x.drawImage(b, (W - b.width * q) / 2, (H - b.height * q) / 2, b.width * q, b.height * q); } }
  else if (!c.key && c.fit === 'contain' && cover / contain > 1.01) { x.save(); x.filter = `blur(${Math.round(Math.max(W, H) / 40)}px) brightness(.55)`; put(W / 2, H / 2, cover * 1.12); x.restore(); }
  if (c.steady) { x.save(); x.beginPath(); const q = k / c.steady.zoom, f = c.fit === 'contain' && c.zoom === 1; if (f) { x.rect(W / 2 - bw * q / 2 + c.px * W, H / 2 - bh * q / 2 + c.py * H, bw * q, bh * q); x.clip(); } } put(W / 2 + c.px * W, H / 2 + c.py * H, k); if (c.steady) x.restore();
}
let bufA: HTMLCanvasElement | null = null;
/** Draws one finished frame. Preview and export both call this, so what is previewed is what is saved. */
export function drawFrame(x: CanvasRenderingContext2D, d: VideoDoc, slots: Slot[], t: number, W: number, H: number, get: (s: Slot) => Img | null, hideLayers = false, over?: (l: Layer) => Img | null) {
  x.save(); x.globalAlpha = 1; x.fillStyle = '#000'; x.fillRect(0, 0, W, H); const act = activeSlots(slots, t), one = (c: CanvasRenderingContext2D, s: Slot) => { const g = get(s); if (g) drawClip(c, s, g, t, W, H); };
  if (act.length === 1) one(x, act[0]); else if (act.length === 2) {
    const [a, b] = act, p = clamp((t - b.start) / a.over, 0, 1), e = p < 0.5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2; one(x, a); if (!bufA || bufA.width !== W || bufA.height !== H) bufA = mk(W, H); const bx = ctx(bufA); bx.fillStyle = '#000'; bx.fillRect(0, 0, W, H); one(bx, b); const k = a.clip.trans.kind;
    if (k === 'dissolve') { x.globalAlpha = p; x.drawImage(bufA, 0, 0); } else if (k === 'black') { if (p >= 0.5) x.drawImage(bufA, 0, 0); x.globalAlpha = 1 - Math.abs(2 * p - 1); x.fillRect(0, 0, W, H); }
    else if (k === 'slide') { x.drawImage(x.canvas, -e * W, 0); x.drawImage(bufA, (1 - e) * W, 0); } else if (k === 'wipe') { x.beginPath(); x.rect(0, 0, e * W, H); x.clip(); x.drawImage(bufA, 0, 0); }
    else if (k === 'white') { if (p >= 0.5) x.drawImage(bufA, 0, 0); x.fillStyle = '#fff'; x.globalAlpha = 1 - Math.abs(2 * p - 1); x.fillRect(0, 0, W, H); } else if (k === 'up') { x.drawImage(x.canvas, 0, -e * H); x.drawImage(bufA, 0, (1 - e) * H); }
    else if (k === 'spin' || k === 'blur') { const late = p >= 0.5, q = late ? 1 - p : p; if (late) x.drawImage(bufA, 0, 0); else { bx.globalCompositeOperation = 'copy'; bx.drawImage(x.canvas, 0, 0); bx.globalCompositeOperation = 'source-over'; } x.fillRect(0, 0, W, H); x.translate(W / 2, H / 2); if (k === 'spin') { x.rotate((late ? -1 : 1) * q * q * 4 * Math.PI / 2); x.scale(1 + q * 1.6, 1 + q * 1.6); } else { x.filter = `blur(${(q * 2) ** 2 * Math.max(W, H) / 24}px)`; x.scale(1 + q * 0.25, 1 + q * 0.25); } x.drawImage(bufA, -W / 2, -H / 2); }
    else if (k === 'circle') { x.beginPath(); x.arc(W / 2, H / 2, e * Math.hypot(W, H) / 2, 0, 7); x.clip(); x.drawImage(bufA, 0, 0); } else if (k === 'blinds') { x.beginPath(); for (let i = 0; i < 8; i++) x.rect(0, i * H / 8, W, e * H / 8 + 0.5); x.clip(); x.drawImage(bufA, 0, 0); }
    else if (k === 'glitch') { const f = Math.floor(p * 14); for (let i = 0; i < 16; i++) { const r = Math.abs(Math.sin((i * 12.9 + f * 78.2) * 43.7)); if (r < p) x.drawImage(bufA, 0, i * H / 16, W, H / 16 + 1, (r - p / 2) * W * 0.25 * (1 - p), i * H / 16, W, H / 16 + 1); } if (p > 0.92) x.drawImage(bufA, 0, 0); }
    else { x.globalAlpha = e; const z = 1.35 - 0.35 * e; x.drawImage(bufA, W / 2 * (1 - z), H / 2 * (1 - z), W * z, H * z); }
  } x.restore(); if (!hideLayers) drawLayers(x, heardLayers(d.layers, slots), W, H, t, over);
}
/** Volume of a clip at time t, crossfading under a transition. */
export function gainAt(slots: Slot[], s: Slot, t: number) { const prev = slots[s.i - 1]; let g = s.clip.volume * fades(t, s.start, s.end, s.clip.fadeIn, s.clip.fadeOut); if (prev?.over && t < s.start + prev.over) g *= (t - s.start) / prev.over; if (s.over && t > s.end - s.over) g *= (s.end - t) / s.over; return Math.max(0, g); }
const fades = (t: number, a: number, b: number, i = 0, o = 0) => clamp(Math.min(i ? (t - a) / i : 1, o ? (b - t) / o : 1), 0, 1);
export interface Line { id: string; v: Voice; start: number; end: number }
/** Every spoken line with its place on the timeline. */
export const spoken = (slots: Slot[], total: number): Line[] => slots.flatMap((s) => { const v = s.clip.voice; if (!v || v.volume <= 0) return []; const start = s.start + v.delay; return start < total ? [{ id: 'voice' + s.clip.id, v, start, end: Math.min(total, start + v.dur) }] : []; });
const DUCK = 0.3, RAMP = 0.35;
/** 1 while nobody speaks, easing down to a third during speech. Short gaps between lines stay low, so the music does not pump. */
export function duckAt(lines: { start: number; end: number }[], t: number) { let k = 0; for (const l of lines) k = Math.max(k, clamp(Math.min((t - l.start) / RAMP + 1, (l.end - t) / RAMP + 2.6), 0, 1)); return 1 - (1 - DUCK) * k; }
export const musicEnd = (m: Music, total: number) => (m.loop ? total : Math.min(total, m.start + m.srcDur - m.offset));
export const musicGain = (m: Music, t: number, total: number, lines: { start: number; end: number }[] = []) => (t < m.start ? 0 : m.volume * (m.fade ? clamp(Math.min((t - m.start) / 1, (total - t) / 2), 0, 1) : 1) * (m.duck ? duckAt(lines, t) : 1));

/** One stretch of sound on the timeline. `at` gives the place in the file, in seconds after s0, for a moment after the start. own = heard through the clip's own video player in the preview. */
interface Track { id: string; asset: string; start: number; end: number; s0: number; s1: number; at: number | ((dt: number) => number); rate: (t: number) => number; gain: (t: number) => number; own?: boolean }
/** Every sound in the project except the music, which can repeat. The preview and the export both play this list. */
export function tracks(d: VideoDoc, slots: Slot[], total: number): Track[] {
  const over = d.layers.filter((l) => l.kind === 'clip' && l.hasAudio && (l.volume ?? 1) > 0 && l.start! < total);
  return [...slots.filter((s) => s.clip.hasAudio && s.clip.volume > 0).map((s): Track => { const c = s.clip; const [asset, s0, s1] = ownSound(c); return { id: c.id, asset, start: s.start, end: s.end, s0, s1, at: c.ramp ? (dt) => srcOf(c, dt) - c.in : c.speed, rate: (t) => rateAt(c, srcTime(s, t)), gain: (t) => gainAt(slots, s, t), own: !c.snd }; }),
    ...spoken(slots, total).map((l): Track => ({ id: l.id, asset: l.v.asset, start: l.start, end: l.end, s0: 0, s1: l.v.dur, at: 1, rate: () => 1, gain: () => l.v.volume })),
    ...(d.sounds || []).filter((s) => s.volume > 0 && s.start < total).map((s): Track => { const v = s.speed || 1, end = s.start + soundDur(s); return { id: 'S' + s.id, asset: s.asset, start: s.start, end: Math.min(total, end), s0: s.in, s1: s.out, at: v, rate: () => v, gain: (t) => s.volume * fades(t, s.start, end, s.fadeIn, s.fadeOut) }; }),
    ...over.map((l): Track => { const v = l.speed || 1; return { id: 'L' + l.id, asset: l.asset!, start: l.start!, end: Math.min(total, l.end!), s0: l.in || 0, s1: Math.min(l.srcDur || 0, (l.in || 0) + (l.end! - l.start!) * v), at: v, rate: () => v, gain: () => l.volume ?? 1, own: true }; })];
}
/** When somebody speaks, for turning the music down. */
export const talking = (d: VideoDoc, slots: Slot[], total: number) => [...spoken(slots, total), ...(d.sounds || []).filter((s) => s.kind === 'voice' && s.volume > 0).map((s) => ({ start: s.start, end: Math.min(total, s.start + soundDur(s)) }))];

const images = new Map<string, HTMLCanvasElement>(); export async function clipImage(asset: string) { let c = images.get(asset); if (!c) { c = await decode(await getAsset(asset), 2560); images.set(asset, c); if (images.size > 12) images.delete(images.keys().next().value!); } return c; }

export class Player {
  t = 0; playing = false; private els = new Map<string, HTMLVideoElement>(); private imgs = new Map<string, HTMLCanvasElement>(); private music: HTMLAudioElement | null = null; private musicAsset = ''; private lines: { start: number; end: number }[] = []; private snd: Track[] = []; private voices = new Map<string, HTMLAudioElement>(); private raf = 0; private last = 0; private slots: Slot[] = []; private total = 0; private urls = new Map<string, string>(); private dead = false; hideLayers = false; quiet = false;
  constructor(private canvas: HTMLCanvasElement, private doc: VideoDoc, private onTime: (t: number, playing: boolean) => void) { this.setDoc(doc); }
  setDoc(d: VideoDoc) { this.doc = d; const l = layout(d); this.slots = l.slots; this.total = l.total; this.lines = talking(d, l.slots, l.total); this.snd = tracks(d, l.slots, l.total); void preloadDoc(d).then(() => this.draw()); this.t = Math.min(this.t, Math.max(0, l.total - 0.001)); const [w, h] = outputSize(d.aspect, 540); if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    for (const [id, e] of this.els) if (!d.clips.some((c) => c.id === id && c.asset === e.dataset.asset) && !d.layers.some((l) => 'L' + l.id === id && l.asset === e.dataset.asset)) this.drop(id, e); for (const [id, a] of this.voices) if (!this.snd.some((q) => q.id === id && !q.own && q.asset === a.dataset.asset)) { a.pause(); this.voices.delete(id); } void this.syncMusic(); this.sync(); this.draw(); }
  private async url(a: string) { let u = this.urls.get(a); if (!u) { u = URL.createObjectURL(await getAsset(a)); this.urls.set(a, u); } return u; }
  private drop(id: string, e: HTMLVideoElement) { e.pause(); e.removeAttribute('src'); e.load(); this.els.delete(id); }
  private ensure(s: Slot) { const c = s.clip; if (c.kind === 'image') { if (!this.imgs.has(c.asset)) void clipImage(c.asset).then((i) => { this.imgs.set(c.asset, i); this.draw(); }); return; } this.film(c.id, c.asset, () => srcTime(s, this.t)); }
  private film(id: string, asset: string, at: () => number) { if (this.els.has(id)) return;
    const e = document.createElement('video'); e.playsInline = true; e.preload = 'auto'; e.dataset.asset = asset; e.onseeked = e.onloadeddata = () => { if (!this.playing) this.draw(); }; this.els.set(id, e); void this.url(asset).then((u) => { if (this.dead || this.els.get(id) !== e) return; e.src = u; e.currentTime = at(); }).catch(() => {}); }
  private async syncMusic() { const m = this.doc.music; if (!m) { this.music?.pause(); this.music = null; this.musicAsset = ''; return; } if (this.musicAsset === m.asset) return; this.musicAsset = m.asset; this.music?.pause(); const a = new Audio(); this.music = a; a.src = await this.url(m.asset); }
  /** Keeps only the current and next clip decoding; phones allow few video decoders at once. */
  private sync() {
    const act = activeSlots(this.slots, this.t), next = this.slots.find((s) => s.start > this.t && s.start - this.t < 2.5), tops = this.doc.layers.filter((l) => l.kind === 'clip' && l.end! > this.t && l.start! < this.t + 1.5), keep = new Set([...[...act, ...(next ? [next] : [])].map((s) => s.clip.id), ...tops.map((l) => 'L' + l.id)]); for (const [id, e] of this.els) if (!keep.has(id)) this.drop(id, e);
    for (const s of act) { this.ensure(s); const e = this.els.get(s.clip.id); if (!e || !e.src) continue; const st = srcTime(s, this.t); e.playbackRate = clamp(rateAt(s.clip, st), 0.1, 8); e.volume = s.clip.snd || this.quiet ? 0 : clamp(gainAt(this.slots, s, this.t), 0, 1); this.run(e, st, s.clip.ramp ? 0.15 : 0.3); }
    for (const l of tops) { const id = 'L' + l.id, on = this.t >= l.start!, st = overSrc(l, Math.max(this.t, l.start!)); this.film(id, l.asset!, () => st); const e = this.els.get(id); if (!e?.src) continue; e.playbackRate = l.speed || 1; e.volume = this.quiet ? 0 : clamp(l.volume ?? 1, 0, 1); if (on) this.run(e, st, 0.3); else { if (!e.paused) e.pause(); if (Math.abs(e.currentTime - st) > 0.05 && !e.seeking) e.currentTime = st; } }
    if (next && !act.includes(next)) { this.ensure(next); const e = this.els.get(next.clip.id); if (e?.src) { if (!e.paused) e.pause(); if (Math.abs(e.currentTime - next.clip.in) > 0.05 && !e.seeking) e.currentTime = next.clip.in; } }
    const m = this.doc.music, a = this.music; if (m && a) { const span = Math.max(0.1, m.srcDur - m.offset), mt = m.offset + (m.loop ? Math.max(0, this.t - m.start) % span : this.t - m.start), on = this.playing && this.t >= m.start && mt < m.srcDur; a.volume = this.quiet ? 0 : clamp(musicGain(m, this.t, this.total, this.lines), 0, 1); if (on) { if (Math.abs(a.currentTime - mt) > 0.25) a.currentTime = mt; if (a.paused) void a.play().catch(() => {}); } else if (!a.paused) a.pause(); }
    for (const l of this.snd) { if (l.own) continue; const near = this.t > l.start - 3 && this.t < l.end; let v = this.voices.get(l.id); if (!near) { if (v) { v.pause(); this.voices.delete(l.id); } continue; } if (!v) { v = new Audio(); v.preload = 'auto'; v.dataset.asset = l.asset; this.voices.set(l.id, v); const e = v; void this.url(l.asset).then((u) => { if (!this.dead) e.src = u; }).catch(() => {}); continue; }
      if (!v.src) continue; const dt = this.t - l.start, at = l.s0 + (typeof l.at === 'number' ? Math.max(0, dt) * l.at : l.at(Math.max(0, dt))); v.volume = this.quiet ? 0 : clamp(l.gain(this.t), 0, 1); v.playbackRate = clamp(l.rate(this.t), 0.1, 8); if (this.playing && dt >= 0) { if (Math.abs(v.currentTime - at) > 0.2 && !v.seeking) v.currentTime = at; if (v.paused && !v.ended) void v.play().catch(() => {}); } else if (!v.paused) v.pause(); }
  }
  private run(e: HTMLVideoElement, st: number, slack: number) { if (this.playing) { if (Math.abs(e.currentTime - st) > slack && !e.seeking) e.currentTime = st; if (e.paused && !e.ended) void e.play().catch(() => {}); } else { if (!e.paused) e.pause(); if (Math.abs(e.currentTime - st) > 0.015) e.currentTime = st; } }
  draw = () => { if (this.dead) return; const film = (id: string) => { const e = this.els.get(id); return e && e.readyState >= 2 ? e : null; }; drawFrame(ctx(this.canvas), this.doc, this.slots, this.t, this.canvas.width, this.canvas.height, (s) => (s.clip.kind === 'image' ? this.imgs.get(s.clip.asset) || null : film(s.clip.id)), this.hideLayers, (l) => film('L' + l.id)); };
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

export interface ExportOpts { short: 720 | 1080 | 2160; fps: number; quality?: number; signal: AbortSignal; onProgress: (p: number) => void }
export interface ExportResult { blob: Blob; codec: string; audio: string | null }
const RATE = 48000, CHUNK = 10;
export async function exportVideo(d: VideoDoc, o: ExportOpts): Promise<ExportResult> {
  const { slots, total } = layout(d); if (!total) throw new Error('Add at least one clip first.'); const [w0, h0] = outputSize(d.aspect, o.short), bitrate = Math.round(w0 * h0 * o.fps * (o.short >= 2160 ? 0.09 : 0.13) * (o.quality || 1)); await preloadDoc(d);
  // Some phone encoders reject sizes that are not a multiple of 16; pickCodec falls back to one that is.
  const { codec, W, H } = await pickCodec(w0, h0, bitrate), io = opener(), open = io.open, mx = new Mixer(d, slots, total, open);
  const canvas = mk(W, H), x = ctx(canvas); x.imageSmoothingQuality = 'high'; const out = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new BufferTarget() }), vs = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 }); out.addVideoTrack(vs, { frameRate: o.fps });
  const sound = tracks(d, slots, total).length > 0 || (d.music && d.music.volume > 0), ac = sound ? await getFirstEncodableAudioCodec(['aac', 'opus', 'mp3'], { numberOfChannels: 2, sampleRate: RATE }) : null; if (sound && !ac) throw new Error('This phone cannot encode sound for video export.'); const as = ac ? new AudioBufferSource({ codec: ac, bitrate: 192000 }) : null; if (as) out.addAudioTrack(as);
  const N = Math.max(1, Math.round(total * o.fps)), stop = () => { if (o.signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }; const gens = new Map<string, { g: AsyncGenerator<{ canvas: HTMLCanvasElement | OffscreenCanvas } | null, void, unknown>; end: number }>(), cur = new Map<string, Img>();
  const frameT = (n: number) => Math.min(n / o.fps, total - 1e-4);
  /** Decodes the next picture of a clip, opening it the first time. */
  const feed = async (id: string, asset: string, vw: number, vh: number, n: number, end: number, at: (t: number) => number, big: number) => {
    let g = gens.get(id)?.g; if (!g) { const v = (await (await open(asset)).getPrimaryVideoTrack())!, first = await v.getFirstTimestamp(), ts: number[] = []; for (let k = n; k < N && frameT(k) < end; k++) ts.push(Math.max(first, at(frameT(k)))); const [fw, fh] = fit(vw, vh, Math.round(big)); g = new CanvasSink(v, { width: fw, height: fh, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(ts); gens.set(id, { g, end }); }
    const f = await g.next(); if (f.value) cur.set(id, f.value.canvas as Img);
  }; const audioTo = async (from: number) => { if (as) await as.add(await mx.piece(from, Math.min(total, from + CHUNK))); };
  try {
    await out.start(); let audioAt = 0;
    for (let n = 0; n < N; n++) {
      stop(); const t = frameT(n); if (as && t >= audioAt) { await audioTo(audioAt); audioAt += CHUNK; }
      for (const s of activeSlots(slots, t)) { const c = s.clip; if (c.kind === 'image') { cur.set(c.id, await clipImage(c.asset)); continue; } await feed(c.id, c.asset, c.vw, c.vh, n, s.end, (q) => srcTime(s, q), Math.max(W, H) * Math.max(1, Math.min(2, Math.max(c.zoom * (c.steady?.zoom || 1), ...(c.keys || []).map((k) => k.zoom))))); }
      for (const l of d.layers) if (l.kind === 'clip' && t >= l.start! && t < l.end!) await feed('L' + l.id, l.asset!, l.vw!, l.vh!, n, l.end!, (q) => overSrc(l, q), Math.max(W, H) * Math.min(1.5, Math.max(0.3, l.size, ...(l.keys || []).map((k) => k.size))));
      drawFrame(x, d, slots, t, W, H, (s) => cur.get(s.clip.id) || null, false, (l) => cur.get('L' + l.id) || null); await vs.add(n / o.fps, 1 / o.fps); for (const [id, { g, end }] of gens) if (end <= frameT(n + 1)) { await g.return(); gens.delete(id); cur.delete(id); }
      if (n % 5 === 0) { o.onProgress(n / N); await new Promise((r) => setTimeout(r)); }
    }
    await out.finalize(); o.onProgress(1); return { blob: new Blob([out.target.buffer!], { type: 'video/mp4' }), codec, audio: ac };
  } catch (e) { await out.cancel().catch(() => {}); throw e; } finally { for (const { g } of gens.values()) await g.return().catch(() => {}); await mx.close(); io.close(); }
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
  private async voice(id: string, asset: string, a: number, b: number, speed: Track['at']) {
    let v = this.src.get(id); if (v !== undefined) return v; const tr = await (await this.open(asset)).getPrimaryAudioTrack(); if (!tr) { this.src.set(id, null); return null; } const g = pcm(tr, a, b, this.rate); this.gens.push(g); const read = async () => (await g.next()).value || null;
    if (speed !== 1) v = new Stretcher(typeof speed === 'number' ? speed : (n) => speed(n / this.rate) * this.rate, read); else { let rest: Pcm | null = null; v = { speed: 1, pull: async (n) => { const o: Pcm = [new Float32Array(n), new Float32Array(n)]; let k = 0; while (k < n) { rest ??= await read(); if (!rest) break; const m = Math.min(n - k, rest[0].length); for (let c = 0; c < 2; c++) o[c].set(rest[c].subarray(0, m), k); rest = m === rest[0].length ? null : rest.map((q) => q.subarray(m)) as Pcm; k += m; } return o; } }; } this.src.set(id, v); return v;
  }
  /** Must be called with pieces that follow each other. */
  async piece(from: number, to: number): Promise<AudioBuffer> {
    const R = this.rate, f0 = Math.round(from * R), f1 = Math.max(f0 + 1, Math.round(to * R)), out = new AudioBuffer({ numberOfChannels: 2, length: f1 - f0, sampleRate: R }), ch: Pcm = [out.getChannelData(0), out.getChannelData(1)];
    const add = async (id: string, asset: string, a: number, b: number, s0: number, s1: number, speed: Track['at'], gain: (t: number) => number) => { const A = Math.max(f0, Math.round(a * R)), B = Math.min(f1, Math.round(b * R)); if (B <= A) return; const v = await this.voice(id, asset, s0, s1, speed); if (!v) return; const p = await v.pull(B - A); let g0 = gain(A / R); for (let i = 0; i < B - A; i += 480) { const m = Math.min(480, B - A - i), g1 = gain((A + i + m) / R); for (let c = 0; c < 2; c++) for (let k = 0; k < m; k++) ch[c][A - f0 + i + k] += p[c][i + k] * (g0 + (g1 - g0) * k / m); g0 = g1; } };
    for (const k of tracks(this.d, this.slots, this.total)) await add(k.id, k.asset, k.start, k.end, k.s0, k.s1, k.at, k.gain);
    const m = this.d.music, lines = talking(this.d, this.slots, this.total);
    if (m && m.volume > 0) { const span = Math.max(0.1, m.srcDur - m.offset), end = musicEnd(m, this.total); for (let k = 0, a = m.start; a < end; k++, a += span) if (a < to && a + span > from) await add('music' + k, m.asset, a, Math.min(end, a + span), m.offset, m.srcDur, 1, (t) => musicGain(m, t, this.total, lines)); }
    // Loud passages are eased down instead of cracking.
    for (const c of ch) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > 0.9) c[i] = Math.sign(c[i]) * (0.9 + 0.1 * Math.tanh((v - 0.9) * 10)); } return out;
  }
  async close() { for (const g of this.gens) await g.return().catch(() => {}); }
}
export const opener = () => { const m = new Map<string, Input>(); return { open: async (a: string) => { let i = m.get(a); if (!i) { i = new Input({ source: new BlobSource(await getAsset(a)), formats: ALL_FORMATS }); m.set(a, i); } return i; }, close: () => m.forEach((i) => i.dispose()) }; };
/** The whole project's sound as one mono track. */
export async function soundtrack(d: VideoDoc, rate: number, signal: AbortSignal): Promise<Float32Array> {
  const { slots, total } = layout(d), io = opener(), mx = new Mixer(d, slots, total, io.open, rate), out = new Float32Array(Math.round(total * rate) + 1); try { for (let t = 0; t < total; t += CHUNK) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); const b = await mx.piece(t, Math.min(total, t + CHUNK)), l = b.getChannelData(0), r = b.getChannelData(1), k = Math.round(t * rate); for (let i = 0; i < b.length && k + i < out.length; i++) out[k + i] = (l[i] + r[i]) / 2; } return out; } finally { await mx.close(); io.close(); }
}
export const pickCodec = async (W: number, H: number, bitrate: number) => { let codec = await getFirstEncodableVideoCodec(['avc'], { width: W, height: H, bitrate }); if (!codec) { W = Math.round(W / 16) * 16; H = Math.round(H / 16) * 16; codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1', 'vp8'], { width: W, height: H, bitrate }); } if (!codec) throw new Error('This phone cannot encode video at that size. Try 720p.'); return { codec, W, H }; };
/** Writes a backwards copy of the used part of a clip. Works from the end in short pieces, because video can only be decoded forwards. */
export async function reverseClip(c: Clip, signal: AbortSignal, onProgress: (p: number) => void): Promise<{ blob: Blob; dur: number }> {
  const io = opener(), stop = () => { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }; let out: Output<Mp4OutputFormat, BufferTarget> | null = null;
  try {
    const input = await io.open(c.asset), v = (await input.getPrimaryVideoTrack())!, au = c.hasAudio ? await (await io.open(c.snd?.asset || c.asset)).getPrimaryAudioTrack() : null, first = await v.getFirstTimestamp(), a = Math.max(c.in, first), b = c.out, dur = b - a, fps = clamp(Math.round((await v.computePacketStats(120)).averagePacketRate) || 30, 10, 60), N = Math.max(1, Math.round(dur * fps));
    const [w0, h0] = fit(c.vw, c.vh, 1920), bitrate = Math.round(w0 * h0 * fps * 0.17), { codec, W, H } = await pickCodec(Math.round(w0 / 2) * 2, Math.round(h0 / 2) * 2, bitrate), canvas = mk(W, H), x = ctx(canvas), vs = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 1 }); out = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new BufferTarget() }); out.addVideoTrack(vs, { frameRate: fps });
    const as = au ? new AudioBufferSource({ codec: 'aac', bitrate: 192000 }) : null; if (as) out.addAudioTrack(as); await out.start(); const sink = new CanvasSink(v, { width: W, height: H, fit: 'fill', poolSize: 0 }), G = 12; let said = 0;
    for (let n = 0; n < N; n += G) { stop(); if (as && n / fps >= said) { const e = Math.min(dur, said + CHUNK), parts: Pcm[] = []; for await (const p of pcm(au!, b - e, b - said, RATE)) parts.push(p); const len = parts.reduce((s, p) => s + p[0].length, 0), buf = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, len), sampleRate: RATE }); for (let k = 0; k < 2; k++) { const o = buf.getChannelData(k); let i = len; for (const p of parts) for (const q of p[k]) o[--i] = q; } await as.add(buf); said = e; }
      const m = Math.min(G, N - n), ts = Array.from({ length: m }, (_, i) => clamp(b - (n + m - 1 - i + 0.5) / fps, first, b)), got: (CanvasImageSource | null)[] = []; for await (const f of sink.canvasesAtTimestamps(ts)) got.push(f?.canvas || null); for (let i = m - 1; i >= 0; i--) { if (got[i]) x.drawImage(got[i]!, 0, 0); await vs.add((n + m - 1 - i) / fps, 1 / fps); } onProgress((n + m) / N); await new Promise((r) => setTimeout(r)); }
    await out.finalize(); return { blob: new Blob([out.target.buffer!], { type: 'video/mp4' }), dur: N / fps };
  } catch (e) { await out?.cancel().catch(() => {}); throw e; } finally { io.close(); }
}

/** Sound of a file between two moments. */
export async function readSound(asset: string, from: number, to: number, rate = RATE): Promise<Pcm> { const io = opener(); try { const tr = await (await io.open(asset)).getPrimaryAudioTrack(), n = Math.max(1, Math.round((to - from) * rate)), o: Pcm = [new Float32Array(n), new Float32Array(n)]; if (!tr) return o; let k = 0; for await (const p of pcm(tr, from, to, rate)) { const m = Math.min(p[0].length, n - k); for (let c = 0; c < 2; c++) o[c].set(p[c].subarray(0, m), k); k += m; } return o; } finally { io.close(); } }
export const mono = (p: Pcm) => { const o = new Float32Array(p[0].length); for (let i = 0; i < o.length; i++) o[i] = (p[0][i] + p[1][i]) / 2; return o; };
/** One frame of a clip at full size, with any steadying already in it. */
export async function grab(c: Clip, src: number): Promise<HTMLCanvasElement> { const o = mk(...fit(c.vw, c.vh, 2560)), x = ctx(o), io = opener(); try { const v = (await (await io.open(c.asset)).getPrimaryVideoTrack())!, first = await v.getFirstTimestamp(); for await (const f of new CanvasSink(v, { width: o.width, height: o.height, fit: 'fill' }).canvasesAtTimestamps([Math.max(first, src)])) if (f) { if (c.steady) { const [a, b] = steadyAt(c.steady, src), z = c.steady.zoom; x.translate(o.width / 2, o.height / 2); x.scale(z, z); x.translate(a * o.width - o.width / 2, b * o.height - o.height / 2); } x.drawImage(f.canvas, 0, 0); } return o; } finally { io.close(); } }
/** The finished picture at one moment, for a cover or a GIF. */
export async function still(d: VideoDoc, times: number[], short: number, each: (c: HTMLCanvasElement, i: number) => Promise<void> | void, signal?: AbortSignal) {
  await preloadDoc(d); const { slots } = layout(d), [W, H] = outputSize(d.aspect, short), c = mk(W, H), x = ctx(c, true), io = opener(), gens = new Map<string, AsyncGenerator<{ canvas: HTMLCanvasElement | OffscreenCanvas } | null, void, unknown>>(), cur = new Map<string, Img>();
  try { for (let i = 0; i < times.length; i++) { if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); const t = times[i], take = async (id: string, asset: string, vw: number, vh: number, end: number, at: (t: number) => number) => { let g = gens.get(id); if (!g) { const v = (await (await io.open(asset)).getPrimaryVideoTrack())!, first = await v.getFirstTimestamp(), [w, h] = fit(vw, vh, Math.round(Math.max(W, H) * 1.3)); g = new CanvasSink(v, { width: w, height: h, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(times.slice(i).filter((q) => q < end).map((q) => Math.max(first, at(q)))); gens.set(id, g); } const f = await g.next(); if (f.value) cur.set(id, f.value.canvas as Img); };
    for (const s of activeSlots(slots, t)) if (s.clip.kind === 'image') cur.set(s.clip.id, await clipImage(s.clip.asset)); else await take(s.clip.id, s.clip.asset, s.clip.vw, s.clip.vh, s.end, (q) => srcTime(s, q)); for (const l of d.layers) if (l.kind === 'clip' && t >= l.start! && t < l.end!) await take('L' + l.id, l.asset!, l.vw!, l.vh!, l.end!, (q) => overSrc(l, q)); drawFrame(x, d, slots, t, W, H, (s) => cur.get(s.clip.id) || null, false, (l) => cur.get('L' + l.id) || null); await each(c, i); await new Promise((r) => setTimeout(r)); } } finally { for (const g of gens.values()) await g.return().catch(() => {}); io.close(); }
}
/** Rewrites the used part of a clip frame by frame, without sound. */
export async function remakeClip(c: Clip, paint: (f: CanvasImageSource, x: CanvasRenderingContext2D, w: number, h: number) => Promise<void> | void, signal: AbortSignal, onP: (p: number) => void, max = 1280): Promise<{ blob: Blob; dur: number }> {
  const io = opener(); let out: Output<Mp4OutputFormat, BufferTarget> | null = null; try { const v = (await (await io.open(c.asset)).getPrimaryVideoTrack())!, first = await v.getFirstTimestamp(), a = Math.max(c.in, first), dur = c.out - a, fps = clamp(Math.round((await v.computePacketStats(120)).averagePacketRate) || 30, 10, 30), N = Math.max(1, Math.round(dur * fps)), [w0, h0] = fit(c.vw, c.vh, max), bitrate = Math.round(w0 * h0 * fps * 0.2), { codec, W, H } = await pickCodec(Math.round(w0 / 2) * 2, Math.round(h0 / 2) * 2, bitrate), k = mk(W, H), x = ctx(k), vs = new CanvasSource(k, { codec, bitrate, keyFrameInterval: 1 });
    out = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new BufferTarget() }); out.addVideoTrack(vs, { frameRate: fps }); await out.start(); let i = 0; for await (const f of new CanvasSink(v, { width: W, height: H, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(Array.from({ length: N }, (_, n) => Math.min(c.out, a + (n + 0.5) / fps)))) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); if (f) await paint(f.canvas, x, W, H); await vs.add(i / fps, 1 / fps); onP(++i / N); await new Promise((r) => setTimeout(r)); } await out.finalize(); return { blob: new Blob([out.target.buffer!], { type: 'video/mp4' }), dur: N / fps }; } catch (e) { await out?.cancel().catch(() => {}); throw e; } finally { io.close(); }
}
