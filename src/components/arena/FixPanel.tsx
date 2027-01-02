'use client';

import { useState } from 'react';
import { CheckCircle2, ChevronRight, Lightbulb, X, XCircle } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { capital, theName } from '@/lib/arena/partNotes';
import { checkUsd, clearingParts, clears, HINT_HOURS, hintUsd, hourUsd, innocents, OPEN_HOURS, reading, usd, wrongFix, type Way } from '@/lib/fix/cost';
import type { FixController } from '@/lib/fix/useFix';

const PILL = 'focus-ring hover-band inline-flex h-10 items-center justify-center gap-1.5 rounded-full border px-4 text-[13.5px] font-semibold disabled:opacity-45';
const MAIN = { borderColor: C.accentPrimary, backgroundColor: C.accentPrimary, color: C.onAccentPrimary };
const QUIET = { borderColor: C.glassBorder, color: C.textPrimary };
const CARD = { borderColor: C.glassBorder, backgroundColor: C.bgElevated };

const AGAINST: Record<Way, string> = { same: 'the same as on a good day', higher: 'higher than on a good day', lower: 'lower than on a good day', different: 'not what it is on a good day' };

type Props<I extends object, R> = { fix: FixController<I, R> };

/** Fix's own drawer: the list of cases, the case being worked on, and how it went. */
export function FixPanel<I extends object, R>({ fix, onClose }: Props<I, R> & { onClose: () => void }) {
  return (
    <aside
      className="glass-strong absolute inset-x-2 bottom-2 top-[94px] z-30 flex flex-col overflow-hidden rounded-[22px] sm:top-[56px] md:inset-x-auto md:bottom-3 md:right-3 md:top-[58px] md:w-[372px] xl:w-[392px]"
      aria-label="Fix"
      data-testid="fix-panel"
      style={{ color: C.textPrimary }}
    >
      <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5" style={{ borderColor: C.glassBorder }}>
        {fix.open ? (
          <button type="button" onClick={fix.closeCase} className="focus-ring rounded text-[13px] font-semibold" style={{ color: C.accentPrimary }}>
            All cases
          </button>
        ) : (
          <p className="text-[13px] font-semibold" style={{ color: C.accentPrimary }}>
            {Object.keys(fix.best).length} of {fix.cases.length} solved
          </p>
        )}
        <div className="flex items-center gap-2">
          <Spent fix={fix} />
          <button type="button" onClick={onClose} aria-label="Close" className="focus-ring hover-band rounded-full p-1.5" style={{ color: C.textSecondary }}>
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div key={`${fix.open?.id}/${fix.phase}`} data-fix-scroll className="min-h-0 flex-1 overflow-y-auto px-4 py-3 pb-[120px] md:pb-4">
        {fix.phase === 'list' ? <List fix={fix} /> : fix.phase === 'done' ? <Done fix={fix} /> : <Looking fix={fix} />}
      </div>
    </aside>
  );
}

/** The one small number: what this case has cost so far. */
function Spent<I extends object, R>({ fix }: Props<I, R>) {
  if (!fix.open || !fix.cost || fix.phase === 'done') return null;
  if (fix.free) return <span className="text-[12.5px]" style={{ color: C.textMuted }}>Practice, no money</span>;
  return (
    <span className="text-[12.5px]" style={{ color: C.textSecondary }}>
      Spent <strong className="text-[14px] tabular-nums" style={{ color: C.textPrimary }}>{usd(fix.cost.totalUsd)}</strong>
    </span>
  );
}

