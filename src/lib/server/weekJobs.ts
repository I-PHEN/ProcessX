/**
 * What the daily cron does.
 *
 * - Notifications, every day: for each student with a device switched on, at most one a day:
 *   "streak at risk" (Saturday) before "alarm on your plant" (the stored plant caught up to now).
 * - The Monday report, Monday (Tuesday and Wednesday only finish what Monday could not send):
 *   to each student who played last week, has a real email and has not switched it off. Each send is
 *   claimed in px_report_send first, so two runs can never send the same report; a failed send is
 *   tried again on a later run, three times at most. A run sends at most REPORTS_PER_RUN, one at a
 *   time, so Gmail's ~500 a day still leaves room for sign-in links.
 */
import { timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { parseLivingSave, type AwayAlarm } from '@/lib/plant/living';
import { weekReportEmail } from '@/lib/week/email';
import { alarmMessage, pickNotification, streakAtRisk, streakMessage } from '@/lib/week/notify';
import { newAlarmSince } from '@/lib/week/plantAlarm';
import { addDays, computeStreak, dayKeyOf, dayOfWeek, weekOf } from '@/lib/week/rules';
import { unsubscribeUrls } from '@/lib/week/unsubscribe';
import { authBaseUrl, PASSKEY_EMAIL_DOMAIN } from './auth';
import { emailConfigured, sendEmail } from './mailer';
import { pushConfigured, sendPush, type PushTarget } from './push';
import { loadTallies, readSettings, reportFor } from './weekStore';

export const REPORTS_PER_RUN = 400;
const PAGE = 20;
const MAX_ATTEMPTS = 3;

export interface JobClock {
  /** Stop starting new sends after this wall-clock time (the function has a time limit). */
  deadlineMs?: number;
  clock?: () => number;
}

export interface ReportRun {
  sent: number;
  failed: number;
  skipped: number;
  reason?: string;
}

async function markReport(db: Pool, userId: string, week: string, status: 'sent' | 'failed' | 'skipped') {
  await db.query('update px_report_send set status = $3, updated_at = now() where user_id = $1 and week = $2::date', [
    userId,
    week,
    status,
  ]);
}

function mailErrorCode(err: unknown): string {
  const e = err as { code?: unknown; responseCode?: unknown; message?: unknown } | null;
  if (typeof e?.code === 'string') return e.code.slice(0, 40);
  if (typeof e?.responseCode === 'number') return `smtp ${e.responseCode}`;
  const http = typeof e?.message === 'string' ? /\(HTTP (\d{3})\)/.exec(e.message) : null;
  return http ? `http ${http[1]}` : 'error';
}

export async function sendWeeklyReports(
  db: Pool,
  nowMs: number,
  opts: JobClock & { maxPerRun?: number } = {},
): Promise<ReportRun> {
  const out: ReportRun = { sent: 0, failed: 0, skipped: 0 };
  const today = dayKeyOf(nowMs);
  if (dayOfWeek(today) > 2) return { ...out, reason: 'not a report day' };
  if (!emailConfigured()) return { ...out, reason: 'email is off' };
  const secret = process.env.BETTER_AUTH_SECRET ?? '';
  if (secret.length < 32) {
    // Unsubscribe links cannot be verified without it, so send no report rather than links that fail.
    console.warn('[week] BETTER_AUTH_SECRET is missing or shorter than 32 characters: Monday reports skipped');
    return { ...out, reason: 'no signing secret' };
  }

  const week = addDays(weekOf(today), -7);
  const base = authBaseUrl();
  const max = opts.maxPerRun ?? REPORTS_PER_RUN;
  const clock = opts.clock ?? Date.now;
  const deadline = opts.deadlineMs ?? clock() + 240_000;
  // Everyone this run has already looked at: a send that failed now waits for a later run.
  const tried: string[] = [];
  const more = () => out.sent + out.failed < max && clock() < deadline;

  while (more()) {
    const { rows } = await db.query<{ id: string; name: string; email: string }>(
      `select u.id, u.name, u.email from "user" u
       where u.email not like $3
         and exists (select 1 from px_played_day p where p.user_id = u.id and p.day >= $1::date and p.day < $2::date)
         and coalesce((select s.email_report from px_week_settings s where s.user_id = u.id), true)
         and not exists (select 1 from px_report_send r where r.user_id = u.id and r.week = $1::date
                         and (not (r.status = 'failed' or (r.status = 'sending' and r.updated_at < now() - interval '1 hour'))
                              or r.attempts >= $5))
         and u.id <> all($6::text[])
       order by u.id limit $4`,
      [week, addDays(week, 7), `%@${PASSKEY_EMAIL_DOMAIN}`, PAGE, MAX_ATTEMPTS, tried],
    );
    if (rows.length === 0) break;
    for (const u of rows) {
      if (!more()) break;
      tried.push(u.id);
      const claim = await db.query(
        `insert into px_report_send (user_id, week, status) values ($1, $2::date, 'sending')
         on conflict (user_id, week) do update set status = 'sending', attempts = px_report_send.attempts + 1, updated_at = now()
           where (px_report_send.status = 'failed'
                  or (px_report_send.status = 'sending' and px_report_send.updated_at < now() - interval '1 hour'))
             and px_report_send.attempts < $3
         returning user_id`,
        [u.id, week, MAX_ATTEMPTS],
      );
      if (claim.rowCount === 0) continue;
      const settings = await readSettings(db, u.id);
      const { tallies } = await loadTallies(db, u.id, today, settings.goal);
      const report = await reportFor(db, u.id, week, tallies);
      if (!report) {
        await markReport(db, u.id, week, 'skipped');
        out.skipped += 1;
        continue;
      }
      const links = unsubscribeUrls(base, u.id, secret);
      const mail = weekReportEmail({
        to: u.email,
        firstName: u.name.split(/\s+/)[0] ?? '',
        report,
        openUrl: `${base}/predict?from=report`,
        unsubscribeUrl: links.page,
        oneClickUrl: links.oneClick,
      });
      try {
        await sendEmail(mail);
        await markReport(db, u.id, week, 'sent');
        out.sent += 1;
      } catch (err) {
        // A code only: mailer messages can carry the recipient's address.
        console.error('[week] report email failed', mailErrorCode(err));
        await markReport(db, u.id, week, 'failed');
        out.failed += 1;
      }
    }
  }
  return out;
}

export interface PushRun {
  sent: number;
  gone: number;
  considered: number;
  /** Students whose turn threw; the run went on without them. */
  errors: number;
}

export async function sendDailyPushes(db: Pool, nowMs: number, opts: JobClock = {}): Promise<PushRun> {
  const out: PushRun = { sent: 0, gone: 0, considered: 0, errors: 0 };
  // Without VAPID keys nothing can go out: write no log rows and move no alarm marker.
  if (!pushConfigured()) return out;
  const today = dayKeyOf(nowMs);
  const week = weekOf(today);
  const clock = opts.clock ?? Date.now;
  const deadline = opts.deadlineMs ?? clock() + 90_000;
  const { rows: users } = await db.query<{ user_id: string }>(
    'select distinct user_id from px_push_sub order by user_id limit 5000',
  );
  for (const { user_id: userId } of users) {
    if (clock() >= deadline) break;
    out.considered += 1;
    try {
      await pushOne(db, userId, nowMs, today, week, out);
    } catch (err) {
      out.errors += 1;
      console.error('[push] one student failed', (err as { code?: unknown } | null)?.code ?? 'error');
    }
  }
  return out;
}

async function pushOne(db: Pool, userId: string, nowMs: number, today: string, week: string, out: PushRun): Promise<void> {
  {
    const settings = await readSettings(db, userId);
    if (!settings.pushStreak && !settings.pushAlarm) return;
    const { rows: log } = await db.query<{ last_day: string | null; streak_sent: boolean }>(
      `select to_char(max(day), 'YYYY-MM-DD') as last_day,
              coalesce(bool_or(kind = 'streak' and day >= $2::date), false) as streak_sent
       from px_push_log where user_id = $1`,
      [userId, week],
    );
    const lastSentDay = log[0]?.last_day ?? null;
    if (lastSentDay === today) return;

    let risk = false;
    let needed = 0;
    let streakWeeks = 0;
    if (settings.pushStreak) {
      const { tallies, days } = await loadTallies(db, userId, today, settings.goal);
      const current = tallies.find((t) => t.week === week);
      const goal = current?.goal ?? settings.goal;
      const daysThisWeek = current?.days ?? 0;
      needed = goal - daysThisWeek;
      streakWeeks = computeStreak(tallies, week).throughLastWeek;
      risk = streakAtRisk({
        today,
        goal,
        daysThisWeek,
        playedToday: days.includes(today),
        streakWeeks,
        sentThisWeek: log[0]?.streak_sent ?? false,
      });
    }

    let alarm: AwayAlarm | null = null;
    if (settings.pushAlarm && !risk) {
      const { rows } = await db.query<{ data: unknown; seen: string | null }>(
        `select l.data, (select s.alarm_seen_ms from px_week_settings s where s.user_id = l.user_id)::text as seen
         from px_living_plant l where l.user_id = $1`,
        [userId],
      );
      const save = parseLivingSave(rows[0]?.data);
      if (save) alarm = newAlarmSince(save, nowMs, Number(rows[0]?.seen ?? 0));
    }

    const kind = pickNotification({
      today,
      lastSentDay,
      prefs: { streak: settings.pushStreak, alarm: settings.pushAlarm },
      streakRisk: risk,
      newAlarm: alarm !== null,
    });
    if (!kind) return;
    // The daily cap: whoever inserts today's row sends; anyone else does nothing.
    const claim = await db.query(
      `insert into px_push_log (user_id, day, kind) values ($1, $2::date, $3)
       on conflict (user_id, day) do nothing returning user_id`,
      [userId, today, kind],
    );
    if (claim.rowCount === 0) return;
    const message = kind === 'streak' || !alarm ? streakMessage({ needed, streakWeeks }) : alarmMessage({ tag: alarm.tag, kind: alarm.kind });
    if (kind === 'alarm' && alarm) {
      await db.query(
        `insert into px_week_settings (user_id, alarm_seen_ms) values ($1, $2)
         on conflict (user_id) do update set alarm_seen_ms = excluded.alarm_seen_ms`,
        [userId, Math.round(alarm.raisedMs)],
      );
    }
    const { rows: subs } = await db.query<PushTarget>('select endpoint, p256dh, auth from px_push_sub where user_id = $1', [
      userId,
    ]);
    for (const s of subs) {
      const result = await sendPush(s, message);
      if (result === 'sent') out.sent += 1;
      if (result === 'gone') {
        await db.query('delete from px_push_sub where endpoint = $1', [s.endpoint]);
        out.gone += 1;
      }
    }
  }
}

/** Vercel sends `Authorization: Bearer <CRON_SECRET>` when the CRON_SECRET setting exists. */
export function cronAuthorized(header: string | null, secret: string | undefined): boolean {
  const s = (secret ?? '').trim();
  if (s.length < 16 || !header) return false;
  const want = Buffer.from(`Bearer ${s}`);
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}
