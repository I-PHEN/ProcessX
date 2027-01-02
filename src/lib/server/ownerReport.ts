/**
 * The owner's weekly email, sent by the daily cron on Monday (Tuesday and Wednesday only retry what
 * failed). Each address and week is claimed in px_owner_report first, so two runs never send it twice.
 */
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { EMAIL_FEEDBACK_MAX, ownerWeekEmail } from '@/lib/owner/email';
import { lastTwoWeeks } from '@/lib/owner/rules';
import { dayKeyOf, dayOfWeek } from '@/lib/week/rules';
import { authBaseUrl } from './auth';
import { newestFeedback } from './feedbackStore';
import { emailConfigured, sendEmail } from './mailer';
import { ownerEmails } from './owner';
import { totalsFor } from './ownerStats';

const MAX_ATTEMPTS = 3;

export interface OwnerReportRun {
  sent: number;
  failed: number;
  reason?: string;
}

export async function sendOwnerReport(db: Pool, nowMs: number): Promise<OwnerReportRun> {
  const out: OwnerReportRun = { sent: 0, failed: 0 };
  const owners = ownerEmails();
  if (owners.length === 0) return { ...out, reason: 'no owner is set' };
  const today = dayKeyOf(nowMs);
  if (dayOfWeek(today) > 2) return { ...out, reason: 'not a report day' };
  if (!emailConfigured()) return { ...out, reason: 'email is off' };

  const { last, before } = lastTwoWeeks(today);
  let ready: Promise<Omit<Parameters<typeof ownerWeekEmail>[0], 'to'>> | null = null;
  const load = async () => {
    const [totals, feedback] = await Promise.all([
      totalsFor(db, owners, { last, before }),
      newestFeedback(db, owners, { limit: EMAIL_FEEDBACK_MAX, span: last, withoutMine: true }),
    ]);
    return { week: last, now: totals.last, before: totals.before, feedback, openUrl: `${authBaseUrl()}/owner` };
  };

  for (const to of owners) {
    const hash = createHash('sha256').update(to).digest('hex');
    const claim = await db.query(
      `insert into px_owner_report (owner_hash, week, status) values ($1, $2::date, 'sending')
       on conflict (owner_hash, week) do update set status = 'sending', attempts = px_owner_report.attempts + 1, updated_at = now()
         where (px_owner_report.status = 'failed'
                or (px_owner_report.status = 'sending' and px_owner_report.updated_at < now() - interval '1 hour'))
           and px_owner_report.attempts < $3
       returning owner_hash`,
      [hash, last.from, MAX_ATTEMPTS],
    );
    if (claim.rowCount === 0) continue;
    let status: 'sent' | 'failed' = 'sent';
    try {
      ready ??= load();
      await sendEmail(ownerWeekEmail({ to, ...(await ready) }));
      out.sent += 1;
    } catch (err) {
      status = 'failed';
      out.failed += 1;
      // A code only: mailer messages can carry the address.
      console.error('[owner] weekly email failed', (err as { code?: unknown } | null)?.code ?? 'error');
    }
    await db.query('update px_owner_report set status = $3, updated_at = now() where owner_hash = $1 and week = $2::date', [hash, last.from, status]);
  }
  return out;
}
