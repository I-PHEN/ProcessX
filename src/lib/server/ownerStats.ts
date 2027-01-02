/**
 * The owner's numbers, counted from our own visit table, with the owner's own visits left out.
 * Days are UTC, which is Ghana's own time.
 */
import type { Pool } from 'pg';
import { DEVICES, LAB_IDS, type Device, type LabId } from '@/lib/feedback/rules';
import { NO_TOTALS, spans, type FeedbackItem, type Range, type Span, type Totals } from '@/lib/owner/rules';
import { peopleAndFeatures, USE_DAYS, type OwnerUse, type UseRow } from '@/lib/owner/use';
import { addDays } from '@/lib/week/rules';
import { isMine, newestFeedback, OWN } from './feedbackStore';

/**
 * `who` is one person: an account on all its devices, or a device that never signed in. A device where
 * exactly one account has signed in is that person's while signed out too; a shared computer is nobody's.
 */
const VISITS = `${OWN},
  one_user as (select vid, min(user_id) as user_id from px_event where user_id is not null group by vid having count(distinct user_id) = 1),
  ev as (select coalesce(e.user_id, u.user_id, e.vid::text) as who, e.name, e.props, e.at, (e.at at time zone 'UTC')::date as day
    from px_event e left join one_user u on u.vid = e.vid where not ${isMine('e')})`;
/** A number a visitor sent, kept small: nothing made up may break the page. */
const small = (key: string) => `case when jsonb_typeof(props->'${key}') = 'number' then least(greatest((props->>'${key}')::numeric, 0), 99)::int end`;
/** Older story events say "plant": "pg"; the first questions to Gibbs were counted only in the plant. */
const LAB = `case coalesce(props->>'lab', props->>'plant', case when name = 'ask_gibbs' then 'plant' end)
  when 'pg' then 'plant' else coalesce(props->>'lab', props->>'plant', case when name = 'ask_gibbs' then 'plant' end) end`;

/** The same sums for any number of spans at once. */
export async function totalsFor<K extends string>(db: Pool, owners: readonly string[], wanted: Record<K, Span>): Promise<Record<K, Totals>> {
  const keys = Object.keys(wanted) as K[];
  const args = [owners, keys, keys.map((k) => wanted[k].from), keys.map((k) => wanted[k].to)];
  const SPAN = 'span as (select * from unnest($2::text[], $3::date[], $4::date[]) as t(key, from_day, to_day))';
  const [people, events, others] = await Promise.all([
    db.query<{ key: K; people: number; back: number }>(
      `with ${VISITS}, ${SPAN},
         days as (select distinct who, day from ev),
         firsts as (select who, min(day) as first_day from days group by who)
       select s.key, count(distinct d.who)::int as people, (count(distinct d.who) filter (where d.day > f.first_day))::int as back
       from span s join days d on d.day >= s.from_day and d.day < s.to_day join firsts f on f.who = d.who
       group by s.key`,
      args,
    ),
    db.query<{ key: K; name: string; n: number }>(
      `with ${VISITS}, ${SPAN}
       select s.key, ev.name, count(*)::int as n
       from span s join ev on ev.day >= s.from_day and ev.day < s.to_day
       where ev.name in ('lab_opened', 'walkthrough_start', 'walkthrough_complete', 'fix_solved', 'prove_answered', 'ask_gibbs')
       group by s.key, ev.name`,
      args,
    ),
    db.query<{ key: K; signups: number; yes: number; no: number }>(
      `with ${OWN}, ${SPAN}
       select s.key,
         (select count(*)::int from "user" u where u.id not in (select id from own)
            and (u."createdAt" at time zone 'UTC')::date >= s.from_day and (u."createdAt" at time zone 'UTC')::date < s.to_day) as signups,
         fb.yes, fb.no
       from span s cross join lateral (
         select (count(*) filter (where answer = 'yes'))::int as yes, (count(*) filter (where answer = 'no'))::int as no from px_feedback x
         where not ${isMine('x')}
           and (x.at at time zone 'UTC')::date >= s.from_day and (x.at at time zone 'UTC')::date < s.to_day) fb`,
      args,
    ),
  ]);
  const out = Object.fromEntries(keys.map((k) => [k, { ...NO_TOTALS }])) as Record<K, Totals>;
  for (const r of people.rows) Object.assign(out[r.key], { people: r.people, cameBack: r.back });
  const FIELD: Record<string, keyof Totals> = {
    lab_opened: 'labsOpened',
    walkthrough_start: 'storiesStarted',
    walkthrough_complete: 'storiesFinished',
    fix_solved: 'fixSolved',
    prove_answered: 'proveAnswered',
    ask_gibbs: 'gibbsQuestions',
  };
  for (const r of events.rows) out[r.key][FIELD[r.name]] = r.n;
  for (const r of others.rows) Object.assign(out[r.key], { signUps: r.signups, madeSense: r.yes, notReally: r.no });
  return out;
}

export interface LabCounts {
  lab: LabId;
  /** People, each counted once. */
  opened: number;
  started: number;
  finished: number;
  /** Things done, every one counted. */
  fix: number;
  prove: number;
  proveFinished: number;
  gibbs: number;
  /** Where most of the people who left the story stopped. */
  stop: { step: number; of: number; people: number } | null;
}

