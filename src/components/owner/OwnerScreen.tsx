'use client';

import { Fragment, useCallback, useRef, useState, type ReactNode } from 'react';
import { C } from '@/lib/design/tokens';
import { LAB_NAMES } from '@/lib/feedback/rules';
import type { LabCounts, OwnerData } from '@/lib/server/ownerStats';
import { dayWords, feedbackTitle, peopleSentence, type FeedbackItem, type Range, type Totals } from '@/lib/owner/rules';
import { weekLabel } from '@/lib/week/rules';
import { FeatureUse } from './FeatureUse';

const RANGE_WORDS: Record<Range, string> = { week: 'This week', month: 'This month', all: 'All time' };
const CARD = { backgroundColor: C.bgElevated, borderColor: C.glassBorder };
const num = (n: number) => n.toLocaleString('en-US');
const count = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** The owner's page: is anybody using it, what do they do, and what do they say. */
export function OwnerScreen({ first }: { first: OwnerData }) {
  const [data, setData] = useState(first);
  const [asked, setAsked] = useState({ range: first.range, onlyNotReally: first.onlyNotReally });
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const turn = useRef(0);

  const load = useCallback(async (next: { range: Range; onlyNotReally: boolean }) => {
    const mine = ++turn.current;
    setAsked(next);
    setState('loading');
    try {
      const res = await fetch(`/api/owner?range=${next.range}${next.onlyNotReally ? '&only=no' : ''}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const fresh = (await res.json()) as OwnerData;
      if (mine !== turn.current) return;
      setData(fresh);
      setState('idle');
    } catch {
      if (mine === turn.current) setState('failed');
    }
  }, []);

  const { totals } = data;
  const now = totals[data.range];
  // The last numbers stay, a little faded, until the new ones are here.
  const waiting = { opacity: state === 'loading' ? 0.55 : 1, transition: 'opacity 150ms' };

  return (
    <div className="min-h-dvh" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <main className="mx-auto max-w-[1080px] px-4 pb-16 pt-6 sm:px-6 md:pt-10">
        <p className="text-[13px]" style={{ color: C.textMuted }}>
          ProcessX, for the owner. Your own visits are not counted.
        </p>
        <h1 className="mt-2 max-w-[22ch] text-[32px] leading-[1.12] tracking-tight md:max-w-none md:text-[42px]" style={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 500 }}>
          {peopleSentence(totals.week, 'this week')}
        </h1>
        {state === 'failed' && (
          <p role="alert" className="mt-3 text-[14px]" style={{ color: C.statusWarning }}>
            The numbers could not be loaded.{' '}
            <button type="button" onClick={() => void load(asked)} className="focus-ring rounded font-semibold underline">
              Try again
            </button>
          </p>
        )}

        <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10">
          <div className="min-w-0 space-y-8">
            <People totals={totals} />
            <Days days={data.days} />
            <FeatureUse use={data.use} since={data.labsSince} />
          </div>

          <section aria-labelledby="said" className="min-w-0 lg:row-span-2" style={waiting}>
            <Heading id="said" title="What they say">
              <Choice
                label="Which feedback"
                options={[['all', 'All'], ['no', 'Not really']]}
                value={asked.onlyNotReally ? 'no' : 'all'}
                onChange={(v) => void load({ ...asked, onlyNotReally: v === 'no' })}
              />
            </Heading>
            <Sense yes={totals.all.madeSense} no={totals.all.notReally} />
            <Said items={data.feedback} onlyNotReally={data.onlyNotReally} today={data.today} />
          </section>

          <section aria-labelledby="did" className="min-w-0" style={waiting}>
            <Heading id="did" title="What they do">
              <Choice
                label="Which days"
                options={(Object.keys(RANGE_WORDS) as Range[]).map((r) => [r, RANGE_WORDS[r]])}
                value={asked.range}
                onChange={(range) => void load({ ...asked, range })}
              />
            </Heading>
            <Done totals={now} />
            <Labs labs={data.labs} since={data.labsSince} />
          </section>
        </div>
      </main>
    </div>
  );
}

function Heading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h2 id={id} className="text-[18px] font-bold tracking-tight">
        {title}
      </h2>
      {children}
    </div>
  );
}

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: ReadonlyArray<readonly [T, string]>; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-full border p-0.5" style={CARD}>
      {options.map(([id, words]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => id !== value && onChange(id)}
          className="focus-ring h-8 rounded-full px-3 text-[13px] font-semibold"
          style={{ backgroundColor: id === value ? C.accentPrimary : 'transparent', color: id === value ? C.onAccentPrimary : C.textSecondary }}
        >
          {words}
        </button>
      ))}
    </div>
  );
}

function People({ totals }: { totals: OwnerData['totals'] }) {
  const cols = [
    ['Today', totals.today],
    ['This week', totals.week],
    ['This month', totals.month],
  ] as const;
  const rows: Array<[string, keyof Totals]> = [
    ['People', 'people'],
    ['Came back', 'cameBack'],
    ['Signed up', 'signUps'],
  ];
  return (
    <table className="w-full text-left">
      <caption className="sr-only">People, by day, week and month</caption>
      <thead>
        <tr className="text-[13px]" style={{ color: C.textSecondary }}>
          <th className="w-[31%] pb-2 font-normal" />
          {cols.map(([name]) => (
            <th key={name} scope="col" className="pb-2 text-right font-medium">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, key], i) => (
          <tr key={key} className="border-t" style={{ borderColor: C.glassBorder }}>
            <th scope="row" className="py-2.5 text-[14.5px] font-semibold">
              {name}
            </th>
            {cols.map(([col, t]) => (
              <td key={col} className={`py-2.5 text-right tabular-nums ${i === 0 ? 'text-[26px] font-bold leading-none md:text-[30px]' : 'text-[18px] font-semibold'}`} style={{ color: t[key] === 0 ? C.textMuted : C.textPrimary }}>
                {num(t[key])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One bar a day for four weeks; Mondays are named, and any day can be read by touching it. */
function Days({ days }: { days: OwnerData['days'] }) {
  const [picked, setPicked] = useState<number | null>(null);
  const top = Math.max(1, ...days.map((d) => d.people));
  const last = days.length - 1;
  const shown = days[picked ?? last];
  return (
    <section aria-labelledby="days">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="days" className="text-[18px] font-bold tracking-tight">
          People each day
        </h2>
        <p className="text-[13.5px]" style={{ color: C.textSecondary }} aria-live="polite">
          {picked === null || picked === last ? 'Today' : dayWords(shown.day)}: <strong style={{ color: C.textPrimary }}>{num(shown.people)}</strong>
        </p>
      </div>
      <div className="mt-3 flex gap-2">
        <div className="flex h-[120px] flex-col justify-between text-right text-[11.5px] tabular-nums" style={{ color: C.textMuted }} aria-hidden="true">
          <span className="-mt-2">{num(top)}</span>
          <span className="-mb-2">0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex h-[120px] items-stretch border-b border-t" style={{ borderColor: C.glassBorder }} onPointerLeave={() => setPicked(null)}>
            {days.map((d, i) => (
              <button
                key={d.day}
                type="button"
                aria-label={`${dayWords(d.day)}: ${count(d.people, 'person', 'people')}`}
                onPointerEnter={() => setPicked(i)}
                onFocus={() => setPicked(i)}
                onBlur={() => setPicked(null)}
                onClick={() => setPicked(i)}
                className="focus-ring flex min-w-0 flex-1 items-end justify-center px-px"
              >
                <span
                  className="block w-full max-w-[18px] rounded-t-[4px]"
                  style={{ height: d.people ? `max(3px, ${(d.people / top) * 100}%)` : 0, backgroundColor: C.accentPrimary, opacity: picked === null || picked === i ? 1 : 0.45 }}
                />
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex text-[11.5px]" style={{ color: C.textMuted }} aria-hidden="true">
            {days.map((d) => (
              <span key={d.day} className="relative h-4 min-w-0 flex-1">
                {new Date(`${d.day}T00:00:00Z`).getUTCDay() === 1 && <span className="absolute left-0 whitespace-nowrap">{weekLabel(d.day)}</span>}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Done({ totals: t }: { totals: Totals }) {
  const lines: Array<[string, string]> = [
    ['Stories', `${num(t.storiesStarted)} started, ${num(t.storiesFinished)} finished`],
    ['Fix cases solved', num(t.fixSolved)],
    ['Prove questions answered', num(t.proveAnswered)],
    ['Questions to Gibbs', num(t.gibbsQuestions)],
  ];
  return (
    <dl className="mt-3 grid gap-x-8 sm:grid-cols-2">
      {lines.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-3 border-t py-2" style={{ borderColor: C.glassBorder }}>
          <dt className="text-[14px]" style={{ color: C.textSecondary }}>
            {k}
          </dt>
          <dd className="text-[15px] font-semibold tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Each lab: how many people opened it, as a bar, and what became of them, in words. */
function Labs({ labs, since }: { labs: LabCounts[]; since: string | null }) {
  const top = Math.max(1, ...labs.map((l) => l.opened));
  return (
    <div className="mt-6">
      <h3 className="text-[15px] font-bold">People in each lab</h3>
      <p className="mt-0.5 text-[13px]" style={{ color: C.textMuted }}>
        {since ? `Labs opened, Fix and Prove have been counted since ${weekLabel(since)}. Stories were counted before that.` : 'Labs opened, Fix and Prove are counted from the next visit on.'}
      </p>
      <ul className="mt-3 space-y-3.5">
        {labs.map((l) => {
          const extra = [
            l.stop && `${num(l.stop.people)} stopped at step ${l.stop.step} of ${l.stop.of}`,
            l.fix > 0 && count(l.fix, 'Fix case'),
            l.prove > 0 && `${count(l.prove, 'Prove question')}${l.proveFinished > 0 ? ` (${num(l.proveFinished)} finished it all)` : ''}`,
            l.gibbs > 0 && `${count(l.gibbs, 'question')} to Gibbs`,
          ].filter(Boolean);
          const story = l.started > 0 || l.finished > 0 ? `Story: ${num(l.started)} started, ${num(l.finished)} finished` : l.opened > 0 ? 'Nobody started the story' : 'No visits';
          return (
            <li key={l.lab} className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 sm:grid-cols-[128px_minmax(0,1fr)]">
              <span className="text-[14.5px] font-semibold">{LAB_NAMES[l.lab]}</span>
              <span className="flex items-center gap-2" title={`${LAB_NAMES[l.lab]}: opened by ${count(l.opened, 'person', 'people')}`}>
                <span className="block h-3 rounded-r-[4px]" style={{ width: l.opened ? `max(4px, calc(${(l.opened / top) * 100}% - 40px))` : 0, backgroundColor: C.accentPrimary }} />
                <span className="text-[14px] font-semibold tabular-nums" style={{ color: l.opened ? C.textPrimary : C.textMuted }}>
                  <span className="sr-only">Opened by </span>
                  {num(l.opened)}
                </span>
              </span>
              <span className="col-start-2 text-[13px] leading-snug" style={{ color: C.textSecondary }}>
                {[story, ...extra].map((words, i) => (
                  <Fragment key={i}>
                    {i > 0 && ' · '}
                    <span className="whitespace-nowrap">{words}</span>
                  </Fragment>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "Did that make sense?", as one bar split in two; the words carry it, not the colours. */
function Sense({ yes, no }: { yes: number; no: number }) {
  const all = yes + no;
  if (all === 0) return null;
  return (
    <div className="mt-3">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {yes > 0 && <span style={{ flexGrow: yes, backgroundColor: C.statusSuccess }} />}
        {no > 0 && <span style={{ flexGrow: no, backgroundColor: C.statusWarning }} />}
      </div>
      <p className="mt-1.5 flex justify-between gap-3 text-[13px]" style={{ color: C.textSecondary }}>
        <span>{num(yes)} said it made sense</span>
        <span>{num(no)} said not really</span>
      </p>
    </div>
  );
}

function whenWords(at: string, today: string): string {
  const day = at.slice(0, 10);
  const ago = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  return ago <= 0 ? `today, ${at.slice(11, 16)}` : ago === 1 ? 'yesterday' : weekLabel(day);
}

/** Enough to see at a glance; the rest is one tap away, so the numbers below stay in reach on a phone. */
const FIRST_SHOWN = 8;

function Said({ items, onlyNotReally, today }: { items: FeedbackItem[]; onlyNotReally: boolean; today: string }) {
  const [everything, setEverything] = useState(false);
  if (items.length === 0) {
    return (
      <p className="mt-4 text-[14px] leading-relaxed" style={{ color: C.textSecondary }}>
        {onlyNotReally ? 'Nobody has said "not really" yet.' : 'Nothing yet. Students are asked once in each lab, after a story or a Fix case.'}
      </p>
    );
  }
  return (
    <>
    <ul className="mt-4 space-y-2.5">
      {(everything ? items : items.slice(0, FIRST_SHOWN)).map((f) => (
        <li key={f.id} className="rounded-2xl border px-3.5 py-3" style={CARD}>
          <p className="text-[14px] font-semibold leading-snug" style={{ color: f.answer === 'no' ? C.statusWarning : C.textPrimary }}>
            {feedbackTitle(f)}
          </p>
          {f.message && <p className="mt-1 whitespace-pre-wrap break-words text-[14.5px] leading-relaxed">{f.message}</p>}
          {f.contact && (
            <p className="mt-1.5 break-words text-[13.5px]">
              <span style={{ color: C.textSecondary }}>Reply to: </span>
              {f.contact}
            </p>
          )}
          <p className="mt-1 text-[12.5px]" style={{ color: C.textMuted }}>
            {[whenWords(f.at, today), f.device, f.mine && 'your own, not counted'].filter(Boolean).join(' · ')}
          </p>
        </li>
      ))}
    </ul>
    {!everything && items.length > FIRST_SHOWN && (
      <button type="button" onClick={() => setEverything(true)} className="focus-ring mt-3 h-10 w-full rounded-full border text-[13.5px] font-semibold" style={CARD}>
        Show {num(items.length - FIRST_SHOWN)} more
      </button>
    )}
    </>
  );
}
