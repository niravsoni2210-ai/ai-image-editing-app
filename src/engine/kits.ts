import { uid } from './canvas'; import { capStyle } from './captions'; import { Layer } from './layers'; import { isNeutral } from './params'; import type { Look } from './media'; import type { Music, VideoDoc } from './video';
/** How a series of videos looks and sounds: colours, titles, captions, colour look and music, kept together. */
export interface Kit { id: string; name: string; colors: string[]; text?: Partial<Layer>; cap?: Partial<Layer>; look?: Required<Look>; music?: Music }
export type KitPart = 'text' | 'cap' | 'look' | 'music'; export const KIT_PARTS: [KitPart, string][] = [['text', 'Titles'], ['cap', 'Captions'], ['look', 'Colour look'], ['music', 'Music']];
/** Settings a style can leave empty. They are set back first, because nothing is stored for an empty one. */
const EMPTY: Partial<Layer> = { line: undefined, glow: undefined, color2: undefined, hi: undefined, inD: undefined, out: undefined, outD: undefined, kin: undefined };
export const titleStyle = ({ font, color, box, boxColor, shadow, line, glow, color2, curve, gap, anim, inD, out, outD, loop, pace, kin }: Layer): Partial<Layer> => ({ font, color, box, boxColor, shadow, line, glow, color2, curve, gap, anim, inD, out, outD, loop, pace, kin: kin && { move: kin.move, color: kin.color } });
export const asTitle = (s?: Partial<Layer>): Partial<Layer> => (s ? { ...EMPTY, curve: undefined, gap: undefined, loop: undefined, pace: undefined, ...s } : {}), asCaption = (s?: Partial<Layer>): Partial<Layer> => (s ? { ...EMPTY, ...s } : {});
const title = (l: Layer) => l.kind === 'text' && !l.cap;
/** What this video has that a kit can keep. */
export function makeKit(d: VideoDoc, name: string): Kit {
  const t = d.layers.find(title), c = d.layers.find((l) => l.cap), dressed = d.clips.filter((q) => q.filter.id || !isNeutral(q.adjust)), votes = new Map<string, number>(); for (const q of dressed) { const k = JSON.stringify([q.filter, q.adjust]); votes.set(k, (votes.get(k) || 0) + 1); } const best = [...votes].sort((a, b) => b[1] - a[1])[0], look = best && best[1] * 2 >= d.clips.length ? (([filter, adjust]) => ({ filter, adjust }))(JSON.parse(best[0])) : undefined;
  const colors = [...new Set([t, c].flatMap((l) => (l ? [l.color, l.box !== 'none' ? l.boxColor : '', l.line?.color, l.glow, l.color2, l.kin?.color, l.hi?.color] : [])).filter((v): v is string => !!v && /^#[0-9a-f]{6}$/i.test(v)))].slice(0, 8);
  return { id: uid(), name: name.trim().slice(0, 40) || 'My kit', colors, ...(t && { text: titleStyle(t) }), ...(c && { cap: capStyle(c) }), ...(look && { look }), ...(d.music && { music: { ...d.music, start: 0 } }) };
}
export const partsOf = (k: Kit): KitPart[] => KIT_PARTS.map(([p]) => p).filter((p) => !!k[p]);
/** Dresses a video in a kit. Titles and captions added later get the same style. */
export function dressIn(d: VideoDoc, k: Kit, parts: KitPart[]): VideoDoc {
  const on = (p: KitPart) => parts.includes(p), text = on('text') ? k.text : undefined, cap = on('cap') ? k.cap : undefined;
  return { ...d, kit: { colors: k.colors, text: text || d.kit?.text, cap: cap || d.kit?.cap }, layers: text || cap ? d.layers.map((l) => (l.cap ? (cap ? { ...l, ...asCaption(cap) } : l) : title(l) && text ? { ...l, ...asTitle(text) } : l)) : d.layers, clips: on('look') && k.look ? d.clips.map((c) => ({ ...c, filter: k.look!.filter, adjust: k.look!.adjust })) : d.clips, music: on('music') && k.music ? { ...k.music, duck: k.music.duck || d.clips.some((c) => c.voice) || !!d.sounds?.some((s) => s.kind === 'voice') } : d.music };
}
/** A kit read from a backup, or nothing when it is not one. */
export const readKit = (k: unknown): Kit | null => { const q = k as Kit; return q && typeof q.id === 'string' && typeof q.name === 'string' && Array.isArray(q.colors) && (!q.music || typeof q.music.asset === 'string') ? { ...q, colors: q.colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8) } : null; };
