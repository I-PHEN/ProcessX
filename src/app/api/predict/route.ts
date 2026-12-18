/**
 * Daily Predict. POST: a signed-in student's three guesses for a day; the server recomputes the
 * questions and answers, grades them and stores the result (a second submission for the same day
 * keeps the first). GET: how many visitors finished today's three.
 */
import { z } from 'zod';
import { gradeSubmission } from '@/lib/predict/solve';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { getPool } from '@/lib/server/db';
import { readJsonWithLimit } from '@/lib/server/validation';
import { recordPlayedDay } from '@/lib/server/weekStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BodySchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  answers: z
    .array(
      z.object({
        index: z.union([z.literal(0), z.literal(1), z.literal(2)]),
        guess: z.number().finite(),
        confidence: z.enum(['guess', 'fairly', 'very']),
      }),
    )
    .length(3),
});

export async function POST(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 2_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = BodySchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'Those answers do not look right.' }, 400);
  const graded = gradeSubmission(parsed.data.day, parsed.data.answers, Date.now());
  if (!graded.ok) return json({ error: graded.error }, 400);
  for (const r of graded.rows) {
    await ctx.db.query(
      `insert into px_predict_result (user_id, day, q_index, template_id, value, guess, truth, band, confidence)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (user_id, day, q_index) do nothing`,
      [ctx.user.id, parsed.data.day, r.index, r.templateId, r.value, r.guess, r.truth, r.band, r.confidence],
    );
  }
  await recordPlayedDay(ctx.db, ctx.user.id, parsed.data.day, 'predict');
  const { rows } = await ctx.db.query<{ band: string }>(
    'select band from px_predict_result where user_id = $1 and day = $2 order by q_index',
    [ctx.user.id, parsed.data.day],
  );
  return json({ bands: rows.map((r) => r.band) });
}

/** The public count is the same for everyone, so it may be cached for a minute. */
function countResponse(day: string, players: number | null): Response {
  return Response.json(
    { day, players },
    { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } },
  );
}

export async function GET() {
  const day = new Date().toISOString().slice(0, 10);
  const db = getPool();
  if (!db) return countResponse(day, null);
  try {
    const { rows } = await db.query<{ n: number }>(
      "select count(distinct vid)::int as n from px_event where name = 'predict_complete' and props->>'day' = $1 and at >= ($2::date)::timestamp at time zone 'UTC' and at < (($2::date) + 1)::timestamp at time zone 'UTC'",
      [day, day],
    );
    const n = rows[0]?.n ?? 0;
    // A tiny count would look odd (and is easy to fake), so it shows only from three players.
    return countResponse(day, n >= 3 ? n : null);
  } catch {
    return countResponse(day, null);
  }
}
