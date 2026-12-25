import { expect, it, vi } from 'vitest'; const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)); let n = 0;
vi.mock('../src/db', () => ({ getAsset: async () => new Blob(), dropAsset: async () => {}, putAsset: async (_: Blob, name: string) => { await wait(name === 'Music' ? 60 : 5); return name + ++n; } }));
vi.mock('../src/engine/ai', async (real) => ({ ...(await real<object>()), compose: async () => new Blob(), speak: async () => { await wait(10); return new Blob(); }, transcribe: async () => [], drawPicture: async () => { await wait(10); return new Blob(); } }));
vi.mock('../src/engine/video', async (real) => ({ ...(await real<object>()), probeAudio: async () => 2 }));
vi.mock('../src/engine/canvas', async (real) => ({ ...(await real<object>()), toBlob: async () => new Blob(), toB64: async () => '', decode: async () => ({}) }));
import { makeAll, newBrief, type Draft } from '../src/engine/story';
it('keeps every scene that finishes while the music is being stored', async () => {
  const d = { title: 'x', mood: 'calm', brief: newBrief(), scenes: ['a', 'b', 'c'].map((id) => ({ id, say: 'one two three', show: 'a cup ' + id, footage: false })) } as unknown as Draft;
  const r = await makeAll(d, { key: 'k', signal: new AbortController().signal, afford: () => {}, pay: () => {} } as never, async () => {}, () => {}); expect(r.scenes.map((s) => [!!s.voice, !!s.pic, s.err])).toEqual(['a', 'b', 'c'].map(() => [true, true, undefined])); expect(r.music).toBeTruthy();
});
