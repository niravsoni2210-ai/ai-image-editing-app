import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react'; import { keyNear } from '../engine/keys'; import { IB } from './common';
/** Add, remove and step between keyframes. `at` and key times share one clock; onJump gets a time on it. */
export function KeyRow({ keys, at, onAdd, onRemove, onJump, onClear }: { keys?: { t: number }[]; at: number; onAdd: () => void; onRemove: (t: number) => void; onJump: (t: number) => void; onClear: () => void }) {
  const here = keyNear(keys, at), prev = keys?.filter((k) => k.t < at - 0.07).at(-1), next = keys?.find((k) => k.t > at + 0.07);
  return <><div className="row"><button className="chip" aria-pressed={!!here} onClick={() => (here ? onRemove(here.t) : onAdd())}><Diamond size={16} fill={here ? 'currentColor' : 'none'} />{here ? 'Remove keyframe' : 'Add keyframe'}</button>{!!keys?.length && <><IB label="Previous keyframe" disabled={!prev} onClick={() => onJump(prev!.t)}><ChevronLeft /></IB><IB label="Next keyframe" disabled={!next} onClick={() => onJump(next!.t)}><ChevronRight /></IB><span className="grow" /><button className="chip" onClick={onClear}>Clear all</button></>}</div>
    {(keys?.length || 0) < 2 && <p className="note">{keys?.length ? 'Now move the timeline and change the position or size. The app fills in the movement.' : 'Keyframes animate position and size between moments you choose.'}</p>}</>;
}
