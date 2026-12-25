/** Keyframes: values pinned at moments in time, moving smoothly in between. Keys close together, as when following an object, join in straight lines. */
export type Key<P> = { t: number; lin?: boolean } & P; export const NEAR = 0.06;
export interface Place { x: number; y: number; size: number; rot: number; opacity: number } export interface Cam { zoom: number; px: number; py: number }
export function valueAt<P extends object>(keys: Key<P>[], t: number): P {
  const strip = ({ t: _t, lin: _l, ...p }: Key<P>) => p as unknown as P; if (t <= keys[0].t) return strip(keys[0]); const i = keys.findIndex((k) => k.t > t); if (i < 0) return strip(keys[keys.length - 1]);
  const a = keys[i - 1] as unknown as Record<string, number>, b = keys[i] as unknown as Record<string, number>, u = (t - a.t) / Math.max(1e-6, b.t - a.t), e = b.t - a.t < 0.3 || a.lin ? u : u * u * (3 - 2 * u), o: Record<string, number> = {}; for (const k in a) if (k !== 't' && k !== 'lin') o[k] = a[k] + ((b[k] ?? a[k]) - a[k]) * e; return o as P;
}
export const keyNear = <P>(keys: Key<P>[] | undefined, t: number) => keys?.find((k) => Math.abs(k.t - t) <= NEAR);
export function putKey<P extends object>(keys: Key<P>[] | undefined, t: number, v: P): Key<P>[] { const near = keyNear(keys, t); return [...(keys || []).filter((k) => k !== near), { ...v, t: near ? near.t : t }].sort((a, b) => a.t - b.t); }
