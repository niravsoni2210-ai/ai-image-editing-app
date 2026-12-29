import { create } from 'zustand'; import { persist } from 'zustand/middleware'; import { ACCOUNT, meter, type Quality } from './engine/ai'; import { hasCloud, ready, useMe } from './cloud'; import type { Adjust } from './engine/params'; import type { Actor } from './engine/video'; import type { Own } from './engine/templates'; import type { Kit } from './engine/kits'; import { getKey, setKey } from './native';
const month = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}`; };
/** Things kept for every project: saved looks, imported colour tables and fonts, and brand colours with a logo. */
export interface SavedLook { id: string; name: string; adjust: Adjust; filter: { id: string; amount: number } } export interface Library { looks: SavedLook[]; luts: { id: string; name: string }[]; fonts: { id: string; name: string; asset: string }[]; brand: { colors: string[]; logo?: { asset: string; w: number; h: number } }; cast: Actor[]; templates: Own[]; kits: Kit[] }
interface St extends Library { theme: 'auto' | 'light' | 'dark'; model: string; quality: Quality; count: number; cap: number; spend: number; month: string; consent: boolean; format: 'jpeg' | 'png' | 'webp'; jpegQ: number; set: (p: Partial<St>) => void; charge: (usd: number) => void }
export const useSettings = create<St>()(persist((set, get) => ({ theme: 'auto', model: 'gemini-nano-banana-2.1', quality: '1K', count: 3, cap: 10, spend: 0, month: month(), consent: false, format: 'jpeg', jpegQ: 95, looks: [], luts: [], fonts: [], brand: { colors: [] }, cast: [], templates: [], kits: [], set: (p) => set(p),
  charge: (usd) => { if (aiKey() === ACCOUNT) return; const s = get(); set({ month: month(), spend: (s.month === month() ? s.spend : 0) + usd }); } }), { name: 'settings', partialize: ({ set: _s, charge: _c, ...r }) => r }));
export const spent = () => { const s = useSettings.getState(); return s.month === month() ? s.spend : 0; };
/** Whether something costs more than what is left: credits when signed in, or else the monthly limit. */
export const overCap = (usd: number) => { if (aiKey() === ACCOUNT) return Math.ceil(usd * 1e5 - 1e-6) > (useMe.getState().me?.units ?? 0); const s = useSettings.getState(); return s.cap > 0 && spent() + usd > s.cap + 1e-9; };
export const useKey = create<{ key: string; ready: boolean; load: () => Promise<void>; save: (k: string) => Promise<void> }>((set) => ({ key: '', ready: false, load: async () => { let key = ''; try { key = await getKey(); } catch { /* unreadable after a restore: ask again */ } set({ key, ready: true }); }, save: async (k) => { await setKey(k); set({ key: k }); } }));
/** What AI requests go out with: the account when signed in, or else the person's own Google key. */
export const aiKey = () => (ready() ? ACCOUNT : useKey.getState().key);
/** Prices are shown in credits wherever somebody signs in, and in dollars with an own key. 1 credit is 1 US cent of AI, kept in thousandths. */
export const inCredits = () => hasCloud && (ready() || !useKey.getState().key); export const credits = (units: number) => Math.floor(units / 1000).toLocaleString();
export const money = (usd: number) => { if (!inCredits()) return '$' + Math.max(0.01, usd).toFixed(2); const n = Math.max(1, Math.ceil(usd * 100 - 1e-6)); return `${n} credit${n === 1 ? '' : 's'}`; };
/** Said when there is not enough left. */
export const tooDear = () => (aiKey() === ACCOUNT ? 'You do not have enough credits for this.' : `This would pass your monthly AI limit of $${useSettings.getState().cap}.`);
const useNet = create(() => ({ on: navigator.onLine })); for (const e of ['online', 'offline']) globalThis.addEventListener?.(e, () => useNet.setState({ on: navigator.onLine }));
/** Whether AI can work at all right now: there is a key and a connection. Screens open on something that works either way. */
export const aiOn = () => !!aiKey() && useNet.getState().on;
export const useAi = () => { const own = useKey((s) => !!s.key), key = useMe((s) => ready(s)) || own, on = useNet((s) => s.on); return { on: key && on, offline: !on }; };
/** Files the library uses. They stay even when no project refers to them. */
export const libraryAssets = () => { const s = useSettings.getState(); return [...s.luts.map((l) => l.id), ...s.fonts.map((f) => f.asset), ...(s.brand.logo ? [s.brand.logo.asset] : []), ...s.cast.flatMap((a) => (a.pic ? [a.pic.asset] : [])), ...s.templates.flatMap((t) => t.assets), ...s.kits.flatMap((k) => (k.music ? [k.music.asset] : []))]; };
meter.charge = (usd) => useSettings.getState().charge(usd);
