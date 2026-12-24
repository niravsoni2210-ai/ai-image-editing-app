import { create } from 'zustand'; import { persist } from 'zustand/middleware'; import type { Quality } from './engine/ai'; import { getKey, setKey } from './native';
const month = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}`; };
interface St { model: string; quality: Quality; count: number; cap: number; spend: number; month: string; consent: boolean; format: 'jpeg' | 'png' | 'webp'; jpegQ: number; set: (p: Partial<St>) => void; charge: (usd: number) => void }
export const useSettings = create<St>()(persist((set, get) => ({ model: 'gemini-nano-banana-2.1', quality: '1K', count: 3, cap: 10, spend: 0, month: month(), consent: false, format: 'jpeg', jpegQ: 95, set: (p) => set(p),
  charge: (usd) => { const s = get(); set({ month: month(), spend: (s.month === month() ? s.spend : 0) + usd }); } }), { name: 'settings', partialize: ({ set: _s, charge: _c, ...r }) => r }));
export const spent = () => { const s = useSettings.getState(); return s.month === month() ? s.spend : 0; };
export const overCap = (usd: number) => { const s = useSettings.getState(); return s.cap > 0 && spent() + usd > s.cap + 1e-9; };
export const useKey = create<{ key: string; ready: boolean; load: () => Promise<void>; save: (k: string) => Promise<void> }>((set) => ({ key: '', ready: false, load: async () => { let key = ''; try { key = await getKey(); } catch { /* unreadable after a restore: ask again */ } set({ key, ready: true }); }, save: async (k) => { await setKey(k); set({ key: k }); } }));
