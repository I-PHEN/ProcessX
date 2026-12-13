/** GET: one saved plant with its full setup. PATCH: rename it. DELETE: remove it. */
import { z } from 'zod';
import { PlantNameSchema } from '@/lib/account/plants';
import { PlantInputSchema } from '@/lib/plant/schema';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const IdSchema = z.string().uuid();

async function plantId(params: Params['params']): Promise<string | null> {
  const parsed = IdSchema.safeParse((await params).id);
  return parsed.success ? parsed.data : null;
}

export async function GET(req: Request, { params }: Params) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const id = await plantId(params);
  if (!id) return json({ error: 'Not found.' }, 404);
  const { rows } = await ctx.db.query<{ name: string; input: unknown; updated_at: Date }>(
    'select name, input, updated_at from px_saved_plant where id = $1 and user_id = $2',
    [id, ctx.user.id],
  );
  const row = rows[0];
  if (!row) return json({ error: 'Not found.' }, 404);
  const input = PlantInputSchema.safeParse(row.input);
  if (!input.success) return json({ error: 'This saved plant is from an older version.' }, 410);
  return json({ plant: { id, name: row.name, input: input.data, updatedAt: row.updated_at.toISOString() } });
}

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const id = await plantId(params);
  if (!id) return json({ error: 'Not found.' }, 404);
  const body = await readJsonWithLimit(req, 1_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const name = PlantNameSchema.safeParse((body.data as { name?: unknown } | null)?.name);
  if (!name.success) return json({ error: 'Names are 1 to 60 characters.' }, 400);
  const { rowCount } = await ctx.db.query(
    'update px_saved_plant set name = $3, updated_at = now() where id = $1 and user_id = $2',
    [id, ctx.user.id, name.data],
  );
  return rowCount ? json({ ok: true }) : json({ error: 'Not found.' }, 404);
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const id = await plantId(params);
  if (!id) return json({ error: 'Not found.' }, 404);
  const { rowCount } = await ctx.db.query('delete from px_saved_plant where id = $1 and user_id = $2', [
    id,
    ctx.user.id,
  ]);
  return rowCount ? json({ ok: true }) : json({ error: 'Not found.' }, 404);
}
