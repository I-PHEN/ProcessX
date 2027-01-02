'use client';

import { useSyncExternalStore } from 'react';
import { BellOff, Eye, Pause, Play } from 'lucide-react';
import { OperateSlider } from '@/components/lab/OperateSlider';
import { SliderLabel } from '@/components/ui/SliderLabel';
import { trackOnce } from '@/lib/analytics/track';
import { C } from '@/lib/design/tokens';
import { TANK_SPEEDS, TREND_DT_S, type TankSimRunner } from '@/lib/plant/tankRunner';
import { clockDayLabel, clockLabel } from '@/lib/plant/living';
import { E104 } from '@/lib/plant/productCooler';
import {
  ALARM_LIMITS,
  TEMP_HIGH_C,
  loopGains,
  standingAlarms,
  TANK_SPECS,
  tankVolumeM3,
  TUNING_LAMBDA_S,
  type LoopTuning,
  type TankId,
} from '@/lib/plant/tanks';

/** Everything on this panel is moved by the student, so each move is counted on its way to the tanks. */
function byHand(runner: TankSimRunner): TankSimRunner {
  trackOnce('control_moved', { lab: 'plant' });
  return runner;
}

function fmtClock(s: number): string {
  const t = Math.floor(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex overflow-hidden rounded-full border text-[11.5px] font-semibold" role="group" aria-label={label} style={{ borderColor: C.glassBorder }}>
      {options.map(([v, text], i) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`focus-ring px-2.5 py-1 transition-colors ${i > 0 ? 'border-l' : ''}`}
          style={{
            borderColor: C.glassBorder,
            backgroundColor: value === v ? C.accentPrimary : 'transparent',
            color: value === v ? C.onAccentPrimary : C.textSecondary,
          }}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Side view of the tank: level, set point and the four alarm trip points. */
function TankGauge({ level, sp, alarm }: { level: number; sp: number; alarm: 'none' | 'warn' | 'trip' }) {
  const H = 96;
  const y = (pct: number) => 4 + H * (1 - pct / 100);
  const fill = alarm === 'trip' ? C.statusError : alarm === 'warn' ? C.statusWarning : C.accentPrimary;
  return (
    <svg width="54" height={H + 8} viewBox={`0 0 54 ${H + 8}`} aria-hidden="true" className="shrink-0">
      <rect x="10" y="4" width="30" height={H} rx="2" fill="none" stroke={C.textMuted} strokeWidth="1.2" />
      <rect x="11.5" y={y(level)} width="27" height={Math.max(0, H - (y(level) - 4))} fill={fill} opacity="0.55" />
      {(['LAHH', 'LAH', 'LAL', 'LALL'] as const).map((k) => (
        <line key={k} x1="40" x2={k.length === 4 ? 47 : 44} y1={y(ALARM_LIMITS[k])} y2={y(ALARM_LIMITS[k])} stroke={k.length === 4 ? C.statusError : C.statusWarning} strokeWidth="1.5" />
      ))}
      <path d={`M 2 ${y(sp) - 4} L 8 ${y(sp)} L 2 ${y(sp) + 4} Z`} fill={C.textPrimary} />
    </svg>
  );
}

/** Level trend over the last 40 min of plant time, with the set point dashed and alarm bands faint. */
function LevelTrend({ samples, sp }: { samples: number[]; sp: number }) {
  const W = 300;
  const H = 56;
  const y = (pct: number) => 2 + (H - 4) * (1 - pct / 100);
  const n = 240;
  const x = (i: number) => (W * (n - samples.length + i)) / (n - 1);
  const pts = samples.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label="Level trend, last 40 minutes of plant time">
        <rect x="0" y={y(100)} width={W} height={y(ALARM_LIMITS.LAH) - y(100)} fill={C.statusWarning} opacity="0.07" />
        <rect x="0" y={y(ALARM_LIMITS.LAL)} width={W} height={y(0) - y(ALARM_LIMITS.LAL)} fill={C.statusWarning} opacity="0.07" />
        {[25, 50, 75].map((g) => (
          <line key={g} x1="0" x2={W} y1={y(g)} y2={y(g)} stroke={C.glassBorder} strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        <line x1="0" x2={W} y1={y(sp)} y2={y(sp)} stroke={C.textMuted} strokeWidth="1" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        {samples.length > 1 && (
          <polyline points={pts} fill="none" stroke={C.accentPrimary} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <div className="mt-0.5 flex justify-between font-mono text-[9.5px]" style={{ color: C.textMuted }}>
        <span>−{Math.round((n * TREND_DT_S) / 60)} min</span>
        <span>set point dashed</span>
        <span>now</span>
      </div>
    </div>
  );
}

function TankCard({ runner, id, onView }: { runner: TankSimRunner; id: TankId; onView: (id: TankId) => void }) {
  const s = runner.state;
  const t = s.tanks[id];
  const loop = s.loops[id];
  const spec = TANK_SPECS[id];
  const { kc, tiS } = loopGains(spec, loop.tuning);
  const alarmLevel = t.alarms.LAHH.active || t.alarms.LALL.active ? 'trip' : t.alarms.LAH.active || t.alarms.LAL.active ? 'warn' : 'none';
  const upset = id === 't100' ? s.drivers.fillSupply < 1 : !s.drivers.sendOutOpen;
  // An upset from the living plant's daily schedule (it ends by itself; the operator rides it out).
  const scheduled = !!runner.living && (id === 't100' ? 'fillSupply' in runner.living.held : 'sendOutOpen' in runner.living.held);
  const status = t.overflowing
    ? 'Overflowing to the bund'
    : t.starved
      ? id === 't100'
        ? 'P-100 has lost suction'
        : 'P-104 has lost suction'
      : null;

  return (
    <div className="rounded-2xl border p-3" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[13px] font-semibold" style={{ color: C.textPrimary }}>
            {spec.tag} <span style={{ color: C.textSecondary }}>{spec.service}</span>
          </div>
          <div className="font-mono text-[10px]" style={{ color: C.textMuted }}>
            {spec.diameterM.toFixed(1)} m × {spec.heightM.toFixed(1)} m · {tankVolumeM3(spec).toFixed(1)} m³
          </div>
        </div>
        <button
          type="button"
          onClick={() => onView(id)}
          className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold"
          style={{ borderColor: C.chipBorder, color: C.accentPrimary }}
        >
          <Eye className="h-3 w-3" aria-hidden="true" />
          View
        </button>
      </div>

      <div className="mt-2.5 flex gap-3">
        <TankGauge level={t.levelPct} sp={loop.setPointPct} alarm={alarmLevel} />
        <div className="min-w-0 flex-1 font-mono">
          <div className="text-[10px] uppercase" style={{ color: C.textMuted }}>
            {spec.transmitterTag} level
          </div>
          <div className="text-[22px] font-extrabold leading-tight" style={{ color: alarmLevel === 'trip' ? C.statusError : alarmLevel === 'warn' ? C.statusWarning : C.textPrimary }}>
            {t.levelPct.toFixed(1)}
            <span className="text-[12px] font-semibold"> %</span>
          </div>
          <div className="text-[10.5px]" style={{ color: C.textSecondary }}>
            {((t.levelPct / 100) * tankVolumeM3(spec)).toFixed(2)} m³ held ·{' '}
            <span style={{ color: t.alarms.TAH.active ? C.statusError : C.textSecondary }}>{t.tempC.toFixed(0)} °C</span>
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-1 text-[10.5px]">
            <div>
              <div style={{ color: C.textMuted }}>In</div>
              <div style={{ color: C.textPrimary }}>{t.inM3h.toFixed(1)}</div>
            </div>
            <div>
              <div style={{ color: C.textMuted }}>Out</div>
              <div style={{ color: C.textPrimary }}>{t.outM3h.toFixed(1)}</div>
            </div>
            <div>
              <div style={{ color: C.textMuted }}>{spec.valveTag}</div>
              <div style={{ color: C.textPrimary }}>{t.valvePct.toFixed(0)} %</div>
            </div>
          </div>
          <div className="text-[9.5px]" style={{ color: C.textMuted }}>
            m³/h · {spec.valveOn === 'inlet' ? `out is ${spec.otherStream}` : `in is ${spec.otherStream}`}
          </div>
        </div>
      </div>

      {status && (
        <div className="mt-2 rounded-lg px-2 py-1 text-[11px] font-semibold" role="alert" style={{ color: C.statusError, backgroundColor: 'rgba(239, 68, 68, 0.08)' }}>
          {status}
        </div>
      )}

      <div className="mt-2.5">
        <LevelTrend samples={runner.trend[id]} sp={loop.setPointPct} />
      </div>

      {id === 't102' && <CoolerSection runner={runner} />}

      <div className="mt-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-bold" style={{ color: C.textPrimary }}>
            {spec.loopTag}
          </span>
          <Segmented
            label={`${spec.loopTag} mode`}
            value={loop.mode}
            options={[
              ['auto', 'Auto'],
              ['manual', 'Manual'],
            ]}
            onChange={(mode) => byHand(runner).setLoop(id, { mode })}
          />
        </div>
        {loop.mode === 'auto' ? (
          <OperateSlider
            label={<SliderLabel name="Level set point" tag={spec.loopTag} />}
            value={loop.setPointPct}
            unit="%"
            min={10}
            max={90}
            step={1}
            fmt={(v) => v.toFixed(0)}
            onChange={(v) => byHand(runner).setLoop(id, { setPointPct: v })}
          />
        ) : (
          <OperateSlider
            label={<SliderLabel name="Valve output" tag={spec.valveTag} />}
            value={loop.manualOutPct}
            unit="%"
            min={0}
            max={100}
            step={1}
            fmt={(v) => v.toFixed(0)}
            onChange={(v) => byHand(runner).setLoop(id, { manualOutPct: v })}
          />
        )}
        <div className="flex items-center justify-between gap-2">
          <Segmented<LoopTuning>
            label={`${spec.loopTag} tuning`}
            value={loop.tuning}
            options={[
              ['tight', 'Tight'],
              ['standard', 'Standard'],
              ['averaging', 'Averaging'],
            ]}
            onChange={(tuning) => byHand(runner).setLoop(id, { tuning })}
          />
          <span className="whitespace-nowrap font-mono text-[10px]" style={{ color: C.textMuted }}>
            Kc {kc.toFixed(1)} · Ti {(tiS / 60).toFixed(1)} min
          </span>
        </div>
        {scheduled ? (
          <div
            className="w-full rounded-xl border px-2.5 py-1.5 text-[11.5px] font-semibold"
            style={{ borderColor: C.statusWarning, color: C.statusWarning }}
          >
            {id === 't100'
              ? `Fill header sag on the plant's schedule: LV-100 can pass ${Math.round(s.drivers.fillSupply * 100)} %. It ends on its own.`
              : 'Storage switch on the plant\'s schedule: the send-out route is shut. It reopens on its own.'}
          </div>
        ) : runner.allowUpsets && (
        <button
          type="button"
          onClick={() => (id === 't100' ? byHand(runner).setDrivers({ fillSupply: upset ? 1 : 0.4 }) : byHand(runner).setDrivers({ sendOutOpen: upset }))}
          aria-pressed={upset}
          className="focus-ring hover-band w-full rounded-xl border px-2.5 py-1.5 text-left text-[11.5px] font-semibold"
          style={{ borderColor: upset ? C.statusWarning : C.glassBorder, color: upset ? C.statusWarning : C.textSecondary }}
        >
          {id === 't100'
            ? upset
              ? 'Fill header pressure is low (LV-100 can pass 40 %). Restore it'
              : 'Upset: drop the fill header pressure'
            : upset
              ? 'Route to storage is blocked. Open it again'
              : 'Upset: block the route to storage'}
        </button>
        )}
      </div>
    </div>
  );
}

/** E-104 on the S-5 run into T-102: TIC-104 holds the product temperature with a bypass. */
function CoolerSection({ runner }: { runner: TankSimRunner }) {
  const c = runner.cooler;
  const ci = runner.coolerInputs;
  return (
    <div className="mt-3 rounded-xl border p-2.5" style={{ borderColor: c.saturated || !ci.cwAvailable ? C.statusWarning : C.glassBorder }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>
          {E104.tag} <span style={{ color: C.textSecondary }}>Product cooler</span>
        </span>
        <span className="font-mono text-[10px]" style={{ color: C.textMuted }}>
          {E104.areaM2} m² · UA {c.uaKWK.toFixed(1)} kW/K
        </span>
      </div>
      <div className="mt-1.5 grid grid-cols-3 gap-1 font-mono text-[10.5px]">
        <div>
          <div style={{ color: C.textMuted }}>S-5 in → out</div>
          <div style={{ color: c.hotOutC > ci.setPointC + 0.5 ? C.statusWarning : C.textPrimary }}>
            {ci.hotInC.toFixed(0)} → {c.hotOutC.toFixed(1)} °C
          </div>
        </div>
        <div>
          <div style={{ color: C.textMuted }}>Duty</div>
          <div style={{ color: C.textPrimary }}>{c.dutyKW.toFixed(0)} kW</div>
        </div>
        <div>
          <div style={{ color: C.textMuted }}>TV-104 bypass</div>
          <div style={{ color: C.textPrimary }}>{c.valvePct.toFixed(0)} %</div>
        </div>
      </div>
      <div className="mt-0.5 font-mono text-[9.5px]" style={{ color: C.textMuted }}>
        CW {c.cwKgS.toFixed(0)} kg/s, {ci.cwInC.toFixed(0)} → {c.cwOutC.toFixed(1)} °C (shared header with E-100)
      </div>
      {c.saturated && (
        <div className="mt-1.5 text-[11px] font-semibold" style={{ color: C.statusWarning }}>
          {ci.cwAvailable ? 'At its limit: bypass shut and the product still runs hot.' : 'No cooling water: S-5 goes to T-102 hot.'}
        </div>
      )}
      <div className="mt-2">
        <OperateSlider
          label={<SliderLabel name="Product temperature set point" tag="TIC-104" />}
          value={ci.setPointC}
          unit="°C"
          min={25}
          max={60}
          step={1}
          fmt={(v) => v.toFixed(0)}
          onChange={(v) => byHand(runner).setCooler({ setPointC: v })}
        />
      </div>
      {(runner.allowUpsets || !ci.cwAvailable) && (
      <button
        type="button"
        onClick={() => byHand(runner).setCooler({ cwAvailable: !ci.cwAvailable })}
        aria-pressed={!ci.cwAvailable}
        className="focus-ring hover-band mt-2 w-full rounded-xl border px-2.5 py-1.5 text-left text-[11.5px] font-semibold"
        style={{ borderColor: ci.cwAvailable ? C.glassBorder : C.statusWarning, color: ci.cwAvailable ? C.textSecondary : C.statusWarning }}
      >
        {ci.cwAvailable ? 'Upset: lose cooling water to E-104' : 'Cooling water to E-104 is lost. Restore it'}
      </button>
      )}
    </div>
  );
}

export function PlantTanksPanel({
  runner,
  onViewTank,
  topSlot,
}: {
  runner: TankSimRunner;
  onViewTank: (id: TankId) => void;
  topSlot?: React.ReactNode;
}) {
  useSyncExternalStore(runner.subscribe, runner.getVersion, runner.getVersion);
  const s = runner.state;
  const living = runner.living;
  // The living plant reads its real clock; a shift counts from its start.
  const timeLabel = (timeS: number) =>
    living ? clockLabel(living.clockEpochMs + timeS * 1000, living.tzOffsetMin) : fmtClock(timeS);
  const standing = standingAlarms(s);
  const unacked = standing.filter((a) => !a.acked).length;

  return (
    <div className="space-y-3">
      {topSlot}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-mono">
          <div className="text-[10px] uppercase" style={{ color: C.textMuted }}>
            {living ? 'Plant clock (keeps running)' : runner.fixedSpeed ? 'Shift time' : 'Plant time'}
          </div>
          <div className="text-[15px] font-extrabold" style={{ color: C.textPrimary }}>
            {living ? clockDayLabel(living.clockEpochMs + s.timeS * 1000, living.tzOffsetMin) : fmtClock(s.timeS)}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {!runner.fixedSpeed && (
          <Segmented
            label="Simulation speed"
            value={runner.speed}
            options={TANK_SPEEDS.map((v) => [v, `${v}×`] as const)}
            onChange={(v) => runner.setSpeed(v)}
          />
          )}
          <button
            type="button"
            onClick={() => runner.setPaused(!runner.paused)}
            aria-label={runner.paused ? 'Resume plant time' : 'Pause plant time'}
            className="focus-ring hover-band rounded-full border p-1.5"
            style={{ borderColor: C.glassBorder, color: C.textSecondary }}
          >
            {runner.paused ? <Play className="h-3 w-3" aria-hidden="true" /> : <Pause className="h-3 w-3" aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div className="rounded-2xl border p-2.5" style={{ borderColor: standing.length ? C.statusError : C.glassBorder }}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>
            Alarms {standing.length > 0 ? `(${standing.length})` : ''}
          </span>
          <button
            type="button"
            disabled={unacked === 0}
            onClick={() => runner.ack()}
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold disabled:opacity-40"
            style={{ borderColor: C.glassBorder, color: C.textSecondary }}
          >
            <BellOff className="h-3 w-3" aria-hidden="true" />
            Acknowledge
          </button>
        </div>
        {standing.length === 0 ? (
          <div className="mt-1 text-[11px]" style={{ color: C.textMuted }}>
            None standing. High at {ALARM_LIMITS.LAH} %, high-high at {ALARM_LIMITS.LAHH} %, low at {ALARM_LIMITS.LAL} %, low-low at {ALARM_LIMITS.LALL} %, contents above {TEMP_HIGH_C} °C.
          </div>
        ) : (
          <ul className="mt-1.5 flex flex-wrap gap-1">
            {standing.map((a) => {
              const trip = a.kind === 'LAHH' || a.kind === 'LALL' || a.kind === 'TAH';
              const color = a.active ? (trip ? C.statusError : C.statusWarning) : C.textSecondary;
              return (
                <li
                  key={a.tag}
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-bold ${a.active && !a.acked ? 'animate-pulse' : ''}`}
                  style={{ borderColor: color, color }}
                >
                  {a.tag} {a.active ? (a.acked ? 'ACK' : 'NEW') : 'CLEARED, ACK ME'}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <TankCard runner={runner} id="t100" onView={onViewTank} />
      <TankCard runner={runner} id="t102" onView={onViewTank} />

      <div className="rounded-2xl border p-2.5" style={{ borderColor: C.glassBorder }}>
        <div className="text-[12px] font-semibold" style={{ color: C.textPrimary }}>
          Alarm log
        </div>
        {s.events.length === 0 ? (
          <div className="mt-1 text-[11px]" style={{ color: C.textMuted }}>
            Nothing yet. Put a loop in manual and shut its valve to watch the alarms come in.
          </div>
        ) : (
          <ul className="mt-1 space-y-0.5 font-mono text-[10.5px]">
            {s.events.slice(0, 8).map((e, i) => (
              <li key={`${e.timeS}-${e.tag}-${e.what}-${i}`} className="flex justify-between gap-2" style={{ color: e.what === 'raised' ? C.textPrimary : C.textMuted }}>
                <span>{timeLabel(e.timeS)}</span>
                <span className="flex-1">{e.tag}</span>
                <span>{e.what}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-2xl border p-2.5 text-[11.5px] leading-relaxed" style={{ borderColor: C.glassBorder, color: C.textSecondary }}>
        <div className="mb-1 text-[12px] font-semibold" style={{ color: C.textPrimary }}>
          How the level loops work
        </div>
        A level only changes by what goes in minus what comes out, so each tank is an integrator: dL/dt = (Q<sub>in</sub> − Q<sub>out</sub>) / A. LIC-100 fills T-100 to match the S-1 feed you set in Operate. LIC-102 draws T-102 down to match what T-101 sends as S-5, after E-104 has cooled it. Each PI loop is tuned by the SIMC rule for an integrating process, Kc = 1 / (k·(λ + θ)) and Ti = 4·(λ + θ), with λ of {TUNING_LAMBDA_S.tight} s, {TUNING_LAMBDA_S.standard} s or {TUNING_LAMBDA_S.averaging} s. Tight holds the level close and works the valve hard. Averaging lets the tank swing and passes a smooth flow on.
      </div>
    </div>
  );
}