async function labCounts(db: Pool, owners: readonly string[], span: Span): Promise<LabCounts[]> {
  const LABS = `with ${VISITS}, l as (select who, name, props, ${LAB} as lab from ev where day >= $2::date and day < $3::date)`;
  const args = [owners, span.from, span.to, LAB_IDS];
  const counts = db.query<Omit<LabCounts, 'stop'>>(
    `${LABS}
     select lab,
       (count(distinct who) filter (where name = 'lab_opened'))::int as opened,
       (count(distinct who) filter (where name = 'walkthrough_start'))::int as started,
       (count(distinct who) filter (where name = 'walkthrough_complete'))::int as finished,
       (count(*) filter (where name = 'fix_solved'))::int as fix,
       (count(*) filter (where name = 'prove_answered'))::int as prove,
       (count(distinct who) filter (where name = 'prove_finished'))::int as "proveFinished",
       (count(*) filter (where name = 'ask_gibbs'))::int as gibbs
     from l where lab = any($4::text[]) group by lab`,
    args,
  );
  const stops = db.query<{ lab: LabId; step: number; of: number; people: number }>(
    `${LABS},
     far as (select lab, who, max(${small('step')}) as step, max(${small('of')}) as of, bool_or(name = 'walkthrough_complete') as done
       from l where lab = any($4::text[]) and name in ('story_step', 'walkthrough_complete') group by lab, who)
     select distinct on (lab) lab, step, max(of) as of, count(*)::int as people
     from far where not done and step > 0 and of >= step group by lab, step order by lab, people desc, step`,
    args,
  );
  const by = new Map((await counts).rows.map((r) => [r.lab, r]));
  const stop = new Map((await stops).rows.map(({ lab, ...s }) => [lab, s]));
  return LAB_IDS.map((lab) => ({ ...(by.get(lab) ?? { lab, opened: 0, started: 0, finished: 0, fix: 0, prove: 0, proveFinished: 0, gibbs: 0 }), stop: stop.get(lab) ?? null }));
}

/** Who used what, day by day. People are numbered in the order they first came, so a number stays theirs. */
async function whoUsedWhat(db: Pool, owners: readonly string[], today: string): Promise<OwnerUse> {
  const from = addDays(today, 1 - USE_DAYS);
  const PEOPLE = `${VISITS}, numbered as (select who, min(day) as first_day, (row_number() over (order by min(at), who))::int as no from ev group by who)`;
  const [rows, devices] = await Promise.all([
    db.query<UseRow>(
      `with ${PEOPLE}
       select n.no, to_char(n.first_day, 'YYYY-MM-DD') as "firstDay", to_char(ev.day, 'YYYY-MM-DD') as day, ev.name, ${LAB} as lab,
         count(*)::int as n, max(${small('step')}) as step, max(${small('of')}) as of
       from ev join numbered n on n.who = ev.who where ev.day >= $2::date and ev.day <= $3::date
       group by n.no, n.first_day, ev.day, ev.name, ${LAB} order by n.no, ev.day, min(ev.at)`,
      [owners, from, today],
    ),
    db.query<{ no: number; device: Device }>(
      `with ${PEOPLE} select n.no, props->>'device' as device from ev join numbered n on n.who = ev.who
       where props->>'device' = any($2::text[]) and ev.day <= $3::date group by 1, 2 order by n.no, min(ev.at)`,
      [owners, DEVICES, today],
    ),
  ]);
  const has = new Map<number, Device[]>();
  for (const d of devices.rows) has.set(d.no, [...(has.get(d.no) ?? []), d.device]);
  return peopleAndFeatures(rows.rows, has, { from, today });
}

export const TREND_DAYS = 28;

async function peoplePerDay(db: Pool, owners: readonly string[], today: string): Promise<Array<{ day: string; people: number }>> {
  const from = addDays(today, 1 - TREND_DAYS);
  const { rows } = await db.query<{ day: string; people: number }>(
    `with ${VISITS} select to_char(day, 'YYYY-MM-DD') as day, count(distinct who)::int as people from ev where day >= $2::date group by day`,
    [owners, from],
  );
  const by = new Map(rows.map((r) => [r.day, r.people]));
  return Array.from({ length: TREND_DAYS }, (_, i) => addDays(from, i)).map((day) => ({ day, people: by.get(day) ?? 0 }));
}

export interface OwnerData {
  today: string;
  range: Range;
  onlyNotReally: boolean;
  totals: Record<'today' | Range, Totals>;
  days: Array<{ day: string; people: number }>;
  labs: LabCounts[];
  /** The first day labs, Fix and Prove were counted; null until the first one is. */
  labsSince: string | null;
  use: OwnerUse;
  feedback: FeedbackItem[];
}

export const FEEDBACK_SHOWN = 60;

export async function ownerData(db: Pool, owners: readonly string[], o: { today: string; range: Range; onlyNotReally: boolean }): Promise<OwnerData> {
  const all = spans(o.today);
  const [totals, days, labs, since, use, feedback] = await Promise.all([
    totalsFor(db, owners, all),
    peoplePerDay(db, owners, o.today),
    labCounts(db, owners, all[o.range]),
    db.query<{ day: string | null }>(`select to_char(min(at) at time zone 'UTC', 'YYYY-MM-DD') as day from px_event where name = 'lab_opened'`),
    whoUsedWhat(db, owners, o.today),
    newestFeedback(db, owners, { limit: FEEDBACK_SHOWN, onlyNotReally: o.onlyNotReally }),
  ]);
  return { ...o, totals, days, labs, labsSince: since.rows[0]?.day ?? null, use, feedback };
}
