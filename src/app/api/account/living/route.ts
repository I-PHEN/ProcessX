/**
 * The living plant this account keeps running. GET: the stored copy. PUT: offer this device's copy;
 * the one written last wins, and the winner comes back so the device can adopt it.
 */
import { LivingPlantSaveSchema, parseLivingSave } from '@/lib/plant/living';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const { rows } = await ctx.db.query<{ data: unknown }>('select data from px_living_plant where user_id = $1', [
    ctx.user.id,
  ]);
  return json({ plant: parseLivingSave(rows[0]?.data) });
}

export async function PUT(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 24_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = LivingPlantSaveSchema.safeParse((body.data as { plant?: unknown } | null)?.plant);
  if (!parsed.success) return json({ error: 'That plant does not look right.' }, 400);

  // A device whose clock runs fast must not lock its copy in forever: no save is newer than now.
  const save = { ...parsed.data, savedAtMs: Math.min(parsed.data.savedAtMs, Date.now()) };
  const { rows } = await ctx.db.query<{ data: unknown }>(
    `insert into px_living_plant (user_id, data, saved_at_ms) values ($1, $2::jsonb, $3)
     on conflict (user_id) do update set data = excluded.data, saved_at_ms = excluded.saved_at_ms, updated_at = now()
       where px_living_plant.saved_at_ms < excluded.saved_at_ms
     returning data`,
    [ctx.user.id, JSON.stringify(save), save.savedAtMs],
  );
  if (rows[0]) return json({ plant: parseLivingSave(rows[0].data) });
  // Ours was older: hand back the newer one.
  const stored = await ctx.db.query<{ data: unknown }>('select data from px_living_plant where user_id = $1', [
    ctx.user.id,
  ]);
  return json({ plant: parseLivingSave(stored.rows[0]?.data) });
}