function List<I extends object, R>({ fix }: Props<I, R>) {
  return (
    <ol className="space-y-2">
      {fix.cases.map((c, i) => {
        const best = fix.best[c.id];
        return (
          <li key={c.id}>
            <button type="button" onClick={() => fix.openCase(c.id)} className="focus-ring hover-band flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left" style={CARD}>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold leading-snug">{c.title}</span>
                <span className="block text-[13px] leading-snug" style={{ color: C.textSecondary }}>{c.headline}</span>
                {best !== undefined ? (
                  <span className="mt-1 flex items-center gap-1 text-[12.5px] font-medium" style={{ color: C.statusSuccess }}>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {i === 0 ? 'Solved' : `Solved. Your best: ${usd(best)}`}
                  </span>
                ) : (
                  i === 0 && <span className="mt-1 block text-[12.5px]" style={{ color: C.textMuted }}>Start here. This one costs nothing.</span>
                )}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Looking<I extends object, R>({ fix }: Props<I, R>) {
  const { open, texts, spent, lab } = fix;
  const [asked, setAsked] = useState<string | null>(null);
  if (!open || !texts) return null;
  const wrong = open.suspects.find((s) => s.id === fix.lastWrong);
  const price = wrong && wrongFix(lab, wrong);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[18px] font-bold leading-snug">{open.title}</h2>
        <p className="mt-1 text-[14px] leading-relaxed" style={{ color: C.textSecondary }}>{texts.story}</p>
        {!fix.free && spent.checks.length === 0 && (
          <p className="mt-1.5 text-[12px] leading-snug" style={{ color: C.textMuted }}>
            Every hour costs about {usd(hourUsd(lab))}: {lab.set.hour.tonnes(fix.well).toFixed(1)} tonnes of {lab.set.hour.of}. An estimate. Thinking is free.
          </p>
        )}
      </div>

      <section aria-label="What you know">
        <h3 className="text-[13.5px] font-bold">{spent.checks.length === 0 ? 'Go and look' : 'What you know'}</h3>
        {spent.checks.length === 0 ? (
          <p className="mt-0.5 text-[13px] leading-snug" style={{ color: C.textSecondary }}>
            Tap any part of the machine to check it. You will see how it compares with a good day.
          </p>
        ) : (
          <ul className="mt-1.5 space-y-2">
            {[...spent.checks].reverse().map((p) => {
              const r = reading(lab, open, p);
              return r && (
                <li key={p} className="rounded-2xl border px-3 py-2" style={CARD}>
                  <p className="text-[13.5px] font-semibold">{capital(r.name)}</p>
                  <Reading fix={fix} partId={p} />
                </li>
              );
            })}
          </ul>
        )}
        <button type="button" onClick={fix.look} className={`${PILL} mt-2 md:hidden`} style={MAIN}>
          Look at the machine
        </button>
      </section>

      <section aria-label="Suspects">
        <h3 className="text-[13.5px] font-bold">Who did it?</h3>
        <div className="mt-1.5 space-y-1.5">
          {open.suspects.map((s) => {
            const out = spent.wrong.includes(s.id);
            const asking = asked === s.id && !out;
            return (
              <div key={s.id} className="overflow-hidden rounded-2xl border" style={{ ...CARD, borderColor: asking ? C.accentPrimary : C.glassBorder }}>
                <button
                  type="button"
                  disabled={out}
                  aria-expanded={asking}
                  onClick={() => setAsked(asking ? null : s.id)}
                  className="focus-ring flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-[13.5px] font-medium"
                  style={{ color: out ? C.textMuted : C.textPrimary }}
                >
                  <span className={out ? 'line-through' : ''}>{s.label}</span>
                  {out && <XCircle className="h-4 w-4 shrink-0" style={{ color: C.statusError }} aria-label="It was not this" />}
                </button>
                {asking && (
                  <div className="px-3 pb-3">
                    <p className="text-[12.5px] leading-snug" style={{ color: C.textSecondary }}>
                      {fix.free ? 'Send the crew to fix this?' : 'Send the crew to fix this? If it turns out to be fine, you pay for the part and for the time the machine stood still.'}
                    </p>
                    <button type="button" onClick={() => fix.nameCulprit(s.id)} className={`${PILL} mt-2`} style={MAIN}>
                      Yes, fix it
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div role="status">
          {wrong && texts.wrong && price && (
            <p className="mt-2 text-[13px] leading-snug" style={{ color: C.textSecondary }}>
              <strong style={{ color: C.statusError }}>It was not that. </strong>
              {texts.wrong}
              {!fix.free && ` That cost ${usd(price.usd)}: ${usd(price.repairUsd)} of repairs, and ${price.hours} hours standing still.`}
            </p>
          )}
        </div>
      </section>

      <section aria-label="Hint">
        <button type="button" onClick={fix.askHint} className={PILL} style={QUIET}>
          <Lightbulb className="h-4 w-4" aria-hidden="true" />
          Hint from Gibbs{fix.free ? '' : ` · ${HINT_HOURS} h · ${usd(hintUsd(lab))}`}
        </button>
        {fix.hint && <p className="mt-1.5 text-[13px] leading-snug" style={{ color: C.textSecondary }}>{fix.hint}</p>}
      </section>
    </div>
  );
}

/** A checked part: its reading against a good day, and anything worth noticing there. */
function Reading<I extends object, R>({ fix, partId }: Props<I, R> & { partId: string }) {
  const r = fix.open && reading(fix.lab, fix.open, partId);
  if (!fix.open || !r || !fix.seen) return null;
  const find = fix.open.finds?.[partId]?.({ seen: fix.seen, well: fix.well, n: (v, d) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) });
  return (
    <>
      <p className="text-[13px] leading-snug" style={{ color: C.textSecondary }}>
        {r.label} <strong className="whitespace-nowrap text-[14.5px] tabular-nums" style={{ color: r.way === 'same' ? C.textPrimary : C.statusWarning }}>{r.now}</strong>
        {r.way === 'same' ? ', the same as on a good day.' : `, ${r.way === 'different' ? 'on a good day' : `${r.way} than the`} ${r.well}${r.way === 'different' ? '' : ' of a good day'}.`}
      </p>
      {find && <p className="mt-0.5 text-[13px] leading-snug" style={{ color: C.textSecondary }}>{find}</p>}
    </>
  );
}

/** Stands over the parts bar while a case is open: check the part you tapped, or go back to the case. */
export function FixPartCard<I extends object, R>({ fix, part, onClose }: Props<I, R> & { part: { id: string; name: string; line: string }; onClose: () => void }) {
  const known = fix.spent.checks.includes(part.id);
  const inside = fix.lab.set.inside.includes(part.id);
  return (
    <section
      data-testid="fix-part-card"
      aria-label={`Check the ${part.name}`}
      className="pointer-events-auto w-full max-w-[560px] rounded-[20px] border px-4 py-3 shadow-lg"
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      <div className="flex items-start gap-3">
        <h2 className="min-w-0 flex-1 text-[17px] font-bold leading-snug">{capital(part.name)}</h2>
        <button type="button" onClick={onClose} aria-label="Show the whole machine" className="focus-ring hover-band -mr-1.5 -mt-0.5 rounded-full p-1.5" style={{ color: C.textSecondary }}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {known ? (
        <>
          <Reading fix={fix} partId={part.id} />
          <button type="button" onClick={fix.openPanel} className={`${PILL} mt-2.5 md:hidden`} style={MAIN}>
            Back to the case
          </button>
        </>
      ) : (
        <>
          <p className="mt-0.5 text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>
            {inside ? `To read this the machine has to be stopped and opened: ${OPEN_HOURS} hours.` : part.line}
          </p>
          <button type="button" onClick={() => fix.checkPart(part.id)} className={`${PILL} mt-2.5`} style={MAIN}>
            Check it{fix.free ? '' : ` · ${inside ? `${OPEN_HOURS} h` : '10 min'} · ${usd(checkUsd(fix.lab, part.id))}`}
          </button>
        </>
      )}
    </section>
  );
}

/** With the drawer closed, the way into the cases. */
export function FixBar<I extends object, R>({ fix }: Props<I, R>) {
  const { open } = fix;
  const left = fix.cases.filter((c) => fix.best[c.id] === undefined).length;
  return (
    <div className="pointer-events-auto flex w-full max-w-[560px] items-center justify-between gap-3 rounded-[20px] border px-4 py-2.5 shadow-lg" style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}>
      <div className="min-w-0">
        <p className="truncate text-[14px] font-bold leading-snug">{open ? open.title : left > 0 ? 'Something went wrong here' : 'All cases solved'}</p>
        {!open ? (
          <p className="text-[12.5px]" style={{ color: C.textSecondary }}>{left > 0 ? `${left} ${left === 1 ? 'case' : 'cases'} to solve` : 'Try one again for less'}</p>
        ) : fix.phase === 'looking' && fix.spent.checks.length === 0 ? (
          <p className="text-[12.5px]" style={{ color: C.textSecondary }}>Tap a part to check it</p>
        ) : (
          <Spent fix={fix} />
        )}
      </div>
      <button type="button" onClick={fix.openPanel} className={`${PILL} shrink-0`} style={MAIN}>
        {open ? 'Open the case' : 'See the cases'}
      </button>
    </div>
  );
}

/** Shown over the lab's own controls once the culprit is named: what happened, and is it mended yet? */
export function FixRepair<I extends object, R>({ fix, result }: Props<I, R> & { result: R }) {
  const { open, texts, cost } = fix;
  if (!open || !texts || !cost || fix.phase !== 'mending') return null;
  const crew = cost.crewChecks.map((p) => theName(fix.lab.notes.card(p, fix.well)?.name ?? p));
  return (
    <section className="space-y-2.5 rounded-2xl border px-3.5 py-3" style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textPrimary }} aria-label="Put it right" data-testid="fix-repair">
      <div className="flex items-baseline justify-between gap-2">
        <button type="button" onClick={fix.closeCase} className="focus-ring rounded text-[12.5px] font-semibold" style={{ color: C.accentPrimary }}>
          All cases
        </button>
        <Spent fix={fix} />
      </div>
      <h2 className="text-[16px] font-bold leading-snug" style={{ color: C.statusSuccess }}>{open.suspects.find((s) => s.id === open.culprit)?.label}</h2>
      <p className="text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>{texts.diagnosis}</p>
      {crew.length > 0 && (
        <p className="text-[13px] leading-snug" style={{ color: C.statusWarning }}>
          You were right, but you had not ruled out the others. The crew would not touch it until they had checked {crew.join(' and ')}{fix.free ? '.' : `: ${usd(cost.crewUsd)}.`}
        </p>
      )}
      <p className="text-[13.5px] font-medium leading-relaxed">{texts.todo}</p>
      <ul className="space-y-1">
        {open.recovery.map((r) => {
          const ok = r.ok(result);
          return (
            <li key={r.label} className="flex items-baseline justify-between gap-3 text-[13px]">
              <span style={{ color: C.textSecondary }}>{r.label}</span>
              <strong className="shrink-0 tabular-nums" style={{ color: ok ? C.statusSuccess : C.statusWarning }}>{r.value(result)}</strong>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={fix.mended ? fix.finish : fix.doItForMe} className={PILL} style={fix.mended ? MAIN : QUIET}>
        {fix.mended ? 'It runs again. Close the case' : 'Do it for me'}
      </button>
    </section>
  );
}

function Done<I extends object, R>({ fix }: Props<I, R>) {
  const { open, cost, expert, lab } = fix;
  if (!open || !cost || !expert) return null;
  const rows: Array<[string, number]> = [
    ['Checking parts', cost.checksUsd],
    ['Hints', cost.hintsUsd],
    ['Changing good parts', cost.wrongUsd],
    ['The crew making sure', cost.crewUsd],
  ];
  const repair = lab.set.failures(fix.seen!);
  const level = cost.totalUsd <= expert.usd;
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[20px] font-bold leading-snug">
          {fix.free ? 'Found, and mended.' : level ? `You found it for ${usd(cost.totalUsd)}. Nobody could do it for less.` : `You found it for ${usd(cost.totalUsd)}. An expert would have spent ${usd(expert.usd)}.`}
        </h2>
        {!fix.free && !level && (
          <ul className="mt-2 space-y-0.5">
            {rows.filter(([, v]) => v > 0).map(([k, v]) => (
              <li key={k} className="flex justify-between gap-3 text-[13px]" style={{ color: C.textSecondary }}>
                {k} <span className="tabular-nums">{usd(v)}</span>
              </li>
            ))}
          </ul>
        )}
        {repair.totalRepairUsd > 0 && (
          <p className="mt-1.5 text-[12.5px] leading-snug" style={{ color: C.textMuted }}>
            The repair itself costs about {usd(repair.totalRepairUsd)} and {repair.totalDowntimeHrs} hours, whoever finds it. These are estimates.
          </p>
        )}
      </div>

      <section aria-label="How an expert knew">
        <h3 className="text-[13.5px] font-bold">How an expert would know</h3>
        <ul className="mt-1.5 space-y-2">
          {innocents(open).map((s) => {
            const part = expert.parts.find((p) => clearingParts(lab, open, s).includes(p));
            const r = part && reading(lab, open, part);
            const why = part && clears(lab, open, s, part);
            return r && why && (
              <li key={s.id} className="rounded-2xl border px-3 py-2 text-[13px] leading-snug" style={CARD}>
                <p className="font-semibold">Not this: {s.label.charAt(0).toLowerCase() + s.label.slice(1)}</p>
                <p style={{ color: C.textSecondary }}>
                  {capital(theName(r.name))}: {r.label.toLowerCase()} {r.now}, {AGAINST[why.way]}.
                  {why.wouldBe && ` With that fault it would have been ${AGAINST[why.wouldBe]}.`}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={fix.nextCase} className={PILL} style={MAIN}>
          {fix.hasNext ? 'Next case' : 'All cases'}
        </button>
        {!fix.free && !level && (
          <button type="button" onClick={() => fix.openCase(open.id)} className={PILL} style={QUIET}>
            Try for less
          </button>
        )}
      </div>
    </div>
  );
}
