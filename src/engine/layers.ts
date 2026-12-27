import { ctx, mk } from './canvas'; import { Key, Place, valueAt } from './keys'; import { renderer } from './gl'; import { loadPic, Look, lookPasses, pic } from './media'; import { Hdr, hdrPass } from './hdr'; import { Kin, kinAt, keysOf, kinLayout, wordsOf } from './kinetic';
export type FontId = string;
export interface Font { id: FontId; label: string; weight: number; own?: string }
/** The last four also have Hindi letters; the others fall back to Hind for Hindi. Imported fonts are added at start-up. */
export const FONTS: Font[] = [{ id: 'Inter Variable', label: 'Clean', weight: 700 }, { id: 'Anton', label: 'Poster', weight: 400 }, { id: 'Oswald', label: 'Narrow', weight: 500 }, { id: 'Playfair Display', label: 'Serif', weight: 700 }, { id: 'Caveat', label: 'Hand', weight: 700 },
  { id: 'Bebas Neue', label: 'Headline', weight: 400 }, { id: 'Montserrat', label: 'Heavy', weight: 900 }, { id: 'Pacifico', label: 'Brush', weight: 400 }, { id: 'Permanent Marker', label: 'Marker', weight: 400 },
  { id: 'Hind', label: 'हिन्दी Clean', weight: 700 }, { id: 'Baloo 2', label: 'हिन्दी Round', weight: 800 }, { id: 'Kalam', label: 'हिन्दी Hand', weight: 700 }, { id: 'Rozha One', label: 'हिन्दी Bold', weight: 400 }];
