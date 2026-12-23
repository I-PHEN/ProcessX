import { createHash } from 'crypto';
import { toSpoken } from '@/lib/audio/spoken';
import { GIBBS_LIVE_VOICE, type SpokenClip, speakAsGibbs, warmGibbsVoice } from '@/lib/server/gibbsVoice';
import { checkRateLimit, requestClientKey } from '@/lib/server/rateLimit';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CACHE_MAX = 128;

type CachedAudio = SpokenClip;

const audioCache = new Map<string, CachedAudio>();

function cacheGet(key: string): CachedAudio | null {
  const hit = audioCache.get(key);
  if (!hit) return null;
  audioCache.delete(key);
  audioCache.set(key, hit);
  return hit;
}

function cacheSet(key: string, entry: CachedAudio): void {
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

function clipResponse(clip: SpokenClip, from: string): Response {
  return new Response(new Uint8Array(clip.audio), {
    status: 200,
    headers: {
      'Content-Type': 'audio/mpeg',
      'Content-Length': String(clip.audio.byteLength),
      'X-Voice-Provider': from,
      'X-Audio-Duration': clip.durationSec.toFixed(3),
    },
  });
}

/** Wakes the voice when a student is about to talk to Gibbs, so his first answer is not the slow one. */
export async function GET(req: Request) {
  if (!checkRateLimit(`tts:warm:${requestClientKey(req)}`, 6, 60_000).allowed) return new Response(null, { status: 429 });
  return new Response(null, { status: (await warmGibbsVoice(req)) ? 204 : 503 });
}

export async function POST(req: Request) {
  const bodyRes = await readJsonWithLimit(req, 8 * 1024);
  if (!bodyRes.ok) {
    return Response.json({ error: bodyRes.error }, { status: bodyRes.status });
  }

  const rawText = (bodyRes.data as { text?: unknown } | null)?.text;
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return Response.json({ error: 'Non-empty "text" string is required' }, { status: 400 });
  }

  const spoken = clampSpoken(toSpoken(rawText));
  if (!spoken) {
    return Response.json({ error: 'No speakable content after sanitization' }, { status: 400 });
  }

  const key = createHash('sha256').update(`${GIBBS_LIVE_VOICE}:${spoken}`).digest('hex');

  // Cached responses bypass quota limits cleanly
  const cached = cacheGet(key);
  if (cached) return clipResponse(cached, 'cache');

  const clientKey = requestClientKey(req);
  const dailyQuota = checkRateLimit(`tts:daily:${clientKey}`, 40, 86_400_000);
  if (!dailyQuota.allowed) {
    return Response.json(
      {
        error: 'Studio voice demo cap reached. Live captions continue silently.',
        code: 'HD_VOICE_CAP',
      },
      { status: 429, headers: { 'Retry-After': String(dailyQuota.retryAfterSeconds) } },
    );
  }

  const burstQuota = checkRateLimit(`tts:burst:${clientKey}`, 20, 60_000);
  if (!burstQuota.allowed) {
    return Response.json(
      {
        error: 'Studio voice demo cap reached. Live captions continue silently.',
        code: 'HD_VOICE_CAP',
      },
      { status: 429, headers: { 'Retry-After': String(burstQuota.retryAfterSeconds) } },
    );
  }

  const clip = await speakAsGibbs(req, spoken);
  if (!clip) return Response.json({ error: 'The voice is resting. Captions continue.' }, { status: 503 });
  cacheSet(key, clip);
  return clipResponse(clip, GIBBS_LIVE_VOICE);
}
