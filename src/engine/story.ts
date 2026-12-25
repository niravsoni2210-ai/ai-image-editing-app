/** Turns an idea into a finished, editable video: script, voice, pictures, footage, music, captions. */
import { getAsset, putAsset } from '../db'; import { askJson, AiError, compose, drawPicture, imagePrice, billed, makeVideo, MUSIC_PRICE, Quality, SCRIPT_PRICE, speak, transcribe, VIDEO_PRICE_PER_SEC, VOICE_PRICE_PER_SEC } from './ai';
import { clamp, decode, toB64, uid } from './canvas'; import { alignWords, CAPTION_PRICE_PER_MIN, capLayer, toLines } from './captions'; import type { Layer } from './layers'; import { Aspect, Clip, layout, newVideoDoc, probe, probeAudio, Scene, Story, VideoDoc } from './video';
export { SCRIPT_PRICE };
export type Look = 'photo' | 'cinema' | 'drawing' | '3d' | 'paint' | 'minimal';
export const LOOKS: { id: Look; label: string; words: string }[] = [{ id: 'photo', label: 'Realistic', words: 'realistic photograph, natural light, true colours' }, { id: 'cinema', label: 'Cinematic', words: 'cinematic film still, dramatic light, shallow depth of field' }, { id: 'drawing', label: 'Illustration', words: 'clean modern flat illustration, bold shapes, limited palette' }, { id: '3d', label: '3D', words: 'soft 3D render, rounded shapes, studio light' }, { id: 'paint', label: 'Watercolour', words: 'loose watercolour painting on textured paper' }, { id: 'minimal', label: 'Minimal', words: 'minimal composition, one subject on a plain coloured background, lots of empty space' }];
/** Google's own one-word description of each voice. */
export const VOICES = [['Sulafat', 'Warm'], ['Puck', 'Upbeat'], ['Kore', 'Firm'], ['Achird', 'Friendly'], ['Charon', 'Informative'], ['Vindemiatrix', 'Gentle'], ['Gacrux', 'Mature'], ['Leda', 'Youthful']] as const;
export type Lang = 'auto' | 'en' | 'hi'; export type Style = 'pictures' | 'mixed' | 'footage';
export interface Brief { idea: string; seconds: 15 | 30 | 60; aspect: Aspect; lang: Lang; look: Look; voice: string; style: Style; music: boolean }
export interface Spoken { asset: string; dur: number; lines: { text: string; start: number; end: number; words?: [number, number][] }[]; for: string }
export interface DraftScene extends Scene { id: string; voice?: Spoken; pic?: { asset: string; for: string }; film?: { asset: string; for: string }; err?: string }
export interface Draft { brief: Brief; title: string; mood: string; subject: string; scenes: DraftScene[]; music?: { asset: string; dur: number; for: string } }
export const newBrief = (): Brief => ({ idea: '', seconds: 30, aspect: '9:16', lang: 'auto', look: 'photo', voice: 'Sulafat', style: 'pictures', music: true });
export const MAX_SCENES = 12; const LEAD = 0.2, TAIL = 0.35, OVER = 0.4;

