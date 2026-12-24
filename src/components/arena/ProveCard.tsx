'use client';

import { Check, RotateCcw, SlidersHorizontal, Volume2 } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { goalMet, goalWant, plainNumber, verdict, withUnit } from '@/lib/prove/score';
import type { ProveCall, ProveGauge, ProveMark } from '@/lib/prove/types';
import { RUN_MS, type ProveController } from '@/lib/prove/useProve';

const PILL = 'focus-ring hover-band inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-[13.5px] font-semibold disabled:opacity-45';
const MAIN = { borderColor: C.accentPrimary, backgroundColor: C.accentPrimary, color: C.onAccentPrimary };
const QUIET = { borderColor: C.glassBorder, color: C.textPrimary };
const MARK: Record<ProveMark, { color: string; word: string }> = {
  hit: { color: C.statusSuccess, word: 'called' },
  near: { color: C.statusWarning, word: 'close' },
  off: { color: C.statusError, word: 'missed' },
};

/** Prove: mark where the gauge will settle, lock it in once, and watch the machine answer. */
export function ProveCard<I extends object, R>({
  prove,
  result,
  controlsOpen,
  onHearWhy,
}: {
  prove: ProveController<I, R>;
  result: R;
  controlsOpen: boolean;
  onHearWhy: (question: string, words: string) => void;
}) {
  const { item, answer, call, running } = prove;
  const last = prove.index >= prove.items.length - 1;
  const settled = Boolean(answer) && !running;
  // On a phone the controls cover the bottom half, so the goals move up where they can be watched.
  const working = prove.onJob && controlsOpen;
  return (
    <section
      data-testid="prove-card"
      aria-label="Prove"
      className={`pointer-events-auto w-full max-w-[560px] rounded-[20px] border px-4 py-3 shadow-lg ${working ? 'max-md:fixed max-md:inset-x-3 max-md:top-[104px] max-md:w-auto' : ''}`}
      // Solid, not glass: it stands over the running machine.
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      <Steps prove={prove} />
      {!item ? (
        <Summary prove={prove} />
      ) : (
        <>
          {/* Once it has settled the answer matters more than the set-up; a phone has room for one. */}
          <p className={`mt-2 text-[13.5px] leading-snug ${answer || working ? 'hidden sm:block' : ''}`} style={{ color: C.textSecondary }}>
            {prove.scene}
          </p>
          <h2 className={`text-[16px] font-bold leading-snug ${answer ? 'mt-2 sm:mt-1' : 'mt-1'}`}>{item.ask}</h2>
          {item.kind === 'call' && call && (
            <Scale
              item={item}
              before={call.before}
              after={answer ? call.after : null}
              guess={answer ? (answer.guess ?? null) : prove.guess}
              onGuess={answer ? undefined : prove.setGuess}
              run={prove.run}
              running={running}
            />
          )}
          {item.kind === 'job' && (
            <ul className="mt-2 space-y-1">
              {item.goals.map((g) => {
                const ok = goalMet(g, result);
                return (
                  <li key={g.label} className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span style={{ color: C.textSecondary }}>
                      {g.label}, <span className="whitespace-nowrap">{goalWant(g as never)}</span>
                    </span>
                    <strong className="inline-flex items-center gap-1 whitespace-nowrap text-[14.5px] tabular-nums" style={{ color: ok ? C.statusSuccess : C.statusWarning }}>
                      {ok && <Check className="h-3.5 w-3.5" aria-label="met" />}
                      {plainNumber(g.read(result), g.decimals)}
                    </strong>
                  </li>
                );
              })}
            </ul>
          )}
          {prove.strayed && (
            <p className="mt-1.5 text-[12.5px]" style={{ color: C.statusWarning }}>
              Something else has been moved.{' '}
              <button type="button" onClick={prove.restartJob} className="focus-ring rounded font-semibold underline">
                Start again
              </button>
            </p>
          )}

          <div role="status">
            {settled && answer && (
              <p className="mt-2 text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>
                <strong style={{ color: MARK[answer.mark].color }}>
                  {item.kind === 'call' && call ? verdict(item.gauge.close, call.before, answer.guess ?? call.before, call.after) : answer.mark === 'hit' ? 'Done.' : 'Like this.'}
                </strong>{' '}
                {prove.why}
              </p>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {settled ? (
              <>
                <button type="button" onClick={() => prove.open(prove.index + 1)} className={PILL} style={MAIN}>
                  {last ? 'See how you did' : 'Next'}
                </button>
                {item.kind === 'call' && (
                  <button type="button" onClick={prove.watchAgain} className={PILL} style={QUIET} aria-label="Watch again">
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Watch again</span>
                  </button>
                )}
                <button type="button" onClick={() => onHearWhy(prove.scene ? `${prove.scene} ${item.ask}` : item.ask, prove.why)} className={PILL} style={QUIET}>
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  Hear Gibbs
                </button>
              </>
            ) : running ? (
              <p className="flex h-10 items-center text-[13.5px] font-semibold" style={{ color: C.textSecondary }}>
                Watch the machine…
              </p>
            ) : item.kind === 'call' ? (
              <button type="button" onClick={prove.lock} disabled={prove.guess === null} className={PILL} style={MAIN}>
                {prove.guess === null ? 'Drag the mark first' : 'Lock it in'}
              </button>
            ) : (
              <>
                {prove.jobDone ? (
                  <button type="button" onClick={prove.finishJob} className={PILL} style={MAIN}>
                    <Check className="h-4 w-4" aria-hidden="true" /> Done
                  </button>
                ) : working ? null : (
                  <button type="button" onClick={prove.openControls} className={PILL} style={MAIN}>
                    <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Open the controls
                  </button>
                )}
                <button type="button" onClick={prove.showJob} className={PILL} style={QUIET}>
                  Show me
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** One dot per item; its colour is the first answer. */
function Steps<I extends object, R>({ prove }: { prove: ProveController<I, R> }) {
  const { items, index, item } = prove;
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-[12px] font-semibold" style={{ color: C.accentPrimary }}>
        {!item ? 'How you did' : prove.answer ? item.title : item.kind === 'job' ? 'Last one: over to you' : 'You get one go'}
      </p>
      <div className="-mr-1 flex items-center">
        {items.map((it, i) => {
          const a = i === index && prove.running ? undefined : prove.answers[it.id];
          return (
            <button
              key={it.id}
              type="button"
              onClick={() => prove.open(i)}
              aria-label={`${it.title}${a ? `, ${MARK[a.mark].word}` : ''}`}
              aria-current={i === index ? 'step' : undefined}
              className="focus-ring flex h-7 w-6 items-center justify-center rounded-full"
            >
              <span
                className="block h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor: a ? MARK[a.mark].color : 'transparent',
                  border: a ? undefined : `1.5px solid ${C.textMuted}`,
                  boxShadow: i === index ? `0 0 0 2px ${C.bgElevated}, 0 0 0 3.5px ${C.accentPrimary}` : undefined,
                }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Summary<I extends object, R>({ prove }: { prove: ProveController<I, R> }) {
  const missed = prove.items.map((it, i) => ({ it, i })).filter(({ it }) => prove.answers[it.id]?.mark === 'off');
  const open = prove.items.findIndex((it) => !prove.answers[it.id]);
  const all = prove.called === prove.items.length;
  return (
    <>
      <h2 className="mt-2 text-[20px] font-bold leading-snug">
        {all ? 'You know this machine.' : `You called ${prove.called} of ${prove.items.length}.`}
      </h2>
      <p className="mt-1 text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>
        {open >= 0 ? 'Some are still open.' : all ? 'Every one, first go.' : missed.length > 0 ? 'These surprised you. Watch them once more:' : ''}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {open >= 0 && (
          <button type="button" onClick={() => prove.open(open)} className={PILL} style={MAIN}>
            Carry on
          </button>
        )}
        {missed.map(({ it, i }) => (
          <button key={it.id} type="button" onClick={() => prove.open(i)} className={PILL} style={QUIET}>
            {it.title}
          </button>
        ))}
      </div>
    </>
  );
}

const pct = (g: ProveGauge<never>, v: number) => ((Math.min(g.range[1], Math.max(g.range[0], v)) - g.range[0]) / (g.range[1] - g.range[0])) * 100;

/** The gauge laid flat: where it is now, where you say it will settle, and where it really does. */
function Scale<I, R>({
  item,
  before,
  after,
  guess,
  onGuess,
  run,
  running,
}: {
  item: ProveCall<I, R>;
  before: number;
  after: number | null;
  guess: number | null;
  onGuess?: (v: number) => void;
  run: number;
  running: boolean;
}) {
  const g = item.gauge;
  const [lo, hi] = g.range;
  const at = (v: number) => pct(g as never, v);
  const step = 10 ** -g.decimals;
  const mine = guess ?? before;
  const shown = after !== null && !running ? after : null;
  return (
    <div className="mt-2.5">
      <div className="flex items-baseline justify-between gap-3 text-[13px]" style={{ color: C.textSecondary }}>
        <span>
          {g.label}
          <span className={after !== null ? 'hidden sm:inline' : ''}>, now </span>
          <strong className={`tabular-nums ${after !== null ? 'hidden sm:inline' : ''}`} style={{ color: C.textPrimary }}>{withUnit(before, g)}</strong>
        </span>
        <span className="whitespace-nowrap">
          {shown !== null ? 'It settles at' : guess === null ? '' : 'You say'}{' '}
          <strong className="text-[17px] tabular-nums" style={{ color: shown !== null ? C.textPrimary : C.accentPrimary }}>
            {shown !== null ? withUnit(shown, g) : guess === null ? '' : withUnit(guess, g)}
          </strong>
        </span>
      </div>
      <div className="relative mx-2.5 h-11">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full" style={{ backgroundColor: C.glassBorder }} />
        <span className="absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2" style={{ left: `${at(before)}%`, backgroundColor: C.textSecondary }} />
        <span
          className="absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px]"
          style={{ left: `${at(mine)}%`, borderColor: C.accentPrimary, backgroundColor: onGuess ? C.accentPrimary : 'transparent', opacity: after !== null && guess === null ? 0 : 1 }}
        />
        {after !== null && (
          <span
            // A new run is a new needle, so the animation starts over.
            key={run}
            className={`absolute top-1/2 h-7 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full ${run > 0 ? 'px-prove-run' : ''}`}
            style={{ left: `${at(after)}%`, backgroundColor: C.textPrimary, ['--px-from' as string]: `${at(before)}%` }}
          />
        )}
        {onGuess && (
          <input
            type="range"
            min={lo}
            max={hi}
            step={step}
            value={mine}
            onChange={(e) => onGuess(Number(e.target.value))}
            onPointerUp={(e) => onGuess(Number(e.currentTarget.value))}
            aria-label={`${g.label}, where it settles`}
            aria-valuetext={withUnit(mine, g)}
            className="px-prove-range focus-ring absolute inset-0 h-full w-full cursor-pointer rounded-full"
          />
        )}
      </div>
      <div className="mx-2.5 -mt-1.5 flex justify-between text-[11.5px] tabular-nums" style={{ color: C.textMuted }}>
        <span>{plainNumber(lo, 0)}</span>
        <span>{after !== null && guess !== null ? `You said ${withUnit(guess, g)}` : ''}</span>
        <span>{withUnit(hi, { ...g, decimals: 0 })}</span>
      </div>
      <style>{`
.px-prove-range{appearance:none;background:transparent;touch-action:none;margin:0}
.px-prove-range::-webkit-slider-runnable-track{background:transparent;height:100%}
.px-prove-range::-webkit-slider-thumb{-webkit-appearance:none;width:1px;height:44px;background:transparent}
.px-prove-range::-moz-range-track{background:transparent}
.px-prove-range::-moz-range-thumb{width:1px;height:44px;border:0;background:transparent}
.px-prove-run{animation:px-prove-run ${RUN_MS}ms cubic-bezier(.3,.05,.2,1)}
@keyframes px-prove-run{from{left:var(--px-from)}}
@media (prefers-reduced-motion:reduce){.px-prove-run{animation:none}}`}</style>
    </div>
  );
}
