/** GET /api/owner?range=week|month|all&only=no: the numbers and the newest feedback, for owners only. */
import { notFound } from 'next/navigation';
import { isRange } from '@/lib/owner/rules';
import { json } from '@/lib/server/accountRoute';
import { ownerEmails, ownerOf } from '@/lib/server/owner';
import { ownerData } from '@/lib/server/ownerStats';
import { checkRateLimitDurable } from '@/lib/server/rateLimit';
import { dayKeyOf } from '@/lib/week/rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const owner = await ownerOf(req.headers);
  if (!owner) notFound();
  const quota = await checkRateLimitDurable(`owner:${owner.id}`, 60, 60_000);
  if (!quota.allowed) return json({ error: 'Too many requests. Try again in a minute.' }, 429);
  const q = new URL(req.url).searchParams;
  const range = q.get('range');
  return json(
    await ownerData(owner.db, ownerEmails(), { today: dayKeyOf(Date.now()), range: isRange(range) ? range : 'week', onlyNotReally: q.get('only') === 'no' }),
    200,
    { 'X-Robots-Tag': 'noindex' },
  );
}
