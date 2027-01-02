/**
 * The one daily job (Vercel Hobby allows one cron a day): notifications first, then the owner's
 * weekly email, then the students' Monday report. Only Vercel's cron, which sends the CRON_SECRET, may run it.
 */
import { json } from '@/lib/server/accountRoute';
import { getPool } from '@/lib/server/db';
import { sendOwnerReport } from '@/lib/server/ownerReport';
import { cronAuthorized, sendDailyPushes, sendWeeklyReports } from '@/lib/server/weekJobs';
import { dayKeyOf } from '@/lib/week/rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!cronAuthorized(req.headers.get('authorization'), process.env.CRON_SECRET)) {
    return json({ error: 'Not allowed.' }, 401);
  }
  const db = getPool();
  if (!db) return json({ skipped: 'no database' });
  const t0 = Date.now();
  // Each part stands alone: a failure in one is logged (no secrets, no addresses) and the others still run.
  let pushes: unknown;
  try {
    pushes = await sendDailyPushes(db, t0, { deadlineMs: t0 + 90_000 });
  } catch (err) {
    console.error('[cron] pushes failed', (err as { code?: unknown } | null)?.code ?? 'error');
    pushes = { error: 'failed' };
  }
  let owner: unknown;
  try {
    owner = await sendOwnerReport(db, t0);
  } catch (err) {
    console.error('[cron] owner report failed', (err as { code?: unknown } | null)?.code ?? 'error');
    owner = { error: 'failed' };
  }
  let reports: unknown;
  try {
    // 240 s leaves room for the send in flight and the reply inside maxDuration.
    reports = await sendWeeklyReports(db, t0, { deadlineMs: t0 + 240_000 });
  } catch (err) {
    console.error('[cron] reports failed', (err as { code?: unknown } | null)?.code ?? 'error');
    reports = { error: 'failed' };
  }
  console.info('[cron] daily', JSON.stringify({ pushes, owner, reports }));
  return json({ day: dayKeyOf(t0), pushes, owner, reports });
}
