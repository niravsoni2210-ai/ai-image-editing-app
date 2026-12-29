// Credits. Every change runs in a transaction, so two requests at once can never spend the same credit.
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'; import { createHmac, randomBytes } from 'node:crypto'; import { Refused, units } from './price.js';
export const db = () => getFirestore(); const user = (uid) => db().doc(`users/${uid}`), day = (at = Date.now()) => db().doc(`days/${new Date(at).toISOString().slice(0, 10)}`), config = () => db().doc('config/app');
export const TERMS = '2026-12-29', DEFAULTS = { paused: false, dailyUsd: 5, startCredits: 25, newPerDay: 20 }, STALE = 3600e3, OPEN_MAX = 12, FREE_TRIES = 15, SHARE = 0.6;
export const settings = async () => ({ ...DEFAULTS, ...(await config().get()).data() });
/** One mailbox is one person, however the address is written. */
export const plain = (email) => { let [a, b] = email.toLowerCase().trim().split('@'); if (b === 'googlemail.com') b = 'gmail.com'; a = a.split('+')[0]; if (b === 'gmail.com') a = a.replaceAll('.', ''); return `${a}@${b}`; };
/** The secret that turns an address or number into a mark that cannot be turned back. Made once. */
async function salt() { const r = db().doc('config/salt'); return db().runTransaction(async (t) => { const d = await t.get(r); if (d.exists) return d.data().v; const v = randomBytes(32).toString('hex'); t.set(r, { v }); return v; }); }
/** Opens the account the first time. The starting credits are given once per address or number, also after an account was deleted. */
export async function open(uid, ids) {
  const had = await user(uid).get(); if (had.exists) return had.data(); const s = await salt(), cfg = await settings(), marks = ids.map((i) => db().doc(`granted/${createHmac('sha256', s).update(i).digest('hex')}`));
  return db().runTransaction(async (t) => { const [me, now, ...ms] = await t.getAll(user(uid), day(), ...marks); if (me.exists) return me.data(); const fresh = !ms.some((m) => m.exists) && (now.data()?.fresh || 0) < cfg.newPerDay, d = { units: fresh ? cfg.startCredits * 1000 : 0, open: 0, made: Date.now() }; t.set(user(uid), d); if (fresh) t.set(day(), { fresh: FieldValue.increment(1) }, { merge: true }); if (fresh || ms.some((m) => m.exists)) for (const m of marks) t.set(m, { until: Timestamp.fromMillis(Date.now() + 365 * 864e5) }); if (d.units) t.set(user(uid).collection('jobs').doc(), { what: 'Welcome credits', units: -d.units, state: 'done', at: Date.now() }); return d; });
}
/** Sets the credits for a request aside before Google is asked: the most it can cost, or all there is. The rest comes back afterwards.
 * People who only have welcome credits share a part of the day's limit, so that strangers can never use up everything. */
