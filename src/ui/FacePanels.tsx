import { useEffect, useState } from 'react'; import { Face, LOOKS, noShape, Part, PARTS, Shape } from '../engine/face'; import type { Local } from '../engine/photo'; import { Busy, Slider } from './common';
export type Faces = Face[] | 'look' | 'none' | 'bad';
const Missing = ({ faces, again }: { faces: Faces; again: () => void }) => (faces === 'look' ? <Busy text="Finding the face…" /> : faces === 'none' ? <p className="note">No clear face was found in this photo. It works best on faces that look towards the camera.</p> : <><p className="note">The face finder could not start.</p><button className="btn" onClick={again}>Try again</button></>);
/** Make-up that finds lips, cheeks and eyes by itself. */
export function MakeupPanel({ faces, again, locals, onSet }: { faces: Faces; again: () => void; locals: Local[]; onSet: (q: Partial<Record<Part, [number, string?]>>, tag: string, clear?: boolean) => void }) {
  if (!Array.isArray(faces)) return <Missing faces={faces} again={again} />; const now = (p: Part) => locals.find((l) => l.make?.part === p)?.make;
  return <><div className="scroll">{LOOKS.map(([n, l]) => <button key={n} className="chip" onClick={() => onSet(l as Partial<Record<Part, [number, string?]>>, '', true)}>{n}</button>)}<button className="chip" disabled={!locals.some((l) => l.make)} onClick={() => onSet({}, '', true)}>No make-up</button></div>
    {PARTS.map((p) => { const m = now(p.id); return <div className="stack" key={p.id} style={{ gap: 6 }}><Slider label={p.name} min={0} value={m?.v || 0} onChange={(v) => onSet({ [p.id]: [v] }, 'mk' + p.id)} />{p.colors && !!m && <div className="scroll">{p.colors.map((c) => <button key={c} className="sw" style={{ background: c }} aria-label={`${p.name} ${c}`} aria-pressed={m.color === c} onClick={() => onSet({ [p.id]: [m.v, c] }, '')} />)}</div>}</div>; })}</>;
}
const SHAPES: [keyof Shape, string][] = [['slim', 'Slim the face'], ['chin', 'Shorter chin'], ['eyes', 'Bigger eyes'], ['nose', 'Narrower nose'], ['lips', 'Fuller lips']];
/** Face shaping without brushing. Nothing is kept until Apply. */
export function ShapePanel({ faces, again, seed, onShape }: { faces: Faces; again: () => void; seed: string; onShape: (s: Shape) => void }) {
  const [s, set] = useState(noShape); useEffect(() => set(noShape()), [seed]); if (!Array.isArray(faces)) return <Missing faces={faces} again={again} />;
  return <>{SHAPES.map(([k, n]) => <Slider key={k} label={n} min={0} value={s[k]} onChange={(v) => { const q = { ...s, [k]: v }; set(q); onShape(q); }} />)}</>;
}
