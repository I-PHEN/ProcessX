/** Feedback in our own database: saving it, and reading the newest for the owner. */
import type { Pool } from 'pg';
import { isLabId, LAB_NAMES, labOfPage, type FormFeedback, type MomentAnswer } from '@/lib/feedback/rules';
import type { FeedbackItem, Span } from '@/lib/owner/rules';

/**
 * The owners (`$1` is their addresses) and the devices they have signed in on. What is done as an
 * owner, or signed out on an owner's device, is a test and never counted.
 */
export const OWN = `
  own as (select id from "user" where "emailVerified" and lower(email) = any($1::text[])),
  own_vid as (select distinct vid from px_event where user_id in (select id from own))`;
export const isMine = (t: string) => `(case when ${t}.user_id is null then ${t}.vid in (select vid from own_vid) else ${t}.user_id in (select id from own) end)`;

/** Saves the answer; the same id again only adds the line that was missing. */
export async function saveMoment(db: Pool, m: MomentAnswer, userId: string | null): Promise<void> {
  await db.query(
    `insert into px_feedback (id, kind, vid, user_id, lab, after, item, answer, message, device)
     values ($1, 'moment', $2, $3, $4, $5, $6, $7, $8, $9)
     on conflict (id) do update set message = excluded.message
       where px_feedback.kind = 'moment' and px_feedback.vid = excluded.vid and px_feedback.message is null
         and px_feedback.at > now() - interval '1 hour'`,
    [m.id, m.vid, userId, m.lab, m.after, m.item || null, m.answer, m.message || null, m.device],
  );
}

/** False when this very message is already saved. */
export async function saveForm(db: Pool, f: FormFeedback, userId: string | null): Promise<boolean> {
  const res = await db.query(
    `insert into px_feedback (id, kind, vid, user_id, lab, unit, page, rating, message, contact, device)
     values ($1, 'form', $2, $3, $4, $5, $6, $7, $8, $9, $10) on conflict (id) do nothing`,
    [f.id, f.vid, userId, labOfPage(f.page), f.unit || null, f.page || null, f.rating ?? null, f.message, f.contact || null, f.device],
  );
  return res.rowCount === 1;
}

const PLACES: Record<string, string> = { Cover: 'The cover', HOME: 'Me' };

interface Row {
  id: string;
  kind: 'moment' | 'form';
  at: Date;
  lab: string | null;
  unit: string | null;
  after: 'story' | 'fix' | null;
  answer: 'yes' | 'no' | null;
  rating: number | null;
  message: string | null;
  contact: string | null;
  device: string | null;
  mine: boolean;
}

/** Newest first. The owner's own rows are marked, so a test shows up but is not taken for a student. */
export async function newestFeedback(
  db: Pool,
  owners: readonly string[],
  o: { limit: number; onlyNotReally?: boolean; span?: Span; withoutMine?: boolean },
): Promise<FeedbackItem[]> {
  const { rows } = await db.query<Row>(
    `with ${OWN}, f as (select x.*, ${isMine('x')} as mine from px_feedback x)
     select id, kind, at, lab, unit, after, answer, rating, message, contact, device, mine from f
     where ($2::boolean is not true or answer = 'no')
       and ($3::date is null or at >= $3::date::timestamp at time zone 'UTC')
       and ($4::date is null or at < $4::date::timestamp at time zone 'UTC')
       and ($5::boolean is not true or not mine)
     order by at desc, id limit $6`,
    [owners, o.onlyNotReally ?? false, o.span?.from ?? null, o.span?.to ?? null, o.withoutMine ?? false, o.limit],
  );
  return rows.map(({ lab, unit, at, ...r }) => ({
    ...r,
    at: at.toISOString(),
    where: isLabId(lab) ? LAB_NAMES[lab] : unit ? (PLACES[unit] ?? unit) : 'ProcessX',
  }));
}
