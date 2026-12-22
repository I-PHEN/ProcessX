'use client';

import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, Flame, Layers } from 'lucide-react';
import { MathText } from '@/components/ui/MathText';
import { C } from '@/lib/design/tokens';
import {
  PLANT_MW,
  type PlantFocusId,
  type PlantResult,
  type PlantStream,
  type PlantUnitStatus,
} from '@/lib/plant/schema';
import type { TankSimRunner } from '@/lib/plant/tankRunner';
import { TANK_SPECS, type TankId } from '@/lib/plant/tanks';

export interface PlantPfdBarProps {
  result: PlantResult;
  focusedUnit: PlantFocusId;
  drawerOpen: boolean;
  onFocusUnit: (unit: PlantFocusId) => void;
  onFocusRack: () => void;
  belowPfdSlot?: ReactNode;
  tankRunner?: TankSimRunner;
  onViewTank?: (id: TankId) => void;
  /** Fly the camera to V-102. */
  onViewV102?: () => void;
}

/** A tank on the flow strip: its live level (whole percent, so it re-renders only on a change of 1 %). */
function TankPill({ runner, id, onView }: { runner: TankSimRunner; id: TankId; onView?: (id: TankId) => void }) {
  const snap = useSyncExternalStore(
    runner.subscribe,
    () => {
      const t = runner.state.tanks[id];
      const a = t.alarms;
      const tone = a.LAHH.active || a.LALL.active || a.TAH.active ? 2 : a.LAH.active || a.LAL.active ? 1 : 0;
      return Math.round(t.levelPct) * 10 + tone;
    },
    () => 0,
  );
  const level = Math.floor(snap / 10);
  const tone = snap % 10;
  const color = tone === 2 ? C.statusError : tone === 1 ? C.statusWarning : C.statusSuccess;
  return (
    <button
      type="button"
      onClick={() => onView?.(id)}
      className="focus-ring hover-band inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors"
      style={{ borderColor: C.glassBorder, color: C.textPrimary }}
      aria-label={`${TANK_SPECS[id].tag} ${TANK_SPECS[id].service}, level ${level} percent`}
    >
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
      <span>{TANK_SPECS[id].tag}</span>
      <span style={{ color: tone ? color : C.textSecondary }}>{level}%</span>
    </button>
  );
}

function statusDotColor(status: PlantUnitStatus): string {
  if (status === 'alarm') return C.statusError;
  if (status === 'warning') return C.statusWarning;
  return C.statusSuccess;
}

