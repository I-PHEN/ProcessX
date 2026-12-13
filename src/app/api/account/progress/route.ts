/**
 * GET: the progress stored in this account. PUT: merge this device's progress into it and get the
 * merged result back, which the device then adopts. Also marks today as an active day.
 */
import { CloudProgressSchema, mergeProgress, parseStoredProgress } from '@/lib/account/progress';
import { withTransaction } from '@/lib/server/db';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const { rows } = await ctx.db.query<{ data: unknown }>('select data from px_progress where user_id = $1', [
    ctx.user.id,
  ]);
  return json({ progress: parseStoredProgress(rows[0]?.data) });
}

export async function PUT(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 32_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = CloudProgressSchema.safeParse((body.data as { progress?: unknown } | null)?.progress);
  if (!parsed.success) return json({ error: 'That progress does not look right.' }, 400);

  const merged = await withTransaction(ctx.db, async (c) => {
    await c.query(
      `insert into px_progress (user_id, data) values ($1, '{}'::jsonb) on conflict (user_id) do nothing`,
      [ctx.user.id],
    );
    const { rows } = await c.query<{ data: unknown }>(
      'select data from px_progress where user_id = $1 for update',
      [ctx.user.id],
    );
    const next = mergeProgress(parseStoredProgress(rows[0]?.data), parsed.data);
    await c.query('update px_progress set data = $2, updated_at = now() where user_id = $1', [
      ctx.user.id,
      JSON.stringify(next),
    ]);
    await c.query(
      'insert into px_active_day (user_id, day) values ($1, current_date) on conflict do nothing',
      [ctx.user.id],
    );
    return next;
  });
  return json({ progress: merged });
}
