import { Capacitor, registerPlugin } from '@capacitor/core'; import { toB64 } from './engine/canvas';
export interface SocialApp { id: string; name: string; icon: string }
interface Studio {
  begin(o: { name: string; mime: string }): Promise<{ id: string }>; chunk(o: { id: string; data: string }): Promise<void>; finish(o: { id: string }): Promise<{ uri: string }>; abort(o: { id: string }): Promise<void>;
  share(o: { uris: string[]; mime: string; app?: string; text?: string }): Promise<void>; apps(o: { ids: string[]; mime: string; many: boolean }): Promise<{ apps: SocialApp[] }>; setSecret(o: { name: string; value: string }): Promise<void>; getSecret(o: { name: string }): Promise<{ value: string }>; pasted(): Promise<{ text: string }>;
  remove(o: { uri: string }): Promise<void>; incoming(): Promise<{ path?: string; mime?: string }>; keepAwake(o: { on: boolean }): Promise<void>; restarted(): Promise<{ yes: boolean }>;
}
const N = registerPlugin<Studio>('Studio'); export const isNative = Capacitor.isNativePlatform();
export async function saveToGallery(b: Blob, name: string, onP?: (p: number) => void): Promise<string> {
  if (!isNative) { const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1e4); return u; }
  const { id } = await N.begin({ name, mime: b.type }); const S = 3 * 512 * 1024; // multiple of 3 so base64 chunks have no padding
  try { for (let i = 0; i < b.size; i += S) { await N.chunk({ id, data: await toB64(b.slice(i, i + S)) }); onP?.(Math.min(1, (i + S) / b.size)); } return (await N.finish({ id })).uri; } catch (e) { await N.abort({ id }).catch(() => {}); throw e; }
}
/** Which of these apps are on the phone and take this kind of file. */
export const socialApps = async (ids: string[], mime: string, many = false): Promise<SocialApp[]> => (isNative ? (await N.apps({ ids, mime, many })).apps : []);
/** Opens an app with files that are already in the gallery, or the phone's own list when no app is named. */
export const shareTo = (uris: string[], mime: string, text = '', app = '') => N.share({ uris, mime, text, app });
export async function shareSaved(uri: string, b: Blob, name: string) { if (isNative) return shareTo([uri], b.type); const f = new File([b], name, { type: b.type }); if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] }); else throw new Error('Sharing is not available in this browser.'); }
export const setKey = async (v: string) => { if (isNative) await N.setSecret({ name: 'gemini', value: v }); else sessionStorage.setItem('k', v); };
export const getKey = async () => (isNative ? (await N.getSecret({ name: 'gemini' })).value : sessionStorage.getItem('k') || '');
/** What was copied last. Read only when Paste is tapped. */
export const pasteText = async () => (isNative ? (await N.pasted()).text : navigator.clipboard.readText());
export const removeSaved = async (uri: string) => { if (isNative) await N.remove({ uri }); };
export async function secretRoundTrip() { const value = crypto.randomUUID(); await N.setSecret({ name: 'check', value }); const r = await N.getSecret({ name: 'check' }); await N.setSecret({ name: 'check', value: '' }); if (r.value !== value) throw new Error('The stored value did not come back the same.'); }
/** Whether the page stopped and was started again. True once. */
export const wasRestarted = async () => isNative && (await N.restarted()).yes;
export const keepAwake = (on: boolean) => { if (isNative) void N.keepAwake({ on }); };
export async function incoming(): Promise<File | null> { if (!isNative) return null; const r = await N.incoming(); if (!r.path) return null; const b = await (await fetch(Capacitor.convertFileSrc(r.path))).blob(); return new File([b], 'shared', { type: r.mime || b.type }); }
