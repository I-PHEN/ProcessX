import { GIBBS_LIVE_VOICE, type SpokenClip, warmGibbsVoice } from '@/lib/server/gibbsVoice';
import { checkRateLimit, requestClientKey } from '@/lib/server/rateLimit';
import { rememberedClip, speakable, speakSentence } from '@/lib/server/replyVoice';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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

  const spoken = speakable(rawText);
  if (!spoken) {
    return Response.json({ error: 'No speakable content after sanitization' }, { status: 400 });
  }

  // Cached responses bypass quota limits cleanly
  const cached = rememberedClip(spoken);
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

  const clip = await speakSentence(req, spoken);
  if (!clip) return Response.json({ error: 'The voice is resting. Captions continue.' }, { status: 503 });
  return clipResponse(clip, GIBBS_LIVE_VOICE);
}