export async function hold(uid, what, usd, most = usd, known = false) {
  const job = user(uid).collection('jobs').doc(), today = day(), stamp = today.id;
  return db().runTransaction(async (t) => {
    const [me, c, d] = await t.getAll(user(uid), config(), today), cfg = { ...DEFAULTS, ...c.data() }, m = me.data(); if (!m) throw new Refused('Sign in again.', 401, 'account'); if (m.terms !== TERMS) throw new Refused('Please accept the terms first.', 403, 'terms');
    if (cfg.paused) throw new Refused('AI is switched off for a while. Everything else in the app keeps working.', 503, 'paused'); if (m.units < units(usd)) throw new Refused('You do not have enough credits for this.', 402, 'credits'); if (m.open >= OPEN_MAX) throw new Refused('Too many AI jobs at once. Wait for one to finish.', 409, 'many');
    if (m.free?.d === stamp && m.free.n >= FREE_TRIES) throw new Refused('Too many requests without a result today. Please try again tomorrow.', 429, 'free');
    const n = Math.min(m.units, units(most)); if ((d.data()?.usd || 0) + most > cfg.dailyUsd * (known || m.given ? 1 : SHARE)) throw new Refused('AI has reached its limit for today. Please try again tomorrow.', 503, 'today');
    t.update(user(uid), { units: FieldValue.increment(-n), open: FieldValue.increment(1) }); t.set(job, { what, units: n, usd: most, state: 'open', at: Date.now() }); t.set(today, { usd: FieldValue.increment(most), n: FieldValue.increment(1) }, { merge: true }); return { job, left: m.units - n };
  });
}
/** Settles a request: gives back what was not used, or all of it when nothing was made. google = what Google bills for it, which can be more than nothing even then. Does nothing the second time. */
export async function settle(uid, job, usd, google = usd) {
  return db().runTransaction(async (t) => { const [me, j] = await t.getAll(user(uid), job), q = j.data(); if (!me.exists || q?.state !== 'open') return me.data()?.units ?? 0; const n = units(usd), today = day().id; t.update(user(uid), { units: FieldValue.increment(q.units - n), open: Math.max(0, (me.data().open || 0) - 1), ...(!usd && google && { free: { d: today, n: me.data().free?.d === today ? me.data().free.n + 1 : 1 } }) }); t.update(job, { state: usd ? 'done' : 'back', units: n, usd }); t.set(day(q.at), { usd: FieldValue.increment(Math.max(usd, google) - q.usd) }, { merge: true }); return me.data().units + q.units - n; });
}
/** A request whose server stopped half-way would keep its credits for ever. They go back after an hour. */
export async function tidy(uid) { const old = (await user(uid).collection('jobs').where('state', '==', 'open').get()).docs.filter((d) => d.data().at < Date.now() - STALE); for (const d of old) await settle(uid, d.ref, 0); }
export const past = async (uid) => (await user(uid).collection('jobs').orderBy('at', 'desc').limit(40).get()).docs.map((d) => { const { what, units: n, state, at } = d.data(); return { id: d.id, what, units: n, state, at }; });
export const accept = (uid) => user(uid).update({ terms: TERMS, termsAt: Date.now() });
export const give = (uid, credits) => db().runTransaction(async (t) => { const m = (await t.get(user(uid))).data(); if (!m) throw new Refused('This person has not opened the app since signing up.', 404); const n = Math.max(-m.units, Math.round(credits * 1000)); t.update(user(uid), { units: FieldValue.increment(n), ...(n > 0 && { given: true }) }); t.set(user(uid).collection('jobs').doc(), { what: n >= 0 ? 'Credits added' : 'Credits taken back', units: -n, state: 'done', at: Date.now() }); return m.units + n; });
export const change = (p) => config().set(p, { merge: true });
export const today = async () => ({ usd: 0, n: 0, ...(await day().get()).data() });
/** Files at Google belong to the person who sent or made them. Nobody else can fetch, use or delete them. */
export const fileId = (uri) => /files\/([\w-]+)/.exec(uri || '')?.[1] || ''; const file = (id) => db().doc(`files/${id}`);
export const own = (uid, id) => file(id).set({ uid, until: Timestamp.fromMillis(Date.now() + 3 * 864e5) }); export const owns = async (uid, id) => !!id && (await file(id).get()).data()?.uid === uid; /** A clip is fetched once, or a few times on a bad connection. */
export const fetched = (uid, id) => db().runTransaction(async (t) => { const f = (await t.get(file(id))).data(), c = { ...DEFAULTS, ...(await t.get(config())).data() }; if (f?.uid !== uid) throw new Refused('This clip is not available any more.', 404, 'file'); if (c.paused) throw new Refused('AI is switched off for a while. Everything else in the app keeps working.', 503, 'paused'); if ((f.n || 0) >= 12) throw new Refused('This clip was fetched too often.', 429, 'file'); t.update(file(id), { n: FieldValue.increment(1) }); });
export const drop = (id) => file(id).delete();
export async function mayUpload(uid) { const d = new Date().toISOString().slice(0, 10); await db().runTransaction(async (t) => { const m = (await t.get(user(uid))).data(); if (!m) throw new Refused('Sign in again.', 401, 'account'); if (m.terms !== TERMS) throw new Refused('Please accept the terms first.', 403, 'terms'); if (m.units < 10000) throw new Refused('You do not have enough credits for this.', 402, 'credits'); const n = m.ups?.d === d ? m.ups.n : 0; if (n >= 40) throw new Refused('That is the most clips for one day. Please try again tomorrow.', 429, 'clips'); t.update(user(uid), { ups: { d, n: n + 1 } }); }); }
export async function erase(uid) { await db().recursiveDelete(user(uid)); const fs = await db().collection('files').where('uid', '==', uid).get(); await Promise.all(fs.docs.map((d) => d.ref.delete())); }
