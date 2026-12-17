/**
 * POST: switch notifications on for this device (its push subscription). DELETE: switch them off.
 * Only https endpoints on the browsers' own push services are accepted.
 */
import { z } from 'zod';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { readJsonWithLimit } from '@/lib/server/validation';
import { removePushSubscription, savePushSubscription } from '@/lib/server/weekStore';
import { allowedPushEndpoint } from '@/lib/week/notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Base64Url = /^[A-Za-z0-9_-]+=*$/;
const Endpoint = z.string().max(1000).refine(allowedPushEndpoint, 'Not a push service.');
const SubscribeSchema = z.object({
  endpoint: Endpoint,
  keys: z.object({
    p256dh: z.string().min(20).max(200).regex(Base64Url),
    auth: z.string().min(8).max(100).regex(Base64Url),
  }),
});
const UnsubscribeSchema = z.object({ endpoint: Endpoint });

export async function POST(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 2_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = SubscribeSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'That device does not look right.' }, 400);
  await savePushSubscription(ctx.db, ctx.user.id, parsed.data);
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 1_500);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = UnsubscribeSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'That device does not look right.' }, 400);
  await removePushSubscription(ctx.db, ctx.user.id, parsed.data.endpoint);
  return json({ ok: true });
}
