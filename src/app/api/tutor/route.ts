import { countQuestion, type GibbsAsk, giveQuestionBack, streamAnswer } from '@/lib/server/gibbsAnswer';
import { type GibbsGate, gibbsGate } from '@/lib/server/gibbsGate';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const gate = await gibbsGate(req);
  if (!gate.ok) return gate.response;
  const res = await answer(req, gate);
  // The device cookie rides on every answer, errors included, so the free count stays with the device.
  if (gate.setCookie) res.headers.append('Set-Cookie', gate.setCookie);
  return res;
}

async function answer(req: Request, gate: GibbsGate & { ok: true }): Promise<Response> {
  const refused = await countQuestion(gate.quotaKey);
  if (refused) return refused;
  const body = await readJsonWithLimit(req, 64 * 1024);
  if (!body.ok) return Response.json({ error: body.error }, { status: body.status });
  return streamAnswer(req, body.data as GibbsAsk | null, {}, () => giveQuestionBack(gate));
}
