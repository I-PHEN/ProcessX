/** GET: this week, the streak, last week's report and the settings. PUT: change the settings. */
import { z } from 'zod';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { isPlaceholderEmail } from '@/lib/server/auth';
import { readJsonWithLimit } from '@/lib/server/validation';
import { pushConfigured, vapidPublicKey } from '@/lib/server/push';
import { saveSettings, weekSummary } from '@/lib/server/weekStore';
import { dayKeyOf } from '@/lib/week/rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PatchSchema = z.strictObject({
  goal: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional(),
  goalAsked: z.boolean().optional(),
  emailReport: z.boolean().optional(),
  pushStreak: z.boolean().optional(),
  pushAlarm: z.boolean().optional(),
});

export async function GET(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  return json(
    await weekSummary(ctx.db, ctx.user.id, dayKeyOf(Date.now()), {
      hasEmail: !isPlaceholderEmail(ctx.user.email),
      pushKey: pushConfigured() ? vapidPublicKey() : null,
    }),
  );
}

export async function PUT(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 500);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = PatchSchema.safeParse(body.data);
  if (!parsed.success || Object.keys(parsed.data).length === 0) return json({ error: 'Those settings do not look right.' }, 400);
  return json({ settings: await saveSettings(ctx.db, ctx.user.id, parsed.data, dayKeyOf(Date.now())) });
}