const SCHEMA = { type: 'object', properties: { title: { type: 'string' }, mood: { type: 'string' }, subject: { type: 'string' }, scenes: { type: 'array', items: { type: 'object', properties: { say: { type: 'string' }, show: { type: 'string' }, footage: { type: 'boolean' } }, required: ['say', 'show', 'footage'] } } }, required: ['title', 'mood', 'subject', 'scenes'] };
export function scriptPrompt(b: Brief) {
  const n = { 15: '4', 30: '5 or 6', 60: '8' }[b.seconds], words = Math.round(b.seconds * 2.3), lang = { auto: 'the same language as the idea', en: 'English', hi: 'natural spoken Hindi, in Devanagari script' }[b.lang];
  return `Write the script for a ${b.seconds}-second narrated ${b.aspect === '16:9' ? 'widescreen' : 'phone'} video.\nThe idea, from the person making it:\n"""\n${b.idea.trim()}\n"""\nRules:\n- ${n} scenes. All narration together about ${words} words, never more than ${Math.round(words * 1.15)}.\n- "say": exactly what the narrator says in that scene, in ${lang}. One or two short spoken sentences. No stage directions, emojis, hashtags or scene numbers.\n- The first scene must catch attention in its first few words. The last must finish the thought.\n- Do not invent statistics, quotes, prices, studies or claims about real people or companies. Use a specific fact only if the idea gives it or it is common knowledge.\n- "show": in English, one picture that fits the narration: subject, setting, action, framing. Never ask for text, letters, logos or screens with writing in the picture.\n- "subject": in English, if the same person, animal or product appears in several scenes, describe its fixed looks in one sentence and use the same words in every "show". Otherwise an empty string.\n- "footage": true for ${b.style === 'footage' ? 'every scene' : b.style === 'mixed' ? 'exactly two scenes, the ones where movement adds the most' : 'no scene'}.\n- "title": at most 6 words, in the narration's language. "mood": in English, a few words describing fitting background music.`;
}
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Checks and cleans what the AI returned; the footage choice is enforced here because it decides the price. */
export function readScript(j: unknown, b: Brief): Draft {
  const o = (j || {}) as Record<string, unknown>, raw = Array.isArray(o.scenes) ? (o.scenes as Record<string, unknown>[]) : []; const scenes: DraftScene[] = raw.map((s) => ({ id: uid(), say: str(s?.say, 600), show: str(s?.show, 900), footage: s?.footage === true })).filter((s) => s.say && s.show).slice(0, MAX_SCENES);
  if (!scenes.length) throw new AiError('The AI did not return a usable script. Try again, or describe the idea in more detail.'); if (b.style === 'pictures') scenes.forEach((s) => (s.footage = false)); else if (b.style === 'footage') scenes.forEach((s) => (s.footage = true)); else { let n = 0; for (const s of scenes) if (s.footage && ++n > 2) s.footage = false; if (!n) scenes.slice(0, 2).forEach((s) => (s.footage = true)); }
  return { brief: b, title: str(o.title, 60) || 'My video', mood: str(o.mood, 200) || 'calm, positive', subject: str(o.subject, 400), scenes };
}
export const writeScript = async (b: Brief, key: string, signal: AbortSignal) => readScript(await askJson(key, scriptPrompt(b), SCHEMA, signal), b);

/** Seconds a line takes to say, before it has been recorded. */
export const saySeconds = (t: string) => { const w = t.split(/\s+/).filter(Boolean).length; return w ? Math.max(1.2, w / 2.4 + (t.match(/[.!?।,;:]/g)?.length || 0) * 0.15) : 0; };
export const filmSeconds = (voice: number) => clamp(Math.ceil(voice + LEAD + TAIL + OVER), 3, 15);
const speech = (sec: number) => sec * VOICE_PRICE_PER_SEC + sec / 60 * CAPTION_PRICE_PER_MIN;
const aspectOf = (a: Aspect): '9:16' | '16:9' => (a === '16:9' ? '16:9' : '9:16');
// What each part was made for. A part is made again only when this no longer matches.
export const voiceFor = (s: Scene, voice: string) => `${voice}|${s.say.trim()}`; export const picFor = (s: Scene, look: string, aspect: string, subject: string) => [look, aspect, subject, s.show.trim()].join('|');
export const needs = (d: Draft, s: DraftScene) => { const v = voiceFor(s, d.brief.voice), p = picFor(s, d.brief.look, d.brief.aspect, d.subject), pic = s.pic?.for !== p; return { voice: !!s.say.trim() && s.voice?.for !== v, pic, film: s.footage && (pic || s.film?.for !== s.pic?.asset) }; };
export const musicFor = (d: Draft) => d.mood; const needMusic = (d: Draft) => d.brief.music && d.music?.for !== musicFor(d);
const lenOf = (s: DraftScene, voice: string) => (s.voice && s.voice.for === voiceFor(s, voice) ? s.voice.dur : saySeconds(s.say));
export function cost(d: Draft, pic: number) { let c = needMusic(d) ? MUSIC_PRICE : 0; for (const s of d.scenes) { const n = needs(d, s); if (n.voice) c += speech(saySeconds(s.say)); if (n.pic) c += pic; if (n.film) c += filmSeconds(lenOf(s, d.brief.voice)) * VIDEO_PRICE_PER_SEC; } return c; }
export const runTime = (d: Draft) => d.scenes.reduce((t, s) => t + (s.say.trim() ? lenOf(s, d.brief.voice) + LEAD + TAIL : 3), 0);
export const draftAssets = (d: Draft) => [...d.scenes.flatMap((s) => [s.voice?.asset, s.pic?.asset, s.film?.asset]), d.music?.asset].filter((a): a is string => !!a);

