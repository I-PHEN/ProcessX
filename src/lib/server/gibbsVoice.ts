/**
 * The only code that asks for Gibbs's live voice. It calls the Python function in api/gibbs_voice.py,
 * which speaks with the same model as the recorded stories. There is no second voice: any failure
 * returns null and the student sees captions.
 */
import { createHmac } from 'node:crypto';

export const GIBBS_LIVE_VOICE = 'paradee-8m-v1.3/am_puck';

export interface SpokenClip {
  audio: Uint8Array;
  durationSec: number;
}

/** On Vercel the voice lives in the same deployment; on a laptop, only if GIBBS_VOICE_URL says where. */
function voiceUrl(req: Request): string | null {
  const own = (process.env.GIBBS_VOICE_URL ?? '').trim();
  if (own) return own;
  return process.env.VERCEL ? `${new URL(req.url).origin}/api/gibbs_voice` : null;
}

/**
 * What proves a request comes from this site. Its own setting if there is one; otherwise worked out
 * from the sign-in secret both halves already share (api/gibbs_voice.py does the same sum). That
 * never goes to a voice hosted somewhere else.
 */
export function voiceSecret(env: Record<string, string | undefined> = process.env): string {
  const own = (env.GIBBS_VOICE_SECRET ?? '').trim();
  const shared = (env.BETTER_AUTH_SECRET ?? '').trim();
  if (own || !shared || (env.GIBBS_VOICE_URL ?? '').trim()) return own;
  return createHmac('sha256', shared).update('gibbs-voice').digest('hex');
}

function voiceHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const secret = voiceSecret();
  if (secret) headers['x-gibbs-voice-secret'] = secret;
  // A private preview only lets signed-in people through, and this call is made on their behalf.
  const pass = process.env.VERCEL_ENV === 'preview' ? req.headers.get('cookie') : null;
  if (pass) headers.cookie = pass;
  return headers;
}

export async function speakAsGibbs(req: Request, text: string): Promise<SpokenClip | null> {
  const url = voiceUrl(req);
  if (!url) return null;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: voiceHeaders(req),
      body: JSON.stringify({ text }),
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(20_000)]),
      cache: 'no-store',
      redirect: 'manual',
    });
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('audio/')) {
      console.error(`[tts] voice answered ${res.status}`);
      return null;
    }
    return { audio: new Uint8Array(await res.arrayBuffer()), durationSec: Number(res.headers.get('x-audio-duration')) || 0 };
  } catch (err) {
    if (!req.signal.aborted) console.error(`[tts] voice unreachable: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** Loads the voice before the first answer needs it. */
export async function warmGibbsVoice(req: Request): Promise<boolean> {
  const url = voiceUrl(req);
  if (!url) return false;
  try {
    const res = await fetch(url, { headers: voiceHeaders(req), signal: AbortSignal.timeout(25_000), cache: 'no-store', redirect: 'manual' });
    return res.ok;
  } catch {
    return false;
  }
}
