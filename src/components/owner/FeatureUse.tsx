'use client';

/**
 * The dot plot: which features people use, and a row of days for each person. Large dot: they used a
 * feature that day. Small dot: they only looked. Ring: their first day. The sums are in lib/owner/use.
 */
import { useState } from 'react';
import { C } from '@/lib/design/tokens';
import { dayWords } from '@/lib/owner/rules';
import { dayStory, endWords, FEATURES, personName, USE_DAYS, usedFeature, type FeatureId, type OwnerUse, type Person } from '@/lib/owner/use';
import { weekLabel } from '@/lib/week/rules';

const num = (n: number) => n.toLocaleString('en-US');
/** The names' column, and the days beside it. */
const ROW = 'grid grid-cols-[112px_minmax(0,1fr)] sm:grid-cols-[150px_minmax(0,1fr)]';
/** The newest people; the earlier ones are one press away. */
const FIRST_SHOWN = 40;

const DOT = 'block rounded-full';
const BIG = `${DOT} h-[7px] w-[7px] sm:h-[11px] sm:w-[11px]`;
const SMALL = `${DOT} h-[3px] w-[3px] sm:h-[5px] sm:w-[5px]`;
const RING = `${DOT} h-[12px] w-[12px] border-[1.5px] sm:h-[18px] sm:w-[18px]`;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const middleOf = (from: string, day: string) => `${((daysBetween(from, day) + 0.5) / USE_DAYS) * 100}%`;

