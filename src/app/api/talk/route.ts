/**
 * A spoken question, answered in one trip: the recording goes up, his words and voice come back.
 * The browser may send it early, on a short pause, and hang up if the student carries on; a
 * question is only counted once it has been heard and the student is still waiting.
 */
import { storyWish } from '@/lib/gibbs/backToStory';
import { nextAllowanceAt } from '@/lib/gibbs/limits';
import { countQuestion, type GibbsAsk, giveQuestionBack, streamAnswer } from '@/lib/server/gibbsAnswer';
import { gibbsGate } from '@/lib/server/gibbsGate';
import { warmGibbsVoice } from '@/lib/server/gibbsVoice';
import { checkRateLimit, requestClientKey } from '@/lib/server/rateLimit';
import { MAX_AUDIO_BYTES, transcribe } from '@/lib/server/transcribe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_ASK_CHARS = 64 * 1024;
const fail = (status: number, error: string, code?: string, backAt?: number) => Response.json({ error, code, backAt }, { status });

/** Called as the microphone opens: wakes this server and the voice while the student is speaking. */
export async function GET(req: Request) {
  if (!checkRateLimit(`talk:warm:${requestClientKey(req)}`, 60, 60_000).allowed) return new Response(null, { status: 429 });
  return new Response(null, { status: (await warmGibbsVoice(req)) ? 204 : 503 });
}

export async function POST(req: Request) {
  // Per address, and a whole class can share one, so these only stop a runaway loop.
  const address = requestClientKey(req);
  if (!checkRateLimit(`talk:daily:${address}`, 1500, 86_400_000).allowed || !checkRateLimit(`talk:burst:${address}`, 90, 60_000).allowed) {
    return fail(429, 'Too many recordings at once. Give Gibbs a moment.', 'TALK_BURST');
  }

  let audio: FormDataEntryValue | null;
  let ask: GibbsAsk;
  try {
    const form = await req.formData();
    audio = form.get('audio');
    const raw = form.get('ask');
    if (typeof raw !== 'string' || raw.length > MAX_ASK_CHARS) return fail(400, 'Missing or oversized question context');
    ask = JSON.parse(raw) as GibbsAsk;
  } catch {
    return fail(400, 'Invalid recording');
  }
  if (!(audio instanceof Blob) || audio.size === 0) return fail(400, 'A recording is required');
  if (audio.size > MAX_AUDIO_BYTES) return fail(413, 'That recording is too long');
  if (!ask || typeof ask !== 'object' || !Array.isArray(ask.messages)) return fail(400, 'Missing conversation');

  const heard = await transcribe(audio, req.signal);
  if (req.signal.aborted) return new Response(null, { status: 499 });
  if (!heard.ok) {
    if (heard.limit === 'DAY_LIMIT') return fail(429, heard.error, 'VOICE_DAY', nextAllowanceAt());
    return heard.limit ? fail(429, heard.error, 'VOICE_BUSY') : fail(503, heard.error, 'NOT_HEARD');
  }
  if (!heard.transcript) return fail(422, 'I did not catch that. Try once more.', 'NOT_HEARD');
  const question = { 'X-Gibbs-Heard': encodeURIComponent(heard.transcript.slice(0, 1500)) };

  // A story is waiting and they only answered "shall we go back?": no question, so no AI and none used up.
  const wish = ask.story ? storyWish(heard.transcript, ask.story === 'offered') : null;
  if (wish) return new Response(null, { status: 204, headers: { ...question, 'X-Gibbs-Story': wish } });

  const gate = await gibbsGate(req);
  const refused = gate.ok ? await countQuestion(gate.quotaKey) : gate.response;
  const res =
    refused ?? streamAnswer(req, { ...ask, messages: [...ask.messages, { role: 'user', content: heard.transcript }] }, question, async () => {
      if (gate.ok) await giveQuestionBack(gate);
    });
  if (refused) res.headers.set('X-Gibbs-Heard', question['X-Gibbs-Heard']);
  if (gate.ok && gate.setCookie) res.headers.append('Set-Cookie', gate.setCookie);
  return res;
}
