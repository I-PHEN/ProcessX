/** GET: this account's saved plants, newest first. POST: save the current plant under a name. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { MAX_SAVED_PLANTS, PlantNameSchema } from '@/lib/account/plants';
import { PlantInputSchema } from '@/lib/plant/schema';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { withTransaction } from '@/lib/server/db';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SaveSchema = z.object({ name: PlantNameSchema, input: PlantInputSchema });

export async function GET(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const { rows } = await ctx.db.query<{ id: string; name: string; updated_at: Date }>(
    'select id, name, updated_at from px_saved_plant where user_id = $1 order by updated_at desc limit $2',
    [ctx.user.id, MAX_SAVED_PLANTS],
  );
  return json({
    plants: rows.map((r) => ({ id: r.id, name: r.name, updatedAt: r.updated_at.toISOString() })),
  });
}

export async function POST(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 8_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = SaveSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'That plant setup does not look right.' }, 400);

  const id = randomUUID();
  // One save at a time per person, so two quick saves cannot slip past the cap together.
  const rowCount = await withTransaction(ctx.db, async (c) => {
    await c.query('select pg_advisory_xact_lock(hashtext($1))', [`saved-plants:${ctx.user.id}`]);
    const out = await c.query(
      `insert into px_saved_plant (id, user_id, name, input)
       select $1, $2, $3, $4::jsonb
       where (select count(*) from px_saved_plant where user_id = $2) < $5`,
      [id, ctx.user.id, parsed.data.name, JSON.stringify(parsed.data.input), MAX_SAVED_PLANTS],
    );
    return out.rowCount;
  });
  if (!rowCount) {
    return json({ error: `You can keep ${MAX_SAVED_PLANTS} plants. Delete one to save another.` }, 409);
  }
  return json({ plant: { id, name: parsed.data.name } }, 201);
}