/** Settings and money for one run. `pay` is called once per finished part; `afford` throws when the monthly limit would be passed. */
export interface Till { key: string; model: string; quality: Quality; signal: AbortSignal; afford: (usd: number) => void; pay: (usd: number) => void }
export async function makeVoice(s: Scene, voice: string, t: Till): Promise<Spoken> {
  const say = s.say.trim(), est = saySeconds(say); t.afford(speech(est)); const wav = await billed(speak(t.key, say, voice, t.signal), t.signal, t.pay, speech(est)), dur = await probeAudio(wav); t.pay(speech(dur)); const asset = await putAsset(wav, 'Voice');
  // Listening back gives the timing of each word. If that fails, the words are spread evenly instead: the voice is already paid for.
  const heard = await transcribe(t.key, await toB64(wav), t.signal).catch((e) => { if (t.signal.aborted) throw e; return []; }); return { asset, dur, lines: toLines(alignWords(say, heard, dur), 24).map((l) => ({ ...l, end: Math.min(l.end, dur + TAIL) })), for: voiceFor(s, voice) };
}
export async function makePicture(s: Scene, look: string, aspect: Aspect, subject: string, ref: string | undefined, t: Till): Promise<string> {
  const usd = imagePrice(t.model, t.quality); t.afford(usd); const words = LOOKS.find((l) => l.id === look)?.words || look;
  const b = await billed(drawPicture({ key: t.key, model: t.model, quality: t.quality, aspect, signal: t.signal, ref: ref ? await getAsset(ref) : undefined, prompt: `Create one full-frame picture for a video. Scene: ${s.show.trim()}\nStyle: ${words}.${subject ? `\nRecurring subject: ${subject}` : ''}${ref ? '\nThe attached picture is an earlier scene of the same video. Keep the recurring subject’s face, build, clothes and colours identical to it, and match its style, but show the new scene, not the old one.' : ''}\nKeep the important things away from the bottom fifth, where captions go. No text, letters, watermarks, borders or split panels.` }), t.signal, t.pay, usd); t.pay(usd); return putAsset(b, 'Picture');
}
export async function makeFilm(s: Scene, pic: string, aspect: Aspect, voiceSec: number, t: Till, onStatus: (m: string) => void = () => {}): Promise<string> {
  const sec = filmSeconds(voiceSec), usd = sec * VIDEO_PRICE_PER_SEC; t.afford(usd); const b = await billed(makeVideo({ key: t.key, image: await decode(await getAsset(pic), 1536), aspect: aspectOf(aspect), seconds: sec, signal: t.signal, onStatus, prompt: `Bring this picture to life as one continuous shot: ${s.show.trim()} Natural, believable movement and a slow camera move. No cuts, no text, nobody speaks.` }), t.signal, t.pay, usd); t.pay(usd); return putAsset(b, 'Footage');
}
/** Runs `n` jobs at a time. */
async function pool(jobs: (() => Promise<void>)[], n: number) { const q = [...jobs]; await Promise.all(Array.from({ length: n }, async () => { for (let j = q.shift(); j; j = q.shift()) await j(); })); }
/** Makes everything the draft still lacks. One scene failing does not stop the others; `save` is awaited after every paid part so nothing is lost. */
export async function makeAll(d0: Draft, t: Till, save: (d: Draft) => Promise<void>, status: (id: string, s: string) => void): Promise<Draft> {
  let d: Draft = { ...d0, scenes: d0.scenes.map((s) => ({ ...s, err: undefined })) }, dead: Error | null = null; const get = (id: string) => d.scenes.find((s) => s.id === id)!, put = async (id: string, q: Partial<DraftScene>) => { d = { ...d, scenes: d.scenes.map((s) => (s.id === id ? { ...s, ...q } : s)) }; await save(d); };
  const guard = (id: string, f: () => Promise<void>) => async () => { if (dead || t.signal.aborted) return; try { await f(); } catch (e) { if (t.signal.aborted) return; if (e instanceof LimitError || (e instanceof AiError && (e.status === 401 || e.status === 403 || /API key/.test(e.message)))) dead = e; if (id === 'music') status(id, 'x' + (e as Error).message); else { await put(id, { err: (e as Error).message }); status(id, 'x' + (e as Error).message); } } };
  const scene = (id: string) => guard(id, async () => {
    if (needs(d, get(id)).voice) { status(id, 'Recording the voice…'); await put(id, { voice: await makeVoice(get(id), d.brief.voice, t) }); }
    if (needs(d, get(id)).pic) { status(id, 'Making the picture…'); const s = get(id), first = d.subject ? d.scenes.find((q) => q.id !== id && q.pic && !needs(d, q).pic)?.pic?.asset : undefined; await put(id, { pic: { asset: await makePicture(s, d.brief.look, d.brief.aspect, d.subject, first, t), for: picFor(s, d.brief.look, d.brief.aspect, d.subject) } }); }
    if (needs(d, get(id)).film) { status(id, 'Filming. This can take a few minutes…'); const s = get(id); await put(id, { film: { asset: await makeFilm(s, s.pic!.asset, d.brief.aspect, lenOf(s, d.brief.voice), t), for: s.pic!.asset } }); } status(id, 'ok');
  });
  const music = guard('music', async () => { if (!needMusic(d)) return; status('music', 'Composing the music…'); t.afford(MUSIC_PRICE); const b = await billed(compose(t.key, d.mood, runTime(d), t.signal), t.signal, t.pay, MUSIC_PRICE); t.pay(MUSIC_PRICE); d = { ...d, music: { asset: await putAsset(b, 'Music'), dur: await probeAudio(b), for: musicFor(d) } }; await save(d); status('music', 'ok'); });
  const [one, ...rest] = d.scenes.map((s) => scene(s.id)); if (d.subject) { await Promise.all([one(), pool([music], 1)]); await pool(rest, 3); } else await pool([one, music, ...rest], 3); if (t.signal.aborted) throw new DOMException('Cancelled', 'AbortError'); if (dead) throw dead; return d;
}
export class LimitError extends Error {}
/** True when every scene has what it needs to be shown. */
export const ready = (d: Draft) => d.scenes.every((s) => { const n = needs(d, s); return !n.voice && !n.pic && !n.film; }) && !needMusic(d);

