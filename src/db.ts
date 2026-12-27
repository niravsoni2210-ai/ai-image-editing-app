import { DBSchema, openDB } from 'idb'; import { libraryAssets } from './settings';
import type { PhotoDoc } from './engine/photo'; import type { VideoDoc } from './engine/video'; import type { Draft } from './engine/story';
export interface Project { id: string; kind: 'photo' | 'video' | 'story'; name: string; created: number; updated: number; thumb?: Blob; photo?: PhotoDoc; video?: VideoDoc; draft?: Draft; assets: string[]; versions?: Version[] }
/** A state of a project that was kept on purpose. */
export interface Version { id: string; name: string; at: number; photo?: PhotoDoc; video?: VideoDoc; assets: string[] } export const VERSIONS_MAX = 20;
interface S extends DBSchema { projects: { key: string; value: Project; indexes: { updated: number } }; assets: { key: string; value: { id: string; blob: Blob; name: string; at: number } } }
const db = openDB<S>('edit-studio', 1, { upgrade(d) { d.createObjectStore('projects', { keyPath: 'id' }).createIndex('updated', 'updated'); d.createObjectStore('assets', { keyPath: 'id' }); } });
export const putAsset = async (blob: Blob, name = '') => { const id = crypto.randomUUID(); try { await (await db).put('assets', { id, blob, name, at: Date.now() }); } catch (e) { if ((e as Error).name === 'QuotaExceededError') throw new Error('The phone is out of storage space. Free some space and try again.'); throw e; } return id; };
export const getAsset = async (id: string) => { const a = await (await db).get('assets', id); if (!a) throw new Error('A file used by this project is missing.'); return a.blob; };
/** For restoring a backup: files keep their names, so projects still find them. */
export const hasAsset = async (id: string) => !!(await (await db).getKey('assets', id)); export const putAssetAs = async (id: string, blob: Blob, name: string) => { try { await (await db).put('assets', { id, blob, name, at: Date.now() }); } catch (e) { if ((e as Error).name === 'QuotaExceededError') throw new Error('The phone is out of storage space. Free some space and try again.'); throw e; } };
export const dropAsset = async (id: string) => (await db).delete('assets', id);
export const saveProject = async (p: Project) => { await (await db).put('projects', p); };
/** Changes a stored project in one step, so two changes at the same time cannot undo each other. The files of kept versions stay in its list. */
export async function changeProject(id: string, f: (p: Project) => Project) { const tx = (await db).transaction('projects', 'readwrite'), p = await tx.store.get(id); if (p) { const n = f(p); await tx.store.put({ ...n, assets: [...new Set([...n.assets, ...(n.versions || []).flatMap((v) => v.assets)])] }); } await tx.done; }
export const getProject = async (id: string) => (await db).get('projects', id);
export const listProjects = async () => (await (await db).getAllFromIndex('projects', 'updated')).reverse();
export async function deleteProject(id: string) { const d = await db; await d.delete('projects', id); await sweep(); }
export async function duplicateProject(id: string) { const p = await getProject(id); if (!p) return; const n = Date.now(); await saveProject({ ...structuredClone(p), id: crypto.randomUUID(), name: p.name + ' copy', created: n, updated: n }); }
/** What was heard in a long video was paid for, so it is kept for 30 days, also when the app closes. */
const HEARD = 'heard:', MONTH = 30 * 864e5;
export const keepHeard = async (id: string, h: unknown) => { await (await db).put('assets', { id: HEARD + id, blob: new Blob([JSON.stringify(h)]), name: 'heard', at: Date.now() }); };
export const loadHeard = async (id: string): Promise<unknown> => { const a = await (await db).get('assets', HEARD + id); return a && JSON.parse(await a.blob.text()); };
/** Camera takes that are not in a project yet. They survive the app being closed. */
export interface KeptTake { id: string; name: string; type: string; sec: number }
export const keptTakes = (): KeptTake[] => { try { const t = JSON.parse(localStorage.getItem('takes') || '[]'); return Array.isArray(t) ? t : []; } catch { return []; } }; export const setKeptTakes = (t: KeptTake[]) => localStorage.setItem('takes', JSON.stringify(t));
/** Saves one version at a time, in order. Nothing counts as saved until it has really been written, so a failed save is tried again. */
export function saveQueue<T>(first: T, write: (d: T) => Promise<void>) { let saved = first, run: Promise<void> = Promise.resolve(); return (d: T, force = false) => (run = run.catch(() => {}).then(async () => { if (d === saved && !force) return; await write(d); saved = d; })); }
/** Removes files no project refers to (undone AI edits, deleted projects). New files are skipped: their project may still be saving. */
export async function sweep() { const d = await db, used = new Set([...(await d.getAll('projects')).flatMap((p) => p.assets), ...libraryAssets(), ...keptTakes().map((t) => t.id)]); for (const k of await d.getAllKeys('assets')) if (!used.has(k)) { const a = await d.get('assets', k); if (a && Date.now() - a.at > (k.startsWith(HEARD) ? MONTH : 600000)) await d.delete('assets', k); } }
