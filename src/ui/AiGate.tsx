import { useState } from 'react'; import { create } from 'zustand'; import { Sheet, toast, useApp } from './common'; import { overCap, useKey, useSettings } from '../settings';
const g = create<{ ask: null | { usd: number; done: (ok: boolean) => void } }>(() => ({ ask: null }));
/** Checks key, spending limit and one-time consent before anything leaves the phone. */
export async function aiReady(usd: number): Promise<boolean> {
  if (overCap(usd)) { toast(`This would pass your monthly AI limit of $${useSettings.getState().cap}. Change it in Settings.`, { bad: true, action: { label: 'Settings', run: () => useApp.getState().go({ p: 'settings' }) } }); return false; }
  if (useKey.getState().key && useSettings.getState().consent) return true; return new Promise((done) => g.setState({ ask: { usd, done } }));
}
export function AiGate() {
  const ask = g((s) => s.ask), key = useKey(), [v, setV] = useState(''); if (!ask) return null; const end = (ok: boolean) => { g.setState({ ask: null }); ask.done(ok); };
  return <Sheet title="Before you use AI" onClose={() => end(false)}><p>AI edits send your photo, or the part being edited, and your instruction to Google’s Gemini service. Captions send the sound of your clips, Speak sends what you say, changing a clip with words sends the pictures of that part, and videos made from an idea send the idea and script. Google charges your own account for each one. Everything else in this app stays on your phone.</p>
    {!key.key && <label className="field">Google AI Studio API key<input className="inp" type="password" autoComplete="off" value={v} onChange={(e) => setV(e.target.value)} placeholder="Paste your key" /><span className="note">Create one at aistudio.google.com with billing on. It is stored encrypted on this phone.</span></label>}
    <button className="btn hot wide" disabled={!key.key && v.trim().length < 20} onClick={async () => { try { if (!key.key) await key.save(v.trim()); useSettings.getState().set({ consent: true }); end(true); } catch { toast('The key could not be stored securely on this phone.', { bad: true }); } }}>Agree and continue</button><button className="btn ghost wide" onClick={() => end(false)}>Not now</button></Sheet>;
}
