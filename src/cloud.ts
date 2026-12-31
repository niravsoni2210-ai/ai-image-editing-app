import { registerPlugin } from '@capacitor/core'; import { create } from 'zustand'; import { AiError, cloud } from './engine/ai'; import { isNative } from './native';
/** Signing in, and what Edit Studio's server knows about the person. Without a server in the build all of this is off, and AI works with the person's own Google key. */
export interface Person { uid: string; email: string | null; phoneNumber: string | null; displayName: string | null; providerData?: { providerId: string }[] }
export interface Paid { id: string; what: string; units: number; state: 'open' | 'done' | 'back'; at: number } export interface Me { units: number; verified: boolean; terms: boolean; owner: boolean; past: Paid[] }
type Got = { user: Person | null }; interface Auth {
  getCurrentUser(): Promise<Got>; getIdToken(o: { forceRefresh: boolean }): Promise<{ token: string }>; reload(): Promise<void>; signOut(): Promise<void>; signInWithGoogle(): Promise<Got>; createUserWithEmailAndPassword(o: { email: string; password: string }): Promise<Got>; signInWithEmailAndPassword(o: { email: string; password: string }): Promise<Got>;
  sendEmailVerification(): Promise<void>; sendPasswordResetEmail(o: { email: string }): Promise<void>; signInWithPhoneNumber(o: { phoneNumber: string; resendCode?: boolean }): Promise<void>; confirmVerificationCode(o: { verificationId: string; verificationCode: string }): Promise<Got>; addListener(n: string, f: (e: { verificationId?: string; code?: string; message?: string; user?: Person }) => void): Promise<unknown>; }