const over = (last: boolean) => (last ? 0 : OVER);
/** Sets how long a clip stays on screen. Footage that is too short is slowed down rather than frozen. */
export function setLen(c: Clip, len: number): Clip { if (c.kind === 'image') return { ...c, ramp: undefined, in: 0, out: clamp(len, 0.5, 60) }; const speed = clamp(c.srcDur / len, 0.5, 1); return { ...c, ramp: undefined, in: 0, speed, out: Math.min(c.srcDur, len * speed) }; }
const pan = (len: number, dir: number) => [{ t: 0, zoom: 1.16, px: -0.06 * dir, py: 0 }, { t: len, zoom: 1.16, px: 0.06 * dir, py: 0 }];
/** Puts the finished parts on the timeline as ordinary clips, captions and music, all editable. */
export async function assemble(d: Draft): Promise<VideoDoc> {
  const use = d.scenes.filter((s) => s.pic); if (!use.length) throw new Error('No scene has a picture yet.'); const clips: Clip[] = [], wide = d.brief.aspect === '16:9';
  for (let i = 0; i < use.length; i++) { const s = use[i], film = s.footage && s.film ? s.film.asset : null, asset = film || s.pic!.asset, v = s.voice?.for === voiceFor(s, d.brief.voice) ? s.voice : undefined, last = i === use.length - 1, len = (v ? LEAD + v.dur + TAIL : 3) + over(last); let c = await probe(await getAsset(asset), `Scene ${i + 1}`, asset);
    c = setLen({ ...c, fit: 'cover', volume: 0, scene: { say: s.say, show: s.show, footage: !!film }, voice: v && { asset: v.asset, dur: v.dur, delay: LEAD, volume: 1 }, trans: { kind: last ? 'none' : 'dissolve', dur: OVER } }, len); if (!film) { if (i % 3 === 2) c.keys = pan(len, i % 2 ? 1 : -1); else c.motion = i % 3 ? 'out' : 'in'; } clips.push(c); }
  const doc: VideoDoc = { ...newVideoDoc(), aspect: d.brief.aspect, clips, story: { look: d.brief.look, voice: d.brief.voice, lang: d.brief.lang, subject: d.subject, ref: d.subject ? use[0].pic!.asset : undefined }, music: d.brief.music && d.music ? { asset: d.music.asset, name: 'AI music', srcDur: d.music.dur, offset: 0, start: 0, volume: 0.5, fade: true, duck: true, loop: true } : null };
  doc.layers = layout(doc).slots.flatMap((s, i) => { const v = use[i].voice; return s.clip.voice && v ? v.lines.map((l) => capLayer(l.text, s.start + LEAD + l.start, s.start + LEAD + l.end, wide, undefined, l.words)).map((l) => ({ ...l, of: s.clip.id })) : []; }); return doc;
}
/** Swaps parts of one scene inside a finished video. Titles and stickers after it move here; captions that belong to a clip are moved by `reflow`. */
export function swapScene(doc: VideoDoc, id: string, q: { scene: Scene; visual?: Clip; voice?: Spoken }): VideoDoc {
  const at = layout(doc).slots.find((s) => s.clip.id === id); if (!at) return doc; const old = at.clip, last = at.i === doc.clips.length - 1, wide = doc.aspect === '16:9'; let c: Clip = { ...old, scene: q.scene };
  if (q.visual) { const v = q.visual; c = { ...c, asset: v.asset, kind: v.kind, srcDur: v.srcDur, vw: v.vw, vh: v.vh, hasAudio: v.hasAudio, volume: 0, rev: undefined, smooth: undefined, speed: 1, ramp: undefined, steady: undefined, key: undefined, snd: undefined, back: undefined, motion: v.kind === 'video' ? 'none' : old.motion, keys: v.kind === 'video' ? undefined : old.keys }; }
  if (q.voice) c.voice = { asset: q.voice.asset, dur: q.voice.dur, delay: LEAD, volume: old.voice?.volume ?? 1 }; const was = at.end - at.start, tail = last || c.trans.kind === 'none' ? 0 : c.trans.dur; const len = q.voice ? LEAD + q.voice.dur + TAIL + tail : was; c = setLen(c, len); if (c.keys?.length && c.kind === 'image') { const k = len / Math.max(0.1, was); c.keys = c.keys.map((x) => ({ ...x, t: x.t * k })); }
  const next = { ...doc, clips: doc.clips.map((x) => (x.id === id ? c : x)) }, now = layout(next).slots.find((s) => s.clip.id === id)!, shift = (now.end - now.over) - (at.end - at.over), mine = (l: Layer) => !!l.cap && (l.of ? l.of === id : l.start! >= at.start - 0.01 && l.start! < at.end - at.over); if (Math.abs(shift) < 1e-6 && !q.voice) return next;
  const like = doc.layers.find((l) => l.cap), caps = q.voice && like ? q.voice.lines.map((l) => capLayer(l.text, now.start + LEAD + l.start, now.start + LEAD + l.end, wide, like, l.words)).map((l) => ({ ...l, of: id })) : [];
  return { ...next, layers: [...doc.layers.filter((l) => !(q.voice && mine(l))).map((l) => (!l.of && l.start! >= at.end - at.over - 0.01 ? { ...l, start: l.start! + shift, end: l.end! + shift } : l)), ...caps] };
}
export type { Story };
