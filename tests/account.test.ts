import { describe, expect, it, vi } from 'vitest'; vi.mock('../src/db', () => ({ putAsset: async () => 'x', getAsset: async () => new Blob(), keptTakes: () => [] })); import legal from '../src/legal.json'; import * as ai from '../src/engine/ai'; import { CAPTION_PRICE_PER_MIN } from '../src/engine/captions'; import { filmSeconds } from '../src/engine/story'; import { authWords } from '../src/cloud'; import { money } from '../src/settings';
// @ts-expect-error plain JavaScript that runs on the server
import * as price from '../server/functions/price.js';
const video = (sec?: number, sent = false) => ({ model: ai.VIDEO_MODEL, input: sent ? [{ type: 'video', uri: 'https://x/v1beta/files/a' }, { type: 'text', text: 'Snow' }] : 'A boat', response_format: { type: 'video', aspect_ratio: '9:16', ...(sec && { duration: `${sec}s` }), delivery: 'uri' } });
describe('the server and the app agree', () => {
  it('on what everything costs', () => { for (const m of ai.IMAGE_MODELS) expect(price.IMAGE[m.id]).toEqual(m.price); expect(Object.keys(price.IMAGE).length).toBe(ai.IMAGE_MODELS.length); expect([price.PER_SEC['720p'], price.PER_SEC['360p'], price.VOICE_PER_SEC, price.MUSIC_EACH, price.LISTEN_PER_MIN]).toEqual([ai.VIDEO_PRICE_PER_SEC, ai.DRAFT_PRICE_PER_SEC, ai.VOICE_PRICE_PER_SEC, ai.MUSIC_PRICE, CAPTION_PRICE_PER_MIN]); expect(price.plan(video(undefined, true)).hold).toBeCloseTo(ai.changePrice(ai.EDIT_MAX)); for (const t of [Date.UTC(2026, 11, 31), Date.UTC(2027, 0, 1)]) expect(price.textRate(t)).toEqual(ai.textRate(t)); });
  it('on the models', () => expect([price.VIDEO, price.TEXT, price.VOICE, price.MUSIC]).toEqual([ai.VIDEO_MODEL, ai.SCRIPT_MODEL, ai.VOICE_MODEL, ai.MUSIC_MODEL]));
  it('on the longest clip', () => { expect(price.plan(video(filmSeconds(99, true))).hold).toBeCloseTo(1.05); expect(() => price.plan(video(16))).toThrow(); });
  it('on a clip that comes back without a length', () => expect(price.plan(video(5)).real({ steps: [{ type: 'model_output', content: [{ type: 'video', uri: 'x' }] }] })).toBeCloseTo(0.35));
});
describe('signing in', () => {
  it('says what went wrong, never in code', () => { expect(authWords({ code: 'auth/invalid-credential', message: 'x' })).toBe('The address or password is not right.'); expect(authWords({ message: 'activity is cancelled by the user' })).toBe(''); expect(authWords({ code: 'auth/network-request-failed' })).toMatch(/internet/); expect(authWords(new Error('java.lang.Whatever: 17'))).toBe('Signing in did not work. Please try again.'); });
  it('without a server prices stay in dollars', () => expect(money(0.001)).toBe('$0.01'));
  it('the legal text has no gaps', () => { const s = JSON.stringify(legal); expect([...new Set(s.match(/\{[a-z]+\}/g))].sort()).toEqual(['{contact}', '{name}']); });
});