const auth = registerPlugin<Auth>('FirebaseAuthentication'); export const hasCloud = !!__CLOUD__ && isNative; cloud.base = __CLOUD__;
const KEEP = 'me', kept = (): { who: Person; me: Me } | null => { try { return JSON.parse(localStorage.getItem(KEEP) || 'null'); } catch { return null; } };
export const useMe = create<{ who: Person | null; me: Me | null; sms: string; smsBad: string; mailBad: boolean }>(() => ({ who: null, me: null, sms: '', smsBad: '', mailBad: false }));
const put = (who: Person | null, me: Me | null) => { useMe.setState({ who, me }); if (who && me) localStorage.setItem(KEEP, JSON.stringify({ who, me: { ...me, past: [] } })); else localStorage.removeItem(KEEP); };
/** Signed in, proven and agreed: AI may run on credits. */
export const ready = (s = useMe.getState()) => hasCloud && !!s.who && !!s.me?.verified && s.me.terms;
/** What the phone or Firebase says, in plain words. Empty when the person stopped it. */
export function authWords(e: unknown): string {
  const x = e as { code?: string; message?: string }, s = `${x?.code || ''} ${x?.message || e}`.toLowerCase(); if (/cancel|user-cancelled|interrupted-by-user/.test(s)) return ''; const has = (...k: string[]) => k.some((q) => s.includes(q));
  if (has('email-already-in-use', 'email_exists')) return 'There is an account with this address already. Sign in instead.'; if (has('invalid-verification-code', 'invalid_code')) return 'That code is not right. Check the SMS and try again.'; if (has('session-expired', 'code-expired', 'session_expired')) return 'That code is too old. Ask for a new one.'; if (has('invalid-credential', 'wrong-password', 'user-not-found', 'invalid_login_credentials', 'email_not_found', 'invalid_password', 'invalid-login')) return 'The address or password is not right.';
  if (has('invalid-email', 'invalid_email')) return 'That is not a complete email address.'; if (has('weak-password', 'weak_password')) return 'Choose a longer password, 8 characters or more.'; if (has('invalid-phone-number', 'invalid_phone_number')) return 'That is not a complete phone number.'; if (has('account-exists-with-different-credential')) return 'You already have an account with this address. Sign in the way you did before.'; if (has('user-disabled', 'user_disabled')) return 'This account has been closed.';
  if (has('too-many-requests', 'quota-exceeded', 'too_many_attempts')) return 'Too many tries. Please wait a while and try again.'; if (has('network')) return 'There is no internet connection. Check it and try again.'; if (has('no credential', 'no-credential')) return 'There is no Google account on this phone. Add one in the phone’s settings, or use another way.'; if (has('operation-not-allowed', 'region')) return 'This way of signing in is not available. Please use another one.'; const why = (x?.code || x?.message || '').replace(/^auth\//, '').slice(0, 90); return `Signing in did not work. Please try again.${why && ` (Reason: ${why})`}`;
}
/** A question to our own server. */
export async function call<T>(path: string, body?: unknown): Promise<T> {
  let r: Response, j; const token = await cloud.token(); try { r = await fetch(__CLOUD__ + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) }); j = await r.json(); } catch { throw new AiError('Could not reach Edit Studio’s server. Check your internet connection.'); }
  if (!r.ok) { if (r.status === 401) await leave(); throw new AiError(j?.error?.message || 'Something went wrong. Please try again.', r.status); } return j as T;
}
cloud.token = async () => { try { return (await auth.getIdToken({ forceRefresh: false })).token; } catch (e) { if (/network/i.test(String((e as Error)?.message))) throw new AiError('Could not reach the internet. Check your connection.'); if (!/no user is signed in|user-token-expired|invalid-user-token|user-not-found|user-disabled/i.test(`${(e as { code?: string })?.code} ${(e as Error)?.message}`)) throw new AiError('Your sign-in could not be checked. Please try again.'); await leave(); throw new AiError('Please sign in again.', 401); } };
cloud.seen = (r) => { if (r.status === 401) { void leave(); return; } const n = r.headers.get('x-units'), s = useMe.getState(); if (n !== null && s.me) put(s.who, { ...s.me, units: Number(n) }); };
/** Asks the server for credits, history and whether anything is still missing. */
export async function refresh(): Promise<Me | null> { const { who } = useMe.getState(); if (!who) return null; const me = await call<Me>('/me'); if (useMe.getState().who?.uid === who.uid) put(who, me); return me; }
/** After signing in, or after an address was confirmed. */
async function arrived(): Promise<Me | null> { const { user } = await auth.getCurrentUser(); if (!user) return null; await auth.getIdToken({ forceRefresh: true }); if (useMe.getState().who?.uid !== user.uid) put(user, null); else useMe.setState({ who: user }); return refresh(); }
export const google = async () => { await auth.signInWithGoogle(); return arrived(); };
export const signUp = async (email: string, password: string) => { await auth.createUserWithEmailAndPassword({ email, password }); useMe.setState({ mailBad: false }); await auth.sendEmailVerification().catch(() => useMe.setState({ mailBad: true })); return arrived(); };
export const signIn = async (email: string, password: string) => { await auth.signInWithEmailAndPassword({ email, password }); return arrived(); };
export const checkMail = async () => { await auth.reload(); return arrived(); }; export const mailAgain = async () => { await auth.sendEmailVerification(); useMe.setState({ mailBad: false }); }; export const forgot = (email: string) => auth.sendPasswordResetEmail({ email });
export const sms = async (phoneNumber: string, again: boolean) => { useMe.setState({ smsBad: '', ...(!again && { sms: '' }) }); await auth.signInWithPhoneNumber({ phoneNumber, ...(again && { resendCode: true }) }); };
export const smsCode = async (verificationCode: string) => { await auth.confirmVerificationCode({ verificationId: useMe.getState().sms, verificationCode }); return arrived(); };
export const agree = async () => { const { who } = useMe.getState(); put(who, await call<Me>('/me/terms', {})); };
export async function leave() { put(null, null); useMe.setState({ sms: '', smsBad: '' }); await auth.signOut().catch(() => {}); }
export const eraseAccount = async () => { await call('/me/delete', {}); await leave(); };
/** Which way of signing in was used: only a password can be changed. */
export const byPassword = (p: Person | null) => !!p?.providerData?.some((q) => q.providerId === 'password');
/** Runs once when the app starts. What was known last time counts until the server has answered, so a slow connection never asks anyone to sign in again. */
export async function startCloud() {
  if (!hasCloud) return; const k = kept(); if (k) useMe.setState(k);
  // Firebase repeats the last of these messages to a new listener, so there is only ever this one.
  void auth.addListener('phoneCodeSent', (e) => useMe.setState({ sms: e.verificationId || '', smsBad: '' })); void auth.addListener('phoneVerificationFailed', (e) => useMe.setState({ smsBad: authWords(e) || 'The code could not be sent.' })); void auth.addListener('phoneVerificationCompleted', () => { void arrived().catch(() => {}); });
  const { user } = await auth.getCurrentUser(); if (!user) { put(null, null); return; } if (k?.who.uid !== user.uid) put(user, null); else useMe.setState({ who: user }); await refresh();
}
