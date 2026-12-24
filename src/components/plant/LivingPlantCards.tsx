'use client';

import { useState, useSyncExternalStore } from 'react';
import { AlertTriangle, BellOff, CheckCircle2, Clock, Copy, Flag, Play, Trophy, X } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { accountHint, ACCOUNTS_ENABLED, openAccountPanel, subscribeAccountHint } from '@/lib/account/state';
import { awayHeadline, clockDayLabel, type AwayReport } from '@/lib/plant/living';
import {
  PENALTY_RATES,
  SHIFT_LENGTH_S,
  SHIFT_SPEED,
  shiftForDay,
  shiftShareText,
  shiftTimeS,
  utcDayKey,
  type ShiftPenalties,
} from '@/lib/plant/shift';
import type { ShiftRunner } from '@/lib/plant/shiftRunner';
import { localShiftBest, type ShiftStanding } from '@/lib/plant/shiftStore';
import { TANK_SPECS, type TankId } from '@/lib/plant/tanks';

function fmtSpan(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 90) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
}

function fmtMmSs(s: number): string {
  const t = Math.max(0, Math.floor(s));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

const noopSubscribe = () => () => undefined;

const perMin = (perS: number) => +(perS * 60).toFixed(1);

const cardStyle = { borderColor: C.glassBorder, background: C.glassBgStrong, boxShadow: C.glassShadow } as const;

/** "While you were away": what the plant did between visits. */
export function AwayReportCard({
  report,
  tzOffsetMin,
  onAckAll,
  onOpenTanks,
  onClose,
}: {
  report: AwayReport;
  tzOffsetMin: number;
  onAckAll: () => void;
  onOpenTanks: () => void;
  onClose: () => void;
}) {
  const at = (ms: number) => clockDayLabel(ms, tzOffsetMin);
  const tankNotes = (Object.keys(report.tanks) as TankId[]).flatMap((id) => {
    const t = report.tanks[id];
    const tag = TANK_SPECS[id].tag;
    const out: string[] = [];
    if (t.spilledM3 > 0.001) out.push(`${tag} overflowed: ${t.spilledM3.toFixed(2)} m³ spilled.`);
    if (t.starvedS > 1) out.push(`${tag}'s outlet pump ran dry for ${fmtSpan(t.starvedS * 1000)}.`);
    return out;
  });
  const bad = report.alarms.length > 0 || tankNotes.length > 0;
  return (
    <section
      role="dialog"
      aria-label="While you were away"
      className="pointer-events-auto w-[min(400px,calc(100vw-2rem))] rounded-2xl border p-3.5 backdrop-blur-xl"
      style={cardStyle}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: C.textMuted }}>
            While you were away · {fmtSpan(report.toMs - report.fromMs)}
          </div>
          <h2 className="mt-1 flex items-center gap-1.5 text-[15px] font-bold" style={{ color: C.textPrimary }}>
            {bad ? (
              <AlertTriangle className="h-4 w-4" style={{ color: C.statusWarning }} aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4" style={{ color: C.statusSuccess }} aria-hidden="true" />
            )}
            {awayHeadline(report)}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="focus-ring hover-band rounded-full p-1"
          style={{ color: C.textMuted }}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: C.textSecondary }}>
        The tank farm kept running from {at(report.fromMs)} to {at(report.toMs)}
        {report.capped ? ` (the last ${fmtSpan(report.simulatedMs)} of it simulated)` : ''}.
      </p>

      {(report.upsets.length > 0 || report.alarms.length > 0 || tankNotes.length > 0) && (
        <ul className="mt-2 max-h-[220px] space-y-1 overflow-y-auto pr-1 text-[11.5px]">
          {mergeTimeline(report).map((row) => (
            <li key={row.key} className="flex gap-2">
              <span className="w-[64px] shrink-0 font-mono" style={{ color: C.textMuted }}>
                {at(row.ms)}
              </span>
              <span style={{ color: row.alarm ? C.textPrimary : C.textSecondary }}>{row.text}</span>
            </li>
          ))}
          {tankNotes.map((n) => (
            <li key={n} className="font-semibold" style={{ color: C.statusError }}>
              {n}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {report.alarms.length > 0 && (
          <button
            type="button"
            onClick={onAckAll}
            className="px-btn-secondary focus-ring inline-flex items-center gap-1 px-3 py-1.5 text-[12px]"
          >
            <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
            Acknowledge all
          </button>
        )}
        <button type="button" onClick={onOpenTanks} className="px-btn-primary focus-ring px-3 py-1.5 text-[12px]">
          Open the tank farm
        </button>
      </div>
    </section>
  );
}

function mergeTimeline(r: AwayReport): Array<{ key: string; ms: number; text: string; alarm: boolean }> {
  const rows: Array<{ key: string; ms: number; text: string; alarm: boolean }> = [];
  for (const u of r.upsets) {
    rows.push({ key: `u-${u.id}-${u.startMs}`, ms: Math.max(u.startMs, r.fromMs), text: `${u.title}. ${u.detail}`, alarm: false });
  }
  for (const a of r.alarms) {
    const what =
      a.kind === 'TAH' ? 'high temperature' : a.kind === 'LAHH' ? 'high-high level' : a.kind === 'LAH' ? 'high level' : a.kind === 'LAL' ? 'low level' : 'low-low level';
    const cleared = a.clearedMs ? `, cleared after ${fmtSpan(a.clearedMs - a.raisedMs)}` : ', still standing';
    rows.push({ key: `a-${a.tag}-${a.raisedMs}`, ms: a.raisedMs, text: `${a.tag}: ${TANK_SPECS[a.tank].tag} hit ${what}${cleared}.`, alarm: true });
  }
  return rows.sort((a, b) => a.ms - b.ms);
}

/** Today's shift, offered at the top of the Tanks panel. */
export function ShiftOfTheDayCard({ onStart }: { onStart: () => void }) {
  // Read on the device (the server has no idea of the visitor's day), stable for the whole day.
  const day = useSyncExternalStore(noopSubscribe, () => utcDayKey(Date.now()), () => null);
  if (!day) return null;
  const scenario = shiftForDay(day);
  const best = localShiftBest(day);
  return (
    <div className="rounded-2xl border p-2.5" style={{ borderColor: C.accentPrimary }}>
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
          Shift of the day · {day}
        </div>
        {best && (
          <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-bold" style={{ color: C.textSecondary }}>
            <Trophy className="h-3 w-3" aria-hidden="true" />
            Best {best.score}
          </span>
        )}
      </div>
      <div className="mt-1 text-[13px] font-bold" style={{ color: C.textPrimary }}>
        {scenario.title}
      </div>
      <p className="mt-1 text-[11.5px] leading-relaxed" style={{ color: C.textSecondary }}>
        <span className="font-semibold" style={{ color: C.textPrimary }}>
          Handover:{' '}
        </span>
        {scenario.handover}
      </p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[10.5px]" style={{ color: C.textMuted }}>
          {SHIFT_LENGTH_S / 60} plant minutes at {SHIFT_SPEED}×, same shift for everyone today
        </span>
        <button
          type="button"
          onClick={onStart}
          className="px-btn-primary focus-ring inline-flex items-center gap-1 px-3 py-1.5 text-[12px]"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          {best ? 'Play again' : 'Start shift'}
        </button>
      </div>
    </div>
  );
}

const PENALTY_LABELS: Record<keyof ShiftPenalties, string> = {
  band: 'Levels outside 20 to 80 %',
  trip: 'Levels past the trip points',
  starved: 'Pump ran dry',
  spill: 'Overflow',
  hot: 'Tank above 50 °C',
  response: 'Alarms left unacknowledged',
};

/** The shift's clock, live score and latest event while it runs, then the result. */
export function ShiftHud({
  runner,
  ranked,
  rankState,
  onEnd,
  onClose,
}: {
  runner: ShiftRunner;
  ranked: (ShiftStanding & { score: number }) | null;
  rankState: 'idle' | 'sending' | 'failed' | 'signed-out' | 'unrankable';
  onEnd: () => void;
  onClose: () => void;
}) {
  useSyncExternalStore(runner.subscribe, runner.getVersion, runner.getVersion);
  const signedIn = useSyncExternalStore(subscribeAccountHint, () => accountHint() !== null, () => false);
  const [copied, setCopied] = useState(false);
  const st = runner.shift;
  const t = shiftTimeS(st);
  const score = runner.score;
  const latest = st.log[0];

  if (!runner.done) {
    return (
      <section
        aria-label="Shift of the day"
        className="pointer-events-auto w-[min(400px,calc(100vw-2rem))] rounded-2xl border p-3 backdrop-blur-xl"
        style={cardStyle}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
              Shift · {st.scenario.title}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[15px] font-extrabold" style={{ color: C.textPrimary }}>
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {fmtMmSs(t)} <span style={{ color: C.textMuted }}>/ {fmtMmSs(SHIFT_LENGTH_S)}</span>
            </div>
          </div>
          <div className="text-right">
            <div className="font-mono text-[10px] uppercase" style={{ color: C.textMuted }}>
              Score
            </div>
            <div
              className="font-mono text-[22px] font-extrabold leading-none"
              style={{ color: score >= 85 ? C.statusSuccess : score >= 60 ? C.statusWarning : C.statusError }}
            >
              {score}
            </div>
          </div>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full" style={{ background: C.glassBorder }}>
          <div className="h-full" style={{ width: `${(t / SHIFT_LENGTH_S) * 100}%`, background: C.accentPrimary }} />
        </div>
        <p className="mt-2 text-[11.5px] leading-relaxed" style={{ color: latest ? C.textPrimary : C.textSecondary }}>
          {latest ? `${fmtMmSs(latest.atS)} ${latest.note}` : st.scenario.handover}
        </p>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[10.5px]" style={{ color: C.textMuted }}>
            Use the Tanks controls. Acknowledge alarms within 30 s.
          </span>
          <button
            type="button"
            onClick={onEnd}
            className="px-btn-secondary focus-ring inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px]"
          >
            <Flag className="h-3 w-3" aria-hidden="true" />
            Hand over now
          </button>
        </div>
      </section>
    );
  }

  const penalties = st.penalties;
  const lines = (Object.keys(PENALTY_LABELS) as Array<keyof ShiftPenalties>)
    .map((k) => [k, penalties[k]] as const)
    .filter(([, v]) => v >= 0.5);
  const share = shiftShareText(runner.day, st.scenario, score);
  return (
    <section
      role="dialog"
      aria-label="Shift result"
      className="pointer-events-auto w-[min(400px,calc(100vw-2rem))] rounded-2xl border p-3.5 backdrop-blur-xl"
      style={cardStyle}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
            Shift handed over · {st.scenario.title}
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className="font-mono text-[34px] font-extrabold leading-none"
              style={{ color: score >= 85 ? C.statusSuccess : score >= 60 ? C.statusWarning : C.statusError }}
            >
              {score}
            </span>
            <span className="font-mono text-[13px]" style={{ color: C.textMuted }}>
              / 100
            </span>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="focus-ring hover-band rounded-full p-1" style={{ color: C.textMuted }}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-2 text-[12px]" style={{ color: C.textSecondary }}>
        {ranked && ranked.operators > 1 && ranked.beatPct !== null ? (
          <span>
            Better than <strong style={{ color: C.textPrimary }}>{ranked.beatPct} %</strong> of the {ranked.operators - 1} other
            operators on today&apos;s shift. Your best today: {ranked.best}.
          </span>
        ) : ranked ? (
          <span>You are the first operator on today&apos;s shift. Your best today: {ranked.best}.</span>
        ) : rankState === 'sending' ? (
          <span>Checking your shift against everyone else…</span>
        ) : rankState === 'unrankable' ? (
          <span>Too many control moves to rank this run. The score above still counts on this device.</span>
        ) : rankState === 'failed' ? (
          <span>Could not reach the ranking right now. Your score is kept on this device.</span>
        ) : ACCOUNTS_ENABLED && !signedIn ? (
          <button type="button" onClick={() => openAccountPanel('shift')} className="focus-ring font-semibold underline" style={{ color: C.accentPrimary }}>
            Sign up free to see how you rank against everyone on today&apos;s shift
          </button>
        ) : null}
      </div>

      {lines.length > 0 ? (
        <ul className="mt-2 space-y-0.5 text-[11.5px]">
          {lines.map(([k, v]) => (
            <li key={k} className="flex justify-between gap-2" style={{ color: C.textSecondary }}>
              <span>{PENALTY_LABELS[k]}</span>
              <span className="font-mono" style={{ color: C.statusError }}>
                −{Math.round(v)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-[11.5px]" style={{ color: C.statusSuccess }}>
          A clean shift: no level out of band, no alarm left waiting.
        </p>
      )}

      <p className="mt-2 text-[11.5px] leading-relaxed" style={{ color: C.textSecondary }}>
        <span className="font-semibold" style={{ color: C.textPrimary }}>
          What a good shift does:{' '}
        </span>
        {st.scenario.lesson}
      </p>
      <p className="mt-1.5 text-[10.5px]" style={{ color: C.textMuted }}>
        Points lost: {perMin(PENALTY_RATES.band)} a minute out of band, {perMin(PENALTY_RATES.trip)} more past a trip point,{' '}
        {perMin(PENALTY_RATES.starved)} with a pump dry, {PENALTY_RATES.spillPerM3} per m³ spilled.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(`${share} · ${window.location.origin}/plant`)
              .then(() => setCopied(true))
              .catch(() => undefined);
          }}
          className="px-btn-secondary focus-ring inline-flex items-center gap-1 px-3 py-1.5 text-[12px]"
        >
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          {copied ? 'Copied' : 'Copy result'}
        </button>
        <button type="button" onClick={onClose} className="px-btn-primary focus-ring px-3 py-1.5 text-[12px]">
          Back to my plant
        </button>
      </div>
    </section>
  );
}
