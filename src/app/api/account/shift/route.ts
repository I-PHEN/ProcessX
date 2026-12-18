/**
 * Shift of the day scores. PUT sends the operator's actions, never a score: the server replays the
 * shift through the same simulation and scores it, keeps the best per person per day, and returns
 * how that compares with everyone else on the same shift. GET returns the same for a day.
 */
import { z } from 'zod';
import { replayShift, shiftForDay, ShiftActionsSchema, utcDayKey } from '@/lib/plant/shift';
import { json, requireAccount, type AccountRequest } from '@/lib/server/accountRoute';
import { readJsonWithLimit } from '@/lib/server/validation';
import { recordPlayedDay } from '@/lib/server/weekStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SubmitSchema = z.object({ day: DayKey, shiftId: z.string().max(40), actions: ShiftActionsSchema });

/** Today and yesterday (UTC) are open, so a shift started before midnight still counts. */
function openDays(now = Date.now()): string[] {
  return [utcDayKey(now), utcDayKey(now - 86_400_000)];
}

async function standing(ctx: AccountRequest, day: string) {
  const { rows } = await ctx.db.query<{ best: number | null; count: string; below: string }>(
    `select
       (select score from px_shift_score where user_id = $1 and day = $2::date) as best,
       (select count(*) from px_shift_score where day = $2::date) as count,
       (select count(*) from px_shift_score where day = $2::date
          and score < coalesce((select score from px_shift_score where user_id = $1 and day = $2::date), -1)) as below`,
    [ctx.user.id, day],
  );
  const r = rows[0];
  const count = Number(r?.count ?? 0);
  const others = Math.max(0, count - (r?.best == null ? 0 : 1));
  return {
    day,
    best: r?.best ?? null,
    operators: count,
    /** Share of the other operators on this shift who scored lower, 0 to 100 (null if none yet). */
    beatPct: others > 0 && r?.best != null ? Math.round((Number(r.below) / others) * 100) : null,
  };
}

export async function GET(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const day = DayKey.safeParse(new URL(req.url).searchParams.get('day') ?? utcDayKey(Date.now()));
  if (!day.success) return json({ error: 'Pick a day as YYYY-MM-DD.' }, 400);
  return json(await standing(ctx, day.data));
}

export async function PUT(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 64_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = SubmitSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'That shift does not look right.' }, 400);
  const { day, shiftId, actions } = parsed.data;
  if (!openDays().includes(day)) return json({ error: 'That shift is closed.' }, 409);
  const scenario = shiftForDay(day);
  if (scenario.id !== shiftId) return json({ error: 'That is not the shift of that day.' }, 409);
  const outcome = replayShift(scenario, actions);
  if (!outcome) return json({ error: 'Those actions are out of order.' }, 400);

  await ctx.db.query(
    `insert into px_shift_score (user_id, day, shift_id, score) values ($1, $2::date, $3, $4)
     on conflict (user_id, day) do update set score = greatest(px_shift_score.score, excluded.score), updated_at = now()`,
    [ctx.user.id, day, scenario.id, outcome.score],
  );
  await ctx.db.query('insert into px_active_day (user_id, day) values ($1, current_date) on conflict do nothing', [
    ctx.user.id,
  ]);
  await recordPlayedDay(ctx.db, ctx.user.id, day, 'shift');
  return json({ score: outcome.score, penalties: outcome.penalties, ...(await standing(ctx, day)) });
}
