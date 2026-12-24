/** Gibbs's words to sound, remembered so a repeated line is instant. */
import { createHash } from 'crypto';
import { toSpoken } from '@/lib/audio/spoken';
import { GIBBS_LIVE_VOICE, type SpokenClip, speakAsGibbs } from '@/lib/server/gibbsVoice';

const CACHE_MAX = 128;

const audioCache = new Map<string, SpokenClip>();

function cacheGet(key: string): SpokenClip | null {
  const hit = audioCache.get(key);
  if (!hit) return null;
  audioCache.delete(key);
  audioCache.set(key, hit);
  return hit;
}

function cacheSet(key: string, entry: SpokenClip): void {
  if (audioCache.has(key)) audioCache.delete(key);
  audioCache.set(key, entry);
  while (audioCache.size > CACHE_MAX) {
    const oldest = audioCache.keys().next().value;
    if (!oldest) break;
    audioCache.delete(oldest);
  }
}

function clampSpoken(spoken: string, maxChars = 560): string {
  if (spoken.length <= maxChars) return spoken;
  const cut = spoken.slice(0, maxChars);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (stop > 220) return cut.slice(0, stop + 1);
  return `${cut.slice(0, maxChars - 16).trimEnd()}.`;
}

const keyOf = (spoken: string) => createHash('sha256').update(`${GIBBS_LIVE_VOICE}:${spoken}`).digest('hex');

/** What he will actually say for this text; empty when nothing in it can be spoken. */
export const speakable = (text: string) => clampSpoken(toSpoken(text));

export const rememberedClip = (spoken: string) => cacheGet(keyOf(spoken));

export async function speakSentence(req: Request, text: string): Promise<SpokenClip | null> {
  const spoken = speakable(text);
  if (!spoken) return null;
  const known = rememberedClip(spoken);
  if (known) return known;
  const clip = await speakAsGibbs(req, spoken);
  if (clip) cacheSet(keyOf(spoken), clip);
  return clip;
}
