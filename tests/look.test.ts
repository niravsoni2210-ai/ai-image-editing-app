import { describe, expect, it, vi } from 'vitest'; vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} })); vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
const { lookFor } = await import('../src/look'), { EFFECT_SOUNDS, makeEffect } = await import('../src/engine/soundfx');
describe('the look', () => {
  it('follows the phone unless one is chosen', () => { expect(lookFor('home', 'auto', true).look).toBe('dark'); expect(lookFor('home', 'auto', false).look).toBe('light'); expect(lookFor('settings', 'light', true).look).toBe('light'); expect(lookFor('story', 'dark', false)).toEqual({ world: 'ai', look: 'dark' }); });
  it('is always plain grey where pictures are judged', () => { for (const s of ['photo', 'collage', 'swipe', 'batch', 'best', 'video', 'shorts', 'film']) for (const t of ['auto', 'light', 'dark'] as const) expect(lookFor(s, t, false).look).toBe('edit'); expect(lookFor('photo', 'auto', false).world).toBe('photo'); expect(lookFor('shorts', 'auto', false).world).toBe('video'); });
});
describe('every sound effect', () => {
  it.each(EFFECT_SOUNDS.map((e) => [e.id, e.sec] as const))('%s can be heard, never distorts and ends in silence', (id, sec) => { const [x] = makeEffect(id), n = x.length; let top = 0, sum = 0, ok = true; for (const v of x) { top = Math.max(top, Math.abs(v)); sum += v; ok &&= Number.isFinite(v); } expect(ok).toBe(true); expect(n).toBe(Math.round(sec * 48000)); expect(top).toBeGreaterThan(0.2); expect(top).toBeLessThanOrEqual(0.95); expect(Math.abs(sum / n)).toBeLessThan(0.02); expect(Math.abs(x[n - 1])).toBeLessThan(0.02); const at = x.findIndex((v) => Math.abs(v) > top * 0.05); expect(at / 48000).toBeLessThan(0.6); });
});
