// Edit Studio's server. It knows who is asking, keeps the Google key, counts credits and passes AI requests on. Photos, videos and words are never stored or logged here.
import { onRequest } from 'firebase-functions/https'; import { defineSecret, defineString } from 'firebase-functions/params'; import { initializeApp } from 'firebase-admin/app'; import { getAuth } from 'firebase-admin/auth'; import { Readable } from 'node:stream'; import { pipeline } from 'node:stream/promises';
import { billed, media, plan, Refused } from './price.js'; import * as money from './money.js';
initializeApp(); const KEY = defineSecret('GEMINI_KEY'), OWNER = defineString('OWNER_EMAIL', { description: 'The email address that may open the Owner page in the app' });
const local = process.env.FUNCTIONS_EMULATOR === 'true', GOOGLE = (local && process.env.UPSTREAM) || 'https://generativelanguage.googleapis.com', head = () => ({ 'x-goog-api-key': KEY.value() });
const ORIGINS = ['https://localhost', ...(local ? [/^http:\/\/localhost:\d+$/] : [])];
async function who(req) { const t = /^Bearer (.+)$/.exec(req.get('authorization') || '')?.[1]; let d; try { d = await getAuth().verifyIdToken(t || ''); } catch { throw new Refused('Please sign in again.', 401, 'account'); } const mail = d.email && d.email_verified ? d.email.toLowerCase() : ''; return { uid: d.uid, email: d.email || '', phone: d.phone_number || '', proven: !!mail || !!d.phone_number, owner: !!mail && d.firebase?.sign_in_provider === 'google.com' && mail === OWNER.value().toLowerCase().trim(), ids: [mail && money.plain(mail), d.phone_number].filter(Boolean) }; }
const proven = (me) => { if (!me.proven) throw new Refused('Please confirm your email address first.', 403, 'verify'); };
/** Trouble with the owner's own Google account is not the person's fault, and its details are not for them. */
const outside = (status, m) => { if (status === 401 || status === 402 || status === 403 || /api key|spend(ing)? cap|credits? (are|is) depleted/i.test(m)) { console.error('Google refused the key', status, m.replaceAll(KEY.value(), '…').slice(0, 200)); return new Refused('AI is not available right now. Please try again later. You were not charged.', 503, 'down'); } return null; };
async function ask(me, req, res) {
  proven(me); const p = plan(req.body); if (p.file && !await money.owns(me.uid, money.fileId(p.file))) throw new Refused('This clip is not available any more. Please send it again.', 404, 'file');
  if (p.file) { const f = await fetch(`${GOOGLE}/v1beta/files/${money.fileId(p.file)}`, { headers: head() }).then((x) => x.json()).catch(() => null), sec = parseFloat(f?.videoMetadata?.videoDuration); if (!(sec > 0)) throw new Refused('This clip could not be read. Please send it again.'); if (sec > 11) throw new Refused('This clip is too long. Choose up to 10 seconds.'); }
  const { job } = await money.hold(me.uid, p.what, p.hold, p.most, me.owner); let r, j; const a = new AbortController(); let gone = false; res.on('close', () => { if (!res.writableEnded) { gone = true; a.abort(); } });
  try { r = await fetch(`${GOOGLE}/v1beta/interactions`, { method: 'POST', headers: { ...head(), 'Content-Type': 'application/json' }, body: JSON.stringify(p.body), signal: a.signal }); j = await r.json().catch((e) => { if (r.ok) throw e; return null; }); }
  // Stopped by the person: Google may still charge for it, and so the credits stay used. A failure on this side is free.
  catch { await money.settle(me.uid, job, gone ? p.hold : 0, p.hold); if (gone) return; throw new Refused('The AI service could not be reached. You were not charged. Please try again.', 502, 'google'); }
  if (!r.ok) { const left = await money.settle(me.uid, job, 0, 0), m = (Array.isArray(j) ? j[0] : j)?.error?.message || ''; const bad = outside(r.status, m); if (bad) throw bad; res.set('x-units', String(left)); return res.status(r.status).json({ error: { message: m } }); }
  const v = media(j, 'video'); if (v?.uri) await money.own(me.uid, money.fileId(v.uri)); const left = await money.settle(me.uid, job, p.real(j), billed(j)); res.set('x-units', String(left));
  // Google insists on keeping requests for clips. It is told to delete this one now; the clip itself stays until it is fetched.
  if (j?.id) { await fetch(`${GOOGLE}/v1beta/interactions/${encodeURIComponent(j.id)}`, { method: 'DELETE', headers: head(), signal: AbortSignal.timeout(10000) }).then((x) => { if (!x.ok) console.error('A stored request was not deleted', x.status); }).catch(() => console.error('A stored request was not deleted')); delete j.id; }
  return res.json(j);
}
async function upload(me, req, res) {
  proven(me); const type = req.get('content-type') || ''; if (!/^multipart\/related; ?boundary=/.test(type) || !req.rawBody?.length) throw new Refused('This is not a clip.'); if (req.rawBody.length > 30e6) throw new Refused('This clip is too large. Choose a shorter part.', 413); await money.mayUpload(me.uid);
  const r = await fetch(`${GOOGLE}/upload/v1beta/files`, { method: 'POST', headers: { ...head(), 'X-Goog-Upload-Protocol': 'multipart', 'Content-Type': type }, body: req.rawBody }), j = await r.json().catch(() => null), m = j?.error?.message || ''; if (!r.ok) throw outside(r.status, m) || new Refused(m || 'The clip was not accepted.', r.status); const id = money.fileId(j?.file?.name || j?.file?.uri); if (id) await money.own(me.uid, id); return res.json(j);
}
async function files(me, id, get, req, res) {
  if (!await money.owns(me.uid, id)) throw new Refused('This clip is not available any more.', 404, 'file'); if (get && req.method === 'GET') await money.fetched(me.uid, id); if (req.method === 'DELETE') { await fetch(`${GOOGLE}/v1beta/files/${id}`, { method: 'DELETE', headers: head() }); await money.drop(id); return res.json({}); }
  const r = await fetch(`${GOOGLE}/v1beta/files/${id}${get ? ':download?alt=media' : ''}`, { headers: head() }); if (!r.ok) { const m = (await r.json().catch(() => null))?.error?.message || ''; throw outside(r.status, m) || new Refused(m || 'The clip could not be fetched.', r.status); }
  if (!get) return res.json(await r.json()); res.set('Content-Type', 'video/mp4'); await pipeline(Readable.fromWeb(r.body), res);
}
async function account(me) {
  if (!me.proven) return { units: 0, verified: false, terms: false, owner: false, past: [] }; try { await getAuth().getUser(me.uid); } catch { throw new Refused('This account does not exist any more.', 401, 'account'); }
  await money.open(me.uid, me.ids); await money.tidy(me.uid); const m = (await money.db().doc(`users/${me.uid}`).get()).data(); return { units: m.units, verified: true, terms: m.terms === money.TERMS, owner: me.owner, past: await money.past(me.uid) };
}
async function owner(me, path, req) {
  if (!me.owner) throw new Refused('Not found.', 404); if (req.method === 'POST' && path === '/owner/credits') { const to = String(req.body?.to || '').trim(), n = Number(req.body?.credits); if (!to || !Number.isFinite(n) || !n || Math.abs(n) > 100000) throw new Refused('Enter an email address or phone number, and how many credits.'); let u; try { u = to.includes('@') ? await getAuth().getUserByEmail(to) : await getAuth().getUserByPhoneNumber(to.replace(/[\s-]/g, '')); } catch { throw new Refused('Nobody has signed up with that.', 404); } if (to.includes('@') && !u.emailVerified) throw new Refused('This person has not confirmed that address yet.'); return { units: await money.give(u.uid, n) }; }
  if (req.method === 'POST') { const b = req.body || {}, p = {}; if (typeof b.paused === 'boolean') p.paused = b.paused; if (b.dailyUsd >= 0 && b.dailyUsd <= 1000) p.dailyUsd = Number(b.dailyUsd); if (b.startCredits >= 0 && b.startCredits <= 1000) p.startCredits = Math.round(b.startCredits); await money.change(p); } return { ...(await money.settings()), today: await money.today() };
}
export const api = onRequest({ region: 'asia-south1', secrets: [KEY], cors: ORIGINS, invoker: 'private', timeoutSeconds: 900, memory: '1GiB', concurrency: 10, maxInstances: 10 }, async (req, res) => {
  res.set('Access-Control-Expose-Headers', 'x-units').set('Cache-Control', 'no-store'); const path = req.path.replace(/\/+$/, ''), post = req.method === 'POST';
  try {
    const me = await who(req), f = /^\/ai\/v1beta\/files\/([\w-]+)(:download)?$/.exec(path);
    if (post && path === '/ai/v1beta/interactions') return void await ask(me, req, res); if (post && path === '/ai/upload/v1beta/files') return void await upload(me, req, res); if (f && ['GET', 'DELETE'].includes(req.method)) return void await files(me, f[1], !!f[2], req, res);
    if (path === '/me' && req.method === 'GET') return void res.json(await account(me)); if (path === '/me/terms' && post) { proven(me); await account(me); await money.accept(me.uid); return void res.json(await account(me)); } if (path === '/me/delete' && post) { await money.erase(me.uid); await getAuth().deleteUser(me.uid).catch((e) => { if (e.code !== 'auth/user-not-found') throw e; }); return void res.json({}); }
    if (path === '/owner' || path === '/owner/credits') return void res.json(await owner(me, path, req)); throw new Refused('Not found.', 404);
  } catch (e) { if (res.headersSent) { res.destroy(); return; } if (e instanceof Refused) { res.status(e.status).json({ error: { message: e.message, code: e.code, app: true } }); return; } console.error('Failed', path, e?.message); res.status(500).json({ error: { message: 'Something went wrong on our side. Please try again.', app: true } }); }
});