export function FeatureUse({ use, since }: { use: OwnerUse; since: string | null }) {
  const [feature, setFeature] = useState<FeatureId | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [everyone, setEveryone] = useState(false);
  const rows = [{ id: null, name: 'Any feature', ...use.any }, ...FEATURES.map((f, i) => ({ id: f.id, name: f.name, people: use.features[i].people, again: use.features[i].again }))];
  const picked = FEATURES.find((f) => f.id === feature);
  const people = everyone ? use.people : use.people.slice(-FIRST_SHOWN);
  const hidden = use.people.length - people.length;
  const mondays = Array.from({ length: USE_DAYS }, (_, i) => new Date(Date.parse(use.from) + i * 86_400_000).toISOString().slice(0, 10)).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1);

  return (
    <section aria-labelledby="use" data-testid="feature-use">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="use" className="text-[18px] font-bold tracking-tight">
          Which features they use
        </h2>
        <p className="text-[13px]" style={{ color: C.textSecondary }}>
          Last 4 weeks
        </p>
      </div>
      {(since === null || since > use.from) && (
        <p className="mt-0.5 text-[13px]" style={{ color: C.textMuted }}>
          {since
            ? `Before ${weekLabel(since)}, only stories, Daily Predict and some questions to Gibbs were counted.`
            : 'So far only stories, Daily Predict and some questions to Gibbs are counted. The rest starts with the next visit.'}
        </p>
      )}
      {use.came === 0 ? (
        <p className="mt-3 text-[14px]" style={{ color: C.textSecondary }}>
          Nobody has come in these 4 weeks yet.
        </p>
      ) : (
        <>
          <div role="group" aria-label="Show a feature in the dots below" className="-mx-2 mt-2">
            {rows.map((f) => (
              <button
                key={f.id ?? 'any'}
                type="button"
                aria-pressed={f.id === feature}
                onClick={() => setFeature(f.id)}
                className="focus-ring hover-band grid min-h-10 w-full grid-cols-[130px_minmax(0,1fr)] items-center gap-x-3 rounded-lg border px-2 py-1.5 text-left sm:min-h-9 sm:grid-cols-[142px_minmax(0,1fr)_176px]"
                style={{ borderColor: f.id === feature ? C.accentPrimary : 'transparent' }}
              >
                <span className="text-[14px] font-semibold">{f.name}</span>
                {f.people > 0 && (
                  <span className="block h-2.5" aria-hidden="true">
                    <span className="block h-full rounded-r-[4px]" style={{ width: `max(3px, ${(f.people / use.came) * 100}%)`, backgroundColor: C.accentPrimary }} />
                  </span>
                )}
                <span className="col-start-2 text-[13px] tabular-nums sm:col-start-3" style={{ color: f.people ? C.textSecondary : C.textMuted }}>
                  {f.people ? `${num(f.people)} of ${num(use.came)} used it, ${num(f.again)} again` : 'Nobody yet'}
                </span>
              </button>
            ))}
          </div>

          <h3 className="mt-6 text-[15px] font-bold">Each person, day by day</h3>
          <Key feature={picked?.name ?? null} />
          {(hidden > 0 || use.earlier > 0) && (
            <p className="mt-2 text-[13px]" style={{ color: C.textSecondary }}>
              {hidden > 0 && (
                <button type="button" onClick={() => setEveryone(true)} className="focus-ring rounded font-semibold underline">
                  Show {num(hidden)} earlier
                </button>
              )}
              {everyone && use.earlier > 0 && `${num(use.earlier)} more came before these. They are in the numbers above.`}
            </p>
          )}
          <div className="mt-2">
            <div className={`${ROW} h-5 text-[11.5px]`} style={{ color: C.textMuted }} aria-hidden="true">
              <span />
              <span className="relative">
                {mondays.map((d) => (
                  <span key={d} className="absolute top-0 -translate-x-1 whitespace-nowrap" style={{ left: middleOf(use.from, d) }}>
                    {weekLabel(d)}
                  </span>
                ))}
              </span>
            </div>
            <ul>
              {people.map((p) => (
                <PersonRow key={p.no} person={p} use={use} feature={feature} mondays={mondays} open={open === p.no} onPress={() => setOpen(open === p.no ? null : p.no)} />
              ))}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}

function Key({ feature }: { feature: string | null }) {
  const item = 'inline-flex items-center gap-1.5';
  return (
    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]" style={{ color: C.textSecondary }}>
      <span className={item}>
        <span className={BIG} style={{ backgroundColor: C.accentPrimary }} aria-hidden="true" />
        {feature ? `Used ${feature}` : 'Used a feature'}
      </span>
      {feature && (
        <span className={item}>
          <span className={BIG} style={{ backgroundColor: C.textMuted, opacity: 0.4 }} aria-hidden="true" />
          Used something else
        </span>
      )}
      <span className={item}>
        <span className={SMALL} style={{ backgroundColor: C.textMuted }} aria-hidden="true" />
        Only looked
      </span>
      <span className={item}>
        <span className={RING} style={{ borderColor: C.textSecondary }} aria-hidden="true" />
        First day
      </span>
    </p>
  );
}

function PersonRow({ person, use, feature, mondays, open, onPress }: { person: Person; use: OwnerUse; feature: FeatureId | null; mondays: readonly string[]; open: boolean; onPress: () => void }) {
  const came = person.days.length;
  const end = endWords(person, use.today);
  const at = 'absolute top-1/2 -translate-x-1/2 -translate-y-1/2';
  return (
    <li className="border-t" style={{ borderColor: C.glassBorder }}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${personName(person)}. Came on ${came === 1 ? '1 day' : `${came} days`}.`}
        onClick={onPress}
        className={`focus-ring hover-band ${ROW} h-9 w-full items-center text-left sm:h-8`}
      >
        <span className="truncate pr-2 text-[12.5px] sm:text-[13px]" style={{ color: open ? C.textPrimary : C.textSecondary, fontWeight: open ? 700 : 500 }}>
          {personName(person)}
        </span>
        <span className="relative block h-full">
          {mondays.map((d) => (
            <span key={d} className="absolute inset-y-0 w-px" style={{ left: `${(daysBetween(use.from, d) / USE_DAYS) * 100}%`, backgroundColor: C.glassBorder }} />
          ))}
          {person.firstDay >= use.from && <span className={`${at} ${RING}`} style={{ left: middleOf(use.from, person.firstDay), borderColor: C.textSecondary }} />}
          {person.days.map((d) => {
            const useful = usedFeature(d, null);
            const lit = usedFeature(d, feature);
            return (
              <span
                key={d.day}
                title={`${dayWords(d.day)}: ${dayStory(d)}`}
                className={`${at} ${useful ? BIG : SMALL}`}
                style={{ left: middleOf(use.from, d.day), backgroundColor: lit ? C.accentPrimary : C.textMuted, opacity: useful && !lit ? 0.4 : 1 }}
              />
            );
          })}
        </span>
      </button>
      {open && (
        <div className="pb-4 pt-1 text-[14px] leading-relaxed" data-testid="person-story">
          {person.firstDay < use.from && <p style={{ color: C.textSecondary }}>First came on {weekLabel(person.firstDay)}.</p>}
          <ol className="space-y-1">
            {person.days.map((d) => (
              <li key={d.day} className="grid grid-cols-[86px_minmax(0,1fr)] gap-x-3">
                <span className="tabular-nums" style={{ color: C.textSecondary }}>
                  {dayWords(d.day)}
                </span>
                <span>{dayStory(d)}</span>
              </li>
            ))}
          </ol>
          {end && (
            <p className="mt-1.5" style={{ color: C.textSecondary }}>
              {end}
            </p>
          )}
        </div>
      )}
    </li>
  );
}
