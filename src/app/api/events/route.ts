/**
 * POST /api/events: one visit event from our own pages. Answers 204 whether or not a database is
 * configured, so counting never breaks a page. Signed-in visitors' events carry their user id.
 */
import { EventRequestSchema } from '@/lib/analytics/events';
import { json, sameOrigin } from '@/lib/server/accountRoute';
import { getAuth, sessionUser } from '@/lib/server/auth';
import { getPool } from '@/lib/server/db';
import { checkRateLimitDurable, requestClientKey } from '@/lib/server/rateLimit';
import { readJsonWithLimit } from '@/lib/server/validation';
import { recordPlayedDay } from '@/lib/server/weekStore';
import { dayKeyOf } from '@/lib/week/rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_CONTENT = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Cross-site request refused.' }, 403);
  const body = await readJsonWithLimit(req, 2_000);
  if (!body.ok) return json({ error: body.error }, body.status === 413 ? 413 : 400);
  const parsed = EventRequestSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'Unknown event.' }, 400);

  if (parsed.data.name === 'predict_complete') {
    // The public players count is built from these, so only a plausible finish for today is kept.
    const p = parsed.data.props ?? {};
    const today = new Date().toISOString().slice(0, 10);
    if (p.day !== today || typeof p.score !== 'number' || !Number.isInteger(p.score) || p.score < 0 || p.score > 100) {
      return json({ error: 'Unknown event.' }, 400);
    }
  }

  const perVisitor = await checkRateLimitDurable(`events:vid:${parsed.data.vid}`, 60, 60_000);
  const perAddress = await checkRateLimitDurable(`events:ip:${requestClientKey(req)}`, 300, 60_000);
  if (!perVisitor.allowed || !perAddress.allowed) return json({ error: 'Too many events.' }, 429);

  const db = getPool();
  if (!db) return NO_CONTENT();
  const user = getAuth() ? await sessionUser(req.headers).catch(() => null) : null;
  await db
    .query('insert into px_event (vid, user_id, name, props) values ($1, $2, $3, $4::jsonb)', [
      parsed.data.vid,
      user?.id ?? null,
      parsed.data.name,
      parsed.data.props ? JSON.stringify(parsed.data.props) : null,
    ])
    .catch((err: Error) => console.error('[events] insert failed', err.message));
  if (user && parsed.data.name === 'walkthrough_complete') {
    // A walkthrough is finished on the device only; with a session it also counts toward the week.
    await recordPlayedDay(db, user.id, dayKeyOf(Date.now()), 'walkthrough');
  }
  return NO_CONTENT();
}
