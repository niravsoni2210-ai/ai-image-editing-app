import { create } from 'zustand'; import { persist } from 'zustand/middleware'; import { meter, type Quality } from './engine/ai'; import type { Adjust } from './engine/params'; import type { Actor } from './engine/video'; import type { Own } from './engine/templates'; import type { Kit } from './engine/kits'; import { getKey, setKey } from './native';
const month = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}`; };
/** Things kept for every project: saved looks, imported colour tables and fonts, and brand colours with a logo. */
export interface SavedLook { id: string; name: string; adjust: Adjust; filter: { id: string; amount: number } } export interface Library { looks: SavedLook[]; luts: { id: string; name: string }[]; fonts: { id: string; name: string; asset: string }[]; brand: { colors: string[]; logo?: { asset: string; w: number; h: number } }; cast: Actor[]; templates: Own[]; kits: Kit[] }
interface St extends Library { theme: 'auto' | 'light' | 'dark'; model: string; quality: Quality; count: number; cap: number; spend: number; month: string; consent: boolean; format: 'jpeg' | 'png' | 'webp'; jpegQ: number; set: (p: Partial<St>) => void; charge: (usd: number) => void }
export const useSettings = create<St>()(persist((set, get) => ({ theme: 'auto', model: 'gemini-nano-banana-2.1', quality: '1K', count: 3, cap: 10, spend: 0, month: month(), consent: false, format: 'jpeg', jpegQ: 95, looks: [], luts: [], fonts: [], brand: { colors: [] }, cast: [], templates: [], kits: [], set: (p) => set(p),
  charge: (usd) => { const s = get(); set({ month: month(), spend: (s.month === month() ? s.spend : 0) + usd }); } }), { name: 'settings', partialize: ({ set: _s, charge: _c, ...r }) => r }));
export const spent = () => { const s = useSettings.getState(); return s.month === month() ? s.spend : 0; };
export const overCap = (usd: number) => { const s = useSettings.getState(); return s.cap > 0 && spent() + usd > s.cap + 1e-9; };
export const useKey = create<{ key: string; ready: boolean; load: () => Promise<void>; save: (k: string) => Promise<void> }>((set) => ({ key: '', ready: false, load: async () => { let key = ''; try { key = await getKey(); } catch { /* unreadable after a restore: ask again */ } set({ key, ready: true }); }, save: async (k) => { await setKey(k); set({ key: k }); } }));
const useNet = create(() => ({ on: navigator.onLine })); for (const e of ['online', 'offline']) globalThis.addEventListener?.(e, () => useNet.setState({ on: navigator.onLine }));
/** Whether AI can work at all right now: there is a key and a connection. Screens open on something that works either way. */
export const aiOn = () => !!useKey.getState().key && useNet.getState().on;
export const useAi = () => { const key = useKey((s) => !!s.key), on = useNet((s) => s.on); return { on: key && on, offline: !on }; };
/** Files the library uses. They stay even when no project refers to them. */
export const libraryAssets = () => { const s = useSettings.getState(); return [...s.luts.map((l) => l.id), ...s.fonts.map((f) => f.asset), ...(s.brand.logo ? [s.brand.logo.asset] : []), ...s.cast.flatMap((a) => (a.pic ? [a.pic.asset] : [])), ...s.templates.flatMap((t) => t.assets), ...s.kits.flatMap((k) => (k.music ? [k.music.asset] : []))]; };
meter.charge = (usd) => useSettings.getState().charge(usd);