function StreamCompositionCard({
  stream,
  bubblePointC,
  onClose,
}: {
  stream: PlantStream;
  bubblePointC?: number;
  onClose: () => void;
}) {
  const sp = stream.speciesKmolH;
  const rows: Array<{ label: string; kmolH: number; kgH: number; molPct: number }> = [
    {
      label: 'Propylene Oxide (PO)',
      kmolH: sp.po,
      kgH: sp.po * PLANT_MW.po,
      molPct: stream.moleFrac.po * 100,
    },
    {
      label: 'Methanol (MeOH)',
      kmolH: sp.meoh,
      kgH: sp.meoh * PLANT_MW.meoh,
      molPct: stream.moleFrac.meoh * 100,
    },
    {
      label: 'Water (H₂O)',
      kmolH: sp.h2o,
      kgH: sp.h2o * PLANT_MW.h2o,
      molPct: stream.moleFrac.h2o * 100,
    },
    {
      label: 'Propylene Glycol (PG)',
      kmolH: sp.pg,
      kgH: sp.pg * PLANT_MW.pg,
      molPct: stream.moleFrac.pg * 100,
    },
  ];

  return (
    <div
      className="glass-strong pointer-events-auto mt-1.5 w-[310px] rounded-[16px] p-3 text-[11.5px] shadow-xl"
      role="region"
      aria-label={`${stream.id} composition details`}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] font-extrabold tracking-[0.1em]" style={{ color: C.accentPrimary }}>
            {stream.label}
          </div>
          <div className="mt-0.5 font-mono text-[10.5px]" style={{ color: C.textSecondary }}>
            {stream.tempC.toFixed(1)} °C · {stream.pressureBar.toFixed(2)} bar ·{' '}
            {stream.massFlowKgH.toFixed(0)} kg/h · <i className="italic">q</i> = {stream.q.toFixed(3)}
            {stream.vaporFrac > 0.004 ? ` (${(stream.vaporFrac * 100).toFixed(1)}% vapor)` : ''}
          </div>
          {bubblePointC !== undefined && (
            <div className="font-mono text-[10px]" style={{ color: C.textMuted }}>
              <MathText text={`Feed bubble point (T_bub): ${bubblePointC.toFixed(1)} °C`} />
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="focus-ring rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] font-bold"
          style={{ borderColor: C.glassBorder, color: C.textSecondary }}
        >
          CLOSE
        </button>
      </div>

      <div className="mt-2 space-y-1 border-t pt-2 font-mono text-[10px]" style={{ borderColor: C.glassBorder }}>
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between">
            <span style={{ color: C.textSecondary }}>{r.label}</span>
            <span className="font-bold" style={{ color: C.textPrimary }}>
              {r.molPct.toFixed(1)}% · {r.kgH.toFixed(0)} kg/h
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PlantPfdBar({
  result,
  focusedUnit,
  drawerOpen,
  onFocusUnit,
  onFocusRack,
  belowPfdSlot,
  tankRunner,
  onViewTank,
  onViewV102,
}: PlantPfdBarProps) {
  const [inspectStream, setInspectStream] = useState<'S-2' | 'S-3' | 'S-7' | null>(null);
  const { s1, s2, s3, s4, s5, s7, sVent } = result.streams;
  const s3Flashing = s3.vaporFrac > 0.005;
  const v102 = result.v102;

  return (
    <div
      className={`pointer-events-none absolute left-3 top-[94px] z-20 flex flex-col items-start gap-2 sm:top-[56px] md:top-[58px] ${
        drawerOpen ? 'md:max-w-[calc(100vw-384px)] xl:max-w-[calc(100vw-404px)]' : 'max-w-[calc(100vw-24px)]'
      }`}
    >
      <div
        className="glass no-scrollbar pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full px-2 py-1 font-mono text-[9.5px] font-bold"
        role="navigation"
        aria-label="Interactive process flow diagram train"
        data-tour="pfd"
      >
        {tankRunner && (
          <>
            <TankPill runner={tankRunner} id="t100" onView={onViewTank} />
            <ArrowRight className="h-2.5 w-2.5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />
          </>
        )}

        {/* S-1 Fresh Feed Pill */}
        <button
          type="button"
          onClick={() => onFocusUnit('overview')}
          aria-pressed={focusedUnit === 'overview'}
          className="focus-ring hover-band inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 transition-colors"
          style={{
            backgroundColor: focusedUnit === 'overview' ? C.bgElevated : 'transparent',
            color: focusedUnit === 'overview' ? C.accentPrimary : C.textSecondary,
          }}
        >
          <Layers className="h-3 w-3" aria-hidden="true" />
          <span>S-1</span>
          <span className="hidden xl:inline" style={{ color: C.textMuted }}>
            {s1.tempC.toFixed(0)}°C
          </span>
        </button>

        <ArrowRight className="h-2.5 w-2.5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />

        {/* R-100 Unit Node */}
        <button
          type="button"
          onClick={() => onFocusUnit('r100')}
          aria-pressed={focusedUnit === 'r100'}
          className="focus-ring hover-band inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors"
          style={{
            borderColor: focusedUnit === 'r100' ? C.accentPrimary : C.glassBorder,
            backgroundColor: focusedUnit === 'r100' ? C.bgElevated : 'transparent',
            color: focusedUnit === 'r100' ? C.accentPrimary : C.textPrimary,
          }}
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: statusDotColor(result.unitStatus.r100) }}
            aria-hidden="true"
          />
          <span>R-100</span>
          <span style={{ color: C.textSecondary }}>
            {result.r100.tempC.toFixed(0)}°C · {(result.r100.conversion * 100).toFixed(0)}%
          </span>
        </button>

        <ArrowRight className="h-2.5 w-2.5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />

        {/* S-2 Stream Pill */}
        <button
          type="button"
          onClick={() => {
            setInspectStream((prev) => (prev === 'S-2' ? null : 'S-2'));
            onFocusRack();
          }}
          aria-expanded={inspectStream === 'S-2'}
          className="focus-ring hover-band inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 transition-colors"
          style={{
            borderColor: inspectStream === 'S-2' ? C.accentPrimary : C.glassBorder,
            color: result.unitStatus.r100 !== 'in_spec' ? C.statusWarning : C.textSecondary,
          }}
        >
          <span>S-2 {s2.tempC.toFixed(0)}°C</span>
          <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
        </button>

        <ArrowRight className="h-2.5 w-2.5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />

        {/* E-100 Unit Node */}
        <button
          type="button"
          onClick={() => onFocusUnit('e100')}
          aria-pressed={focusedUnit === 'e100'}
          className="focus-ring hover-band inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors"
          style={{
            borderColor: focusedUnit === 'e100' ? C.accentPrimary : C.glassBorder,
            backgroundColor: focusedUnit === 'e100' ? C.bgElevated : 'transparent',
            color: focusedUnit === 'e100' ? C.accentPrimary : C.textPrimary,
          }}
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: statusDotColor(result.unitStatus.e100) }}
            aria-hidden="true"
          />
          <span>E-100</span>
          <span style={{ color: C.textSecondary }}>
            {result.e100.dutyKW.toFixed(0)} kW · <i className="italic">U</i>={result.e100.uOverallWm2K.toFixed(0)}
          </span>
        </button>

        <ArrowRight className="h-2.5 w-2.5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />

        {/* S-3 Stream Pill */}
        <button
          type="button"
          onClick={() => {
            setInspectStream((prev) => (prev === 'S-3' ? null : 'S-3'));
            onFocusRack();
          }}
          aria-expanded={inspectStream === 'S-3'}
          className="focus-ring hover-band inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 transition-colors"
          style={{
            borderColor: s3Flashing
              ? C.statusWarning
              : inspectStream === 'S-3'
                ? C.accentPrimary
                : C.glassBorder,
            color: s3Flashing ? C.statusWarning : C.textSecondary,
          }}
        >
          {s3Flashing && <Flame className="h-2.5 w-2.5" aria-hidden="true" />}
          <span>
            S-3 {s3.tempC.toFixed(0)} °C · <i className="italic">q</i>={s3.q.toFixed(2)}
          </span>
          <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
        </button>

        <ArrowRight className="h-2.5 w-2.5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />

        {/* V-102 Unit Node */}
        <button
          type="button"
          onClick={() => onViewV102?.()}
          className="focus-ring hover-band inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors"
          style={{ borderColor: C.glassBorder, color: v102 ? C.textPrimary : C.textMuted }}
          aria-label={
            v102
              ? `V-102 flash drum at ${v102.actualPressureBar.toFixed(2)} bar, ${Math.round(v102.poToColumnKgH)} kilograms per hour of PO on to T-101`
              : 'V-102 flash drum, bypassed'
          }
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: v102 ? statusDotColor(result.unitStatus.v102) : C.textMuted }}
            aria-hidden="true"
          />
          <span>V-102</span>
          <span style={{ color: C.textSecondary }}>
            {v102 ? `${v102.actualPressureBar.toFixed(2)} bar · PO ${Math.round(v102.poToColumnKgH)}` : 'bypassed'}
          </span>
        </button>

        <ArrowRight className="h-2.5 w-2.5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />

        {/* S-7 Stream Pill */}
        <button
          type="button"
          onClick={() => setInspectStream((prev) => (prev === 'S-7' ? null : 'S-7'))}
          aria-expanded={inspectStream === 'S-7'}
          className="focus-ring hover-band inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 transition-colors"
          style={{
            borderColor: inspectStream === 'S-7' ? C.accentPrimary : C.glassBorder,
            color: s7.vaporFrac > 0.005 ? C.statusWarning : C.textSecondary,
          }}
        >
          <span>
            S-7 {s7.tempC.toFixed(0)} °C · <i className="italic">q</i>={s7.q.toFixed(2)}
          </span>
          <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
        </button>

        <ArrowRight className="h-2.5 w-2.5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />

        {/* T-101 Unit Node */}
        <button
          type="button"
          onClick={() => onFocusUnit('t101')}
          aria-pressed={focusedUnit === 't101'}
          className="focus-ring hover-band inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors"
          style={{
            borderColor: focusedUnit === 't101' ? C.accentPrimary : C.glassBorder,
            backgroundColor: focusedUnit === 't101' ? C.bgElevated : 'transparent',
            color: focusedUnit === 't101' ? C.accentPrimary : C.textPrimary,
          }}
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: statusDotColor(result.unitStatus.t101) }}
            aria-hidden="true"
          />
          <span>T-101</span>
          <span style={{ color: result.t101.maxFloodFrac >= 0.85 ? C.statusError : C.textSecondary }}>
            {(result.t101.maxFloodFrac * 100).toFixed(0)}% FLD
          </span>
        </button>

        <ArrowRight className="h-2.5 w-2.5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />

        {tankRunner && (
          <>
            <TankPill runner={tankRunner} id="t102" onView={onViewTank} />
            <ArrowRight className="hidden h-2.5 w-2.5 shrink-0 2xl:inline" style={{ color: C.textMuted }} aria-hidden="true" />
          </>
        )}

        {/* S-4 / S-5 Outputs Summary */}
        <div
          className="hidden shrink-0 items-center gap-1.5 px-2 py-0.5 2xl:inline-flex"
          style={{ color: C.textMuted }}
        >
          <span>S-4 {(result.t101.xD * 100).toFixed(0)}% LK</span>
          <span>·</span>
          <span style={{ color: C.statusSuccess }}>
            PG {result.pgProdKgH.toFixed(0)} kg/h
          </span>
          {sVent.massFlowKgH > 1 && (
            <span style={{ color: C.statusError }}>
              · VENT {sVent.massFlowKgH.toFixed(0)} kg/h
            </span>
          )}
          <span className="sr-only">{s4.id} {s5.id}</span>
        </div>
      </div>

      {belowPfdSlot}

      {inspectStream === 'S-2' && (
        <StreamCompositionCard stream={s2} onClose={() => setInspectStream(null)} />
      )}
      {inspectStream === 'S-3' && <StreamCompositionCard stream={s3} onClose={() => setInspectStream(null)} />}
      {inspectStream === 'S-7' && (
        <StreamCompositionCard
          stream={s7}
          bubblePointC={result.t101.bubblePointFeedC}
          onClose={() => setInspectStream(null)}
        />
      )}
    </div>
  );
}