export type Shape = 'rect' | 'ring' | 'arrow' | 'line' | 'heart' | 'star' | 'bubble' | 'blur';
export type Anim = 'none' | 'fade' | 'rise' | 'pop' | 'slide' | 'zoom' | 'spin' | 'bounce' | 'type' | 'words'; export type Loop = 'none' | 'pulse' | 'float' | 'swing' | 'shake';
export const ANIMS: [Anim, string][] = [['none', 'No motion'], ['fade', 'Fade'], ['rise', 'Rise'], ['pop', 'Pop'], ['slide', 'Slide'], ['zoom', 'Zoom'], ['spin', 'Spin'], ['bounce', 'Bounce'], ['type', 'Typing'], ['words', 'Word by word']]; export const LOOPS: [Loop, string][] = [['none', 'Still'], ['pulse', 'Pulse'], ['float', 'Float'], ['swing', 'Swing'], ['shake', 'Shake']];
/** How something leaves. Each is the way back of an entrance; left out, anything that came in with a motion fades. */
export const OUTS: [Anim, string][] = [['none', 'Just stops'], ['fade', 'Fade out'], ['rise', 'Rise away'], ['pop', 'Shrink'], ['slide', 'Slide out'], ['zoom', 'Zoom away'], ['spin', 'Spin away'], ['bounce', 'Drop'], ['type', 'Letters go'], ['words', 'Words go']]; export const outOf = (l: Pick<Layer, 'anim' | 'out'>): Anim => l.out ?? (l.anim && l.anim !== 'none' ? 'fade' : 'none');
/** The seconds something takes to come in and to leave, never more than it is there for. */
export function motionTimes(l: Pick<Layer, 'inD' | 'outD'>, len: number): [number, number] { const a = l.inD ?? Math.min(0.35, len / 3), b = l.outD ?? Math.min(0.35, len / 3), k = a + b > len ? len / (a + b) : 1; return [Math.max(1e-3, a * k), Math.max(1e-3, b * k)]; }
export const BLENDS: [GlobalCompositeOperation, string][] = [['source-over', 'Normal'], ['screen', 'Screen'], ['multiply', 'Multiply'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['lighter', 'Add'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['difference', 'Difference'], ['luminosity', 'Light only'], ['color', 'Colour only']];
export type MaskId = 'none' | 'round' | 'circle' | 'soft' | 'heart' | 'star'; export const MASKS: [MaskId, string][] = [['none', 'Full'], ['round', 'Rounded'], ['circle', 'Oval'], ['soft', 'Soft edge'], ['heart', 'Heart'], ['star', 'Star']];
export interface Chroma { color: string; range: number; soft: number }
export interface Layer {
  id: string; kind: 'text' | 'emoji' | 'shape' | 'pic' | 'clip'; text: string; shape?: Shape; font: FontId; color: string; box: 'none' | 'solid' | 'outline'; boxColor: string; shadow: boolean; align: 'left' | 'center' | 'right';
  x: number; y: number; size: number; rot: number; opacity: number; // centre 0..1, size relative to the short edge
  start?: number; end?: number; anim?: Anim; loop?: Loop; keys?: Key<Place>[]; two?: boolean; cap?: boolean; guess?: boolean; pin?: boolean; of?: string; who?: string; on?: { id: string; f: number }; hdr?: Hdr; // on = the clip and moment it goes along with; hdr = the video in it was filmed in HDR; who = the speaker of a caption; guess = a caption placed without hearing the words, pin = the person said where it starts; video only; of = the clip this caption belongs to; key times count from the start of the layer
  line?: { color: string; w: number }; glow?: string; color2?: string; curve?: number; gap?: number; // text styling: outline, glow, second gradient colour, bend -100..100, letter spacing
  words?: [number, number][]; hi?: { mode: 'color' | 'box' | 'grow' | 'only'; color: string }; // when each word is spoken, counted from the start of the layer
  inD?: number; out?: Anim; outD?: number; pace?: number; kin?: Kin; // seconds to come in and to leave, how it leaves, how fast it loops (1 is normal), and big key words
  hide?: 'pixel' | 'blur' | 'bar'; // for the shape 'blur': how it covers what is under it
  asset?: string; ar?: number; blend?: GlobalCompositeOperation; mask?: MaskId; flip?: boolean; key?: Chroma; look?: Look; // pictures and clips on top
  srcDur?: number; in?: number; speed?: number; volume?: number; hasAudio?: boolean; vw?: number; vh?: number; follow?: string; // clips on top
}
export type Media = CanvasImageSource & TexImageSource;
/** The layer as it stands at a moment, with its keyframes applied. */
export const layerAt = (l: Layer, t: number): Layer => (l.keys?.length ? { ...l, ...valueAt(l.keys, t - (l.start || 0)) } : l);
/** Moment in the footage of a clip on top. */
export const overSrc = (l: Layer, t: number) => Math.min(Math.max(0, (l.srcDur || 0) - 0.001), Math.max(0, (l.in || 0) + (t - (l.start || 0)) * (l.speed || 1)));
export interface Ink { color: string; size: number; pts: number[]; erase?: boolean }
export const newLayer = (id: string, kind: Layer['kind'], text: string): Layer => ({ id, kind, text, font: 'Inter Variable', color: '#ffffff', box: 'none', boxColor: '#111111', shadow: true, align: 'center', x: 0.5, y: 0.5, size: kind === 'text' ? 0.09 : kind === 'pic' || kind === 'clip' ? 0.6 : 0.24, rot: 0, opacity: 1 });
/** Ready-made text looks, for titles and captions. */
const plain: Partial<Layer> = { box: 'none', shadow: false, line: undefined, glow: undefined, color2: undefined };
export const TEXT_STYLES: { id: string; name: string; l: Partial<Layer> }[] = [{ id: 'plain', name: 'Plain', l: { ...plain, color: '#ffffff', shadow: true } }, { id: 'tag', name: 'Tag', l: { ...plain, box: 'solid', boxColor: '#111111', color: '#ffffff' } }, { id: 'sun', name: 'Sun', l: { ...plain, font: 'Montserrat', color: '#ffe14d', line: { color: '#111111', w: 14 } } }, { id: 'comic', name: 'Comic', l: { ...plain, font: 'Baloo 2', color: '#ffffff', line: { color: '#d43c1d', w: 16 } } },
  { id: 'neon', name: 'Neon', l: { ...plain, font: 'Oswald', color: '#fff2fb', glow: '#ff2bd6' } }, { id: 'gold', name: 'Gold', l: { ...plain, font: 'Playfair Display', color: '#fff3c4', color2: '#c98b2e', shadow: true } }, { id: 'ice', name: 'Ice', l: { ...plain, font: 'Anton', color: '#ffffff', color2: '#7cc8ff', line: { color: '#0f3a5c', w: 8 } } }, { id: 'note', name: 'Note', l: { ...plain, font: 'Kalam', box: 'solid', boxColor: '#fff3b0', color: '#33260a' } }, { id: 'hollow', name: 'Hollow', l: { ...plain, font: 'Anton', color: 'transparent', line: { color: '#ffffff', w: 6 } } }];
let measure: CanvasRenderingContext2D | undefined; const m2 = () => (measure ??= ctx(mk(1, 1)));
const fontOf = (l: Layer, px: number) => `${l.kind === 'text' ? FONTS.find((f) => f.id === l.font)?.weight || 700 : 400} ${px}px "${l.kind === 'text' ? l.font : 'sans-serif'}", "Hind", system-ui, sans-serif`;
const setFont = (x: CanvasRenderingContext2D, l: Layer, s: number) => { x.font = fontOf(l, s); x.letterSpacing = `${(l.gap || 0) / 100 * s}px`; };
const letters = (t: string) => ('Segmenter' in Intl ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)].map((q) => q.segment) : [...t]);

