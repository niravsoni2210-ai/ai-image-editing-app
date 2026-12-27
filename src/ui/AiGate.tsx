import { useState } from 'react'; import { ClipboardPaste } from 'lucide-react'; import { create } from 'zustand'; import { Sheet, toast, useApp } from './common'; import { overCap, useKey, useSettings } from '../settings'; import { AiError, checkKey, SCRIPT_MODEL } from '../engine/ai'; import { pasteText } from '../native';
const g = create<{ ask: null | { done: (ok: boolean) => void } }>(() => ({ ask: null }));
/** Asks once for the Google key and for consent. After that nothing asks again. */
export const connectAi = () => new Promise<boolean>((done) => g.setState({ ask: { done } }));
/** Checks key, spending limit and one-time consent before anything leaves the phone. */
export async function aiReady(usd: number): Promise<boolean> {
  if (overCap(usd)) { toast(`This would pass your monthly AI limit of $${useSettings.getState().cap}. Change it in Settings.`, { bad: true, action: { label: 'Settings', run: () => useApp.getState().go({ p: 'settings' }) } }); return false; }
  return (useKey.getState().key && useSettings.getState().consent) || connectAi();
}
const looksRight = (k: string) => k.length >= 20 && !/\s/.test(k);
export function AiGate() { const ask = g((s) => s.ask); return ask && <Connect end={(ok) => { g.setState({ ask: null }); ask.done(ok); }} />; }
function Connect({ end }: { end: (ok: boolean) => void }) {
  const key = useKey(), [v, setV] = useState(''), [busy, setBusy] = useState(false), [bad, setBad] = useState(''), k = v.trim();
  const paste = async () => { try { const t = (await pasteText()).trim(); if (looksRight(t)) { setV(t); setBad(''); return; } } catch { /* not allowed, or nothing copied */ } setBad('No key was copied. Copy it first, then tap Paste.'); };
  const go = async () => { setBusy(true); setBad(''); try { if (!key.key) { try { await checkKey(k, SCRIPT_MODEL); } catch (e) { if (e instanceof AiError && [400, 401, 403].includes(e.status)) { setBad('Google did not accept this key. Copy the whole key and try again.'); setBusy(false); return; } } await key.save(k); } useSettings.getState().set({ consent: true }); end(true); } catch { toast('The key could not be stored securely on this phone.', { bad: true }); setBusy(false); } };
  return <Sheet title={key.key ? 'Before you use AI' : 'Connect Google AI'} onClose={() => end(false)}>
    {!key.key && <><p>You do this once. After that, AI just works.</p><label className="field">Google AI key<span className="row"><input className="inp" type="password" autoComplete="off" value={v} onChange={(e) => { setV(e.target.value); setBad(''); }} placeholder="Paste your key" /><button className="btn" onClick={() => void paste()}><ClipboardPaste size={18} />Paste</button></span></label>{bad && <p className="note err" role="alert">{bad}</p>}<p className="note">Stored encrypted on this phone. Find or make your key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com</a>, with billing on.</p></>}
    <p className="note">AI sends Google only what it needs: the photo or clip you are changing, the sound for captions or Speak, and your words. Google charges your own account for each use. Everything else stays on your phone.</p>
    <button className="btn hot wide" disabled={busy || (!key.key && !looksRight(k))} onClick={() => void go()}>{busy ? 'Checking…' : 'Agree and continue'}</button><button className="btn ghost wide" onClick={() => end(false)}>Not now</button></Sheet>;
}
