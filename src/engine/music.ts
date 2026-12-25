import { putAsset } from '../db'; import { wav2 } from './soundfx'; import { makeTune, TUNES, tuneBeats, tuneSeconds } from './tunes'; import type { Music } from './video';
/** Makes one of the built-in tunes and stores it like any other music file. */
export async function tuneMusic(id: string): Promise<Music> { const t = TUNES.find((q) => q.id === id) || TUNES[0]; return { asset: await putAsset(wav2(await makeTune(t.id), 48000), t.name), name: t.name, srcDur: tuneSeconds(t), offset: 0, start: 0, volume: 0.6, fade: true, loop: true, beats: tuneBeats(t) }; }