const kinBlock = (x: CanvasRenderingContext2D, l: Layer, s: number, W: number) => { setFont(x, l, s); return kinLayout(l.text, keysOf(l.kin!, l.text), (t) => x.measureText(t).width, s, W * 0.9, l.align); };
export function layerSize(l: Layer, W: number, H: number): [number, number] {
  const s = l.size * Math.min(W, H); if (l.kind === 'pic' || l.kind === 'clip' || l.shape === 'blur') { const a = l.ar || 1; return a >= 1 ? [s, s / a] : [s * a, s]; } if (l.kind === 'shape') return [s, l.shape === 'line' ? Math.max(s * 0.16, 12) : l.shape === 'bubble' ? s * 0.8 : s]; if (l.kind === 'emoji') return [s * 1.2, s * 1.15];
  if (l.kin && l.kind === 'text') { const b = kinBlock(m2(), l, s, W); return [b.w + s * 0.6, b.h + s * 0.3]; } setFont(m2(), l, s); const lines = l.text.split('\n'), w = Math.max(...lines.map((t) => m2().measureText(t || ' ').width)); return [w + s * 0.6, lines.length * s * 1.2 + s * 0.3 + Math.abs(l.curve || 0) / 100 * w * 0.35];
}
/** The best height for something new: clear of what is on screen at that time, and away from busy parts of the picture such as words that are filmed or burned in. Earlier heights win when little is in it. */
export function clearSpot(l: Layer, others: Layer[], W: number, H: number, ys: number[], busy?: (top: number, bottom: number) => number): number {
  const box = (q: Layer, y = q.y) => { const [w, h] = layerSize(q, W, H); return [q.x - w / W / 2, y - h / H / 2, q.x + w / W / 2, y + h / H / 2]; }, near = others.filter((q) => q.id !== l.id && (q.opacity ?? 1) > 0.05 && (q.start === undefined || l.start === undefined || (q.start < l.end! && q.end! > l.start))).map((q) => box(q));
  const [, , , b0] = box(l, 0), rough = ys.map((y) => busy?.(y - b0, y + b0) || 0), calm = Math.min(...rough); let best = ys[0], low = Infinity; ys.forEach((y, i) => { const [a, t, c, b] = box(l, y), over = near.reduce((s, q) => s + Math.max(0, Math.min(c, q[2]) - Math.max(a, q[0])) * Math.max(0, Math.min(b, q[3]) - Math.max(t, q[1])), 0) / ((c - a) * (b - t)), v = over * 20 + (over > 0 ? 1 : 0) + Math.max(0, rough[i] - calm) * 12 + i * 0.12; if (v < low) { low = v; best = y; } }); return best;
}
/** How much is going on in a band of a picture, from 0. A face or a plain wall is low, lettering is high. */
export function busyBands(c: HTMLCanvasElement): (top: number, bottom: number) => number {
  const w = 96, h = Math.max(24, Math.round(w * c.height / c.width)), k = mk(w, h), x = ctx(k); x.drawImage(c, 0, 0, w, h); const p = x.getImageData(0, 0, w, h).data, g = (i: number) => p[i * 4] * 0.3 + p[i * 4 + 1] * 0.6 + p[i * 4 + 2] * 0.1, row = Array.from({ length: h }, (_, y) => { let s = 0; for (let q = Math.round(w * 0.2); q < w * 0.8; q++) s += Math.abs(g(y * w + q + 1) - g(y * w + q)); return s / (w * 0.6) / 255; });
  return (a, b) => { const r = row.slice(Math.max(0, Math.floor(a * h)), Math.max(1, Math.ceil(b * h))); return r.length ? r.reduce((s, v) => s + v, 0) / r.length : 0; };
}
function path(x: CanvasRenderingContext2D, k: Shape, s: number) {
  const r = s / 2; x.beginPath();
  if (k === 'heart') { x.moveTo(0, r * 0.85); x.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.75, -r * 1.15, 0, -r * 0.4); x.bezierCurveTo(r * 0.75, -r * 1.15, r * 1.5, -r * 0.1, 0, r * 0.85); }
  else if (k === 'star') for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * 0.42 : r; x.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
  else if (k === 'bubble') { x.roundRect(-r, -r * 0.8, s, s * 0.6, r * 0.3); x.moveTo(-r * 0.4, r * 0.35); x.lineTo(-r * 0.5, r * 0.78); x.lineTo(0, r * 0.35); }
  else if (k === 'rect') x.roundRect(-r, -r, s, s, r * 0.12); x.closePath();
}
/** Outline of a picture's mask, drawn around the origin. */
function maskPath(x: CanvasRenderingContext2D, m: MaskId, w: number, h: number) { x.beginPath(); if (m === 'round') x.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.12); else if (m === 'circle') x.ellipse(0, 0, w / 2, h / 2, 0, 0, 7); else if (m === 'heart' || m === 'star') path(x, m, Math.min(w, h)); else x.rect(-w / 2, -h / 2, w, h); }
export const keyPass = (k: Chroma) => ({ t: 'key' as const, color: k.color, range: k.range / 250, soft: k.soft / 400 });
const made = new Map<string, HTMLCanvasElement>();
/** A picture or clip with its green screen and colours applied. Pictures are kept, clips are done frame by frame. */
function dressed(l: Layer, src: Media): Media {
  const P = [...(l.key ? [keyPass(l.key)] : []), ...hdrPass(l.hdr), ...(l.look ? lookPasses(l.look) : [])]; if (!P.length) return src; const [w, h] = mediaSize(src), k = Math.min(1, 1920 / Math.max(w, h)), id = l.kind === 'pic' ? l.asset + JSON.stringify([l.key, l.look, P.length]) : ''; const hit = id && made.get(id); if (hit) return hit;
  const r = renderer().run(src, Math.round(w * k), Math.round(h * k), P); if (!id) return r; const c = mk(r.width, r.height); ctx(c).drawImage(r, 0, 0); made.set(id, c); if (made.size > 12) made.delete(made.keys().next().value!); return c;
}
export const mediaSize = (s: Media): [number, number] => (s instanceof HTMLVideoElement ? [s.videoWidth, s.videoHeight] : [(s as HTMLCanvasElement).width, (s as HTMLCanvasElement).height]);
let softC: HTMLCanvasElement | null = null;
function drawMedia(x: CanvasRenderingContext2D, l: Layer, src: Media, w: number, h: number) {
  let img = dressed(l, src); const m = l.mask || 'none', own = m !== 'none', shade = l.shadow && m !== 'soft' && (l.blend || 'source-over') === 'source-over';
  if (own) { const cw = Math.max(1, Math.round(w)), ch = Math.max(1, Math.round(h)); softC ??= mk(1, 1); if (softC.width !== cw || softC.height !== ch) { softC.width = cw; softC.height = ch; } const y = ctx(softC); y.globalCompositeOperation = 'copy'; y.imageSmoothingQuality = 'high'; y.drawImage(img, 0, 0, cw, ch); y.globalCompositeOperation = 'destination-in'; y.save(); y.translate(cw / 2, ch / 2);
    if (m === 'soft') { y.scale(cw / 2, ch / 2); const g = y.createRadialGradient(0, 0, 0.45, 0, 0, 1); g.addColorStop(0, '#000'); g.addColorStop(1, 'transparent'); y.fillStyle = g; y.fillRect(-1, -1, 2, 2); } else { maskPath(y, m, cw, ch); y.fillStyle = '#000'; y.fill(); } y.restore(); y.globalCompositeOperation = 'source-over'; img = softC; }
  // The shadow follows the picture itself, so a cut-out gets the shadow of its own outline
  x.save(); if (shade) { x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = Math.min(w, h) * 0.08; x.shadowOffsetY = Math.min(w, h) * 0.02; } if (l.flip) x.scale(-1, 1); x.imageSmoothingQuality = 'high'; x.drawImage(img, -w / 2, -h / 2, w, h); x.restore(); if (l.line && m !== 'soft') { maskPath(x, m, w, h); x.strokeStyle = l.line.color; x.lineWidth = l.line.w / 200 * Math.min(w, h); x.lineJoin = 'round'; x.stroke(); }
}
function drawText(x: CanvasRenderingContext2D, l: Layer, s: number, W: number, H: number, at: number | null, go = 0) {
  setFont(x, l, s); x.textBaseline = 'middle'; const lines = l.text.split('\n'), [w, h] = layerSize(l, W, H), text = l.kind === 'text';
  if (text && l.box !== 'none') { x.beginPath(); x.roundRect(-w / 2, -h / 2, w, h, s * 0.18); if (l.box === 'solid') { x.fillStyle = l.boxColor; x.fill(); } else { x.strokeStyle = l.boxColor; x.lineWidth = s * 0.07; x.stroke(); } }
  const wide = w - s * 0.6, shadow = () => { if (l.shadow && l.box !== 'solid' && text) { x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = s * 0.18; x.shadowOffsetY = s * 0.03; } }, clear = () => { x.shadowColor = 'transparent'; x.shadowBlur = x.shadowOffsetY = 0; }; const fill: string | CanvasGradient = l.color2 && text ? ((g) => { g.addColorStop(0, l.color); g.addColorStop(1, l.color2!); return g; })(x.createLinearGradient(0, -s * 0.45, 0, s * 0.45)) : l.color;
  const put = (t: string, px: number, py: number, color?: string) => { x.save(); x.translate(px, py); if (text && l.glow) { x.shadowColor = l.glow; x.fillStyle = l.glow; for (const b of [0.5, 0.25]) { x.shadowBlur = s * b; x.fillText(t, 0, 0); } clear(); } if (text && l.line) { x.lineJoin = 'round'; x.strokeStyle = l.line.color; x.lineWidth = l.line.w / 100 * s; shadow(); x.strokeText(t, 0, 0); clear(); } else shadow(); if (l.color !== 'transparent' || color) { x.fillStyle = color || fill; x.fillText(t, 0, 0); } x.restore(); };
  if (text && l.kin) { const b = kinBlock(x, l, s, W), n = b.words.length, len = Math.max(0.1, (l.end || 1) - (l.start || 0)), step = Math.min(0.3, (l.inD ?? len * 0.5) / Math.max(1, n)), own = l.words?.length === wordsOf(l.text).length ? l.words : null, out = l.out === 'type' || l.out === 'words' ? n * (1 - go) : n; x.textAlign = 'left'; // words arrive as they are spoken, or evenly
    for (const w of b.words) { const m = at === null ? { a: 1, z: 1, y: 0 } : w.i >= out ? null : kinAt(l.kin.move, at - (own ? own[w.i][0] : w.i * step), w.key); if (!m) continue; x.save(); x.globalAlpha *= m.a; x.translate(w.x + w.w / 2, w.y + m.y * s * w.k); x.scale(m.z * w.k, m.z * w.k); put(w.text, -w.w / w.k / 2, s * 0.04, w.key ? l.kin.color : undefined); x.restore(); } return; }
  let shown = Infinity; const all = letters(l.text).length; if (text && at !== null && l.anim === 'type') shown = Math.floor(at / (l.inD ? l.inD / Math.max(1, all) : Math.min(0.07, (l.end! - l.start!) * 0.6 / Math.max(1, all)))); if (text && l.out === 'type' && go > 0) shown = Math.min(shown, Math.ceil(all * (1 - go)));
  const nWords = l.text.split(/\s+/).filter(Boolean).length, times = l.cap && lines.length > 1 ? null : l.words?.length === nWords ? l.words : l.hi || l.anim === 'words' || l.out === 'words' ? Array.from({ length: nWords }, (_, i): [number, number] => { const d = (l.anim === 'words' && l.inD && !l.hi && !l.words ? l.inD : Math.max(0.1, (l.end || 1) - (l.start || 0)) * (l.words ? 1 : l.hi ? 1 : 0.6)) / nWords; return [i * d, (i + 1) * d]; }) : null; const one = at === null ? -1 : times ? times.reduce((k, q, i) => (at >= q[0] ? i : k), -1) : -1;
  let n = 0, c = 0; lines.forEach((ln, i) => {
    const lw = x.measureText(ln).width, y = (i - (lines.length - 1) / 2) * s * 1.2 + s * 0.04; let px = l.align === 'left' ? -wide / 2 : l.align === 'right' ? wide / 2 - lw : -lw / 2; x.textAlign = 'left'; if (!text) { x.textAlign = 'center'; put(ln, 0, y); return; }
    if (l.curve) { const a = l.curve / 100 * Math.PI, R = wide / a, y0 = y - Math.sign(a) * Math.abs(l.curve) / 100 * wide * 0.17; x.textAlign = 'center'; let u = px; for (const g of letters(ln)) { const gw = x.measureText(g).width; if (c++ < shown) { const th = (u + gw / 2) / R; x.save(); x.translate(0, y0 + R); x.rotate(th); put(g, 0, -R); x.restore(); } u += gw; } c++; return; }
    if (shown !== Infinity) { const g = letters(ln), k = Math.max(0, shown - c); c += g.length + 1; if (k) put(g.slice(0, k).join(''), px, y); return; } if (!times || at === null) { put(ln, px, y); return; }
    for (const part of ln.split(/(\s+)/)) { const pw = x.measureText(part).width; if (part.trim()) { const k = n++, on = k === one && at < (times[k + 1]?.[0] ?? Infinity), hidden = (l.anim === 'words' && at < times[k][0]) || (l.out === 'words' && k >= nWords * (1 - go)) || (l.hi?.mode === 'only' && !on); if (!hidden) { if (on && l.hi?.mode === 'only') { x.save(); x.textAlign = 'center'; put(part, 0, 0, l.hi.color); x.restore(); } else if (on && l.hi) { if (l.hi.mode === 'box') { x.fillStyle = l.hi.color; x.beginPath(); x.roundRect(px - s * 0.12, y - s * 0.56, pw + s * 0.24, s * 1.08, s * 0.2); x.fill(); put(part, px, y); } else if (l.hi.mode === 'grow') { x.save(); x.translate(px + pw / 2, y); x.scale(1.16, 1.16); put(part, -pw / 2, 0, l.hi.color); x.restore(); } else put(part, px, y, l.hi.color); } else put(part, px, y); } } px += pw; }
  });
}
let cells: HTMLCanvasElement | null = null;
/** Covers a part of the finished picture so that it cannot be made out. Only a few squares of it are kept, so nothing can be sharpened back. */
function drawHide(x: CanvasRenderingContext2D, l: Layer, w: number, h: number, cx: number, cy: number) {
  const a = l.rot * Math.PI / 180, bw = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)), bh = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)), soft = l.hide === 'blur', cell = Math.max(w, h) / (soft ? 6 : 8), nx = Math.max(1, Math.ceil(bw / cell)), ny = Math.max(1, Math.ceil(bh / cell)); x.save(); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; maskPath(x, l.mask || 'circle', w, h); x.clip(); x.fillStyle = l.hide === 'bar' ? l.color : '#808080'; x.fillRect(-w, -h, w * 2, h * 2);
  if (l.hide !== 'bar') { cells ??= mk(1, 1); cells.width = nx; cells.height = ny; const y = ctx(cells); y.fillStyle = '#808080'; y.fillRect(0, 0, nx, ny); y.imageSmoothingEnabled = true; y.imageSmoothingQuality = 'high'; const W = cell * nx, H = cell * ny; y.drawImage(x.canvas, cx - W / 2, cy - H / 2, W, H, 0, 0, nx, ny); x.rotate(-a); x.imageSmoothingEnabled = soft; x.drawImage(cells, -W / 2, -H / 2, W, H); x.imageSmoothingEnabled = true; } x.restore();
}
export function drawLayers(x: CanvasRenderingContext2D, layers: Layer[], W: number, H: number, t?: number, get?: (l: Layer) => Media | null) {
  for (const raw of layers) {
    const l = t === undefined ? raw : layerAt(raw, t); let op = l.opacity, dx = 0, dy = 0, sc = 1, ro = 0, at: number | null = null, go = 0;
    if (t !== undefined && l.start !== undefined && l.end !== undefined) {
      if (t < l.start || t >= l.end) continue; at = t - l.start; const [d, dz] = motionTimes(l, l.end - l.start), i = Math.min(1, at / d), o = Math.min(1, (l.end - t) / dz), e = 1 - (1 - i) ** 3, an = l.anim || 'none', ends = outOf(l), leave = (ends === 'type' || ends === 'words') && (l.kind !== 'text' || (l.cap && l.text.includes('\n') && !l.kin)) ? 'fade' : ends; go = 1 - o; const q = go * go; op *= Math.min(an === 'none' || an === 'type' || an === 'words' ? 1 : e, leave === 'none' || leave === 'type' || leave === 'words' ? 1 : o);
      if (an === 'rise') dy = (1 - e) * 0.06 * H; else if (an === 'pop') sc = i < 1 ? 0.6 + 0.4 * (1 + 1.7 * (i - 1) ** 3 + 0.7 * (i - 1) ** 2) : 1; else if (an === 'slide') dx = (1 - e) * -0.5 * W; else if (an === 'zoom') sc = 1 + (1 - e) * 1.2; else if (an === 'spin') { ro = (1 - e) * -180; sc = 0.3 + 0.7 * e; } else if (an === 'bounce') { const u = Math.min(1, at / (l.inD ? d : Math.min(0.9, (l.end - l.start) / 2))); dy = -Math.abs(Math.cos(u * Math.PI * 2.5)) * (1 - u) ** 2 * 0.25 * H; }
      if (q > 0) { if (leave === 'rise') dy -= q * 0.06 * H; else if (leave === 'pop') sc *= 1 - 0.6 * q; else if (leave === 'slide') dx += q * 0.5 * W; else if (leave === 'zoom') sc *= 1 + q * 1.2; else if (leave === 'spin') { ro += q * 180; sc *= 1 - 0.7 * q; } else if (leave === 'bounce') dy += q * 0.35 * H; }
      const b = at * (l.pace || 1); if (l.loop === 'pulse') sc *= 1 + 0.06 * Math.sin(b * 6); else if (l.loop === 'float') dy += Math.sin(b * 2.4) * 0.012 * H; else if (l.loop === 'swing') ro += Math.sin(b * 3.2) * 6; else if (l.loop === 'shake') { dx += Math.sin(b * 47) * 0.004 * W; dy += Math.cos(b * 39) * 0.003 * H; }
    }
    const s = l.size * Math.min(W, H); x.save(); x.globalAlpha = Math.max(0, op); x.globalCompositeOperation = l.blend || 'source-over'; x.translate(l.x * W + dx, l.y * H + dy); x.rotate((l.rot + ro) * Math.PI / 180); x.scale(sc, sc);
    if (l.kind === 'pic' || l.kind === 'clip') { const g = l.kind === 'pic' ? pic(l.asset) : get?.(l) || null; if (g && mediaSize(g)[0]) drawMedia(x, l, g, ...layerSize(l, W, H)); else if (l.kind === 'pic' && l.asset) void loadPic(l.asset).catch(() => {}); }
    else if (l.shape === 'blur') drawHide(x, l, ...layerSize(l, W, H), l.x * W + dx, l.y * H + dy);
    else if (l.kind === 'shape') {
      x.fillStyle = x.strokeStyle = l.color; x.lineWidth = Math.max(2, s * 0.06); x.lineCap = x.lineJoin = 'round'; const r = s / 2;
      if (l.shape === 'line' || l.shape === 'arrow') { x.beginPath(); x.moveTo(-r, 0); x.lineTo(r, 0); if (l.shape === 'arrow') { x.moveTo(r * 0.5, -r * 0.45); x.lineTo(r, 0); x.lineTo(r * 0.5, r * 0.45); } x.stroke(); }
      else if (l.shape === 'ring') { x.beginPath(); x.arc(0, 0, r - x.lineWidth / 2, 0, 7); x.stroke(); } else { path(x, l.shape!, s); x.fill(); }
    } else drawText(x, l, s, W, H, at, go); x.restore();
  }
}
export function drawInk(x: CanvasRenderingContext2D, ink: Ink[], W: number, H: number) {
  if (!ink.length) return; const c = mk(W, H), k = ctx(c), S = Math.min(W, H); k.lineCap = k.lineJoin = 'round';
  for (const s of ink) { k.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over'; k.strokeStyle = s.color; k.lineWidth = s.size * S; k.beginPath(); k.moveTo(s.pts[0] * W, s.pts[1] * H); if (s.pts.length === 2) k.lineTo(s.pts[0] * W + 0.01, s.pts[1] * H);
    for (let i = 2; i < s.pts.length; i += 2) k.lineTo(s.pts[i] * W, s.pts[i + 1] * H); k.stroke(); } x.drawImage(c, 0, 0);
}
/** Topmost layer under a point, using its rotated box with a finger-sized minimum. */
/** Holds a dragged thing to the middle of the picture, or in line with another one. lines = where to draw the guides. */
export interface Lines { x?: number; y?: number }
export function snap(x: number, y: number, others: { x: number; y: number }[], near: [number, number] = [0.012, 0.012]): { x: number; y: number; lines: Lines } { const to = (v: number, all: number[], n: number) => all.map((q) => ({ q, d: Math.abs(q - v) })).filter((q) => q.d < n).sort((a, b) => a.d - b.d)[0]?.q, a = to(x, [0.5, ...others.map((o) => o.x)], near[0]), b = to(y, [0.5, ...others.map((o) => o.y)], near[1]); return { x: a ?? x, y: b ?? y, lines: { ...(a !== undefined && { x: a }), ...(b !== undefined && { y: b }) } }; }
export function hitLayer(layers: Layer[], px: number, py: number, W: number, H: number, minPx: number, t?: number): Layer | null {
  for (let i = layers.length - 1; i >= 0; i--) { const l = t === undefined ? layers[i] : layerAt(layers[i], t); if (t !== undefined && l.start !== undefined && (t < l.start || t >= l.end!)) continue; const [w, h] = layerSize(l, W, H), dx = px * W - l.x * W, dy = py * H - l.y * H, a = -l.rot * Math.PI / 180;
    if (Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= Math.max(w, minPx) / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= Math.max(h, minPx) / 2) return l; } return null;
}
/** Files a set of layers needs, for saving and preloading. */
export const layerAssets = (ls: Layer[]) => ls.flatMap((l) => [l.asset, lutId(l.look?.filter?.id)]).filter((a): a is string => !!a); const lutId = (f?: string) => (f?.startsWith('lut:') ? f.slice(4) : undefined);
