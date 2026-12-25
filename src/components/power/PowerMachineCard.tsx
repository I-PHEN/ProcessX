'use client';

import Link from 'next/link';
import { ArrowRight, Search, X } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { powerCard } from '@/lib/power/cards';
import type { PowerMachineId } from '@/lib/power/layout';
import { type StationInput, STATION_BASELINE, STATION_RANGE, type StationResult } from '@/lib/power/station';

const GO = 'focus-ring inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold';

/** The machine you tapped: what it is, one live number, and one thing to do. */
export function PowerMachineCard({ machine, result, atDesign, inside, onInput, onInside, onPlay, onClose }: {
  machine: PowerMachineId;
  result: StationResult;
  /** The same fire on an ordinary evening, to say what the weather costs. */
  atDesign: StationResult;
  inside: boolean;
  onInput: (next: StationInput) => void;
  onInside: (view: string | null) => void;
  onPlay: () => void;
  onClose: () => void;
}) {
  const card = powerCard(machine, result);
  const { input } = result;
  const primary = { backgroundColor: C.accentPrimary, color: C.onAccentPrimary };
  const cost = (result.cityKW - atDesign.cityKW) / 1000;
  return (
    <section
      data-testid="machine-card"
      aria-label={`About the ${card.name.toLowerCase()}`}
      className="pointer-events-auto w-full max-w-[460px] rounded-[20px] border px-4 py-3 shadow-lg md:absolute md:bottom-12 md:left-0 md:max-w-[350px]"
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      <div className="flex items-start gap-3">
        <h2 className="min-w-0 flex-1 text-[17px] font-bold leading-snug">{card.name}</h2>
        <button type="button" onClick={onClose} aria-label="Show the whole station" className="focus-ring hover-band -mr-1.5 -mt-0.5 rounded-full p-1.5" style={{ color: C.textSecondary }}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-0.5 text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>{card.line}</p>

      {card.control && (
        <label className="mt-2.5 block text-[13px]" style={{ color: C.textSecondary }}>
          <span className="flex justify-between">
            <span>{card.control === 'fire' ? 'Fire' : 'Air outside'}</span>
            <strong className="tabular-nums" style={{ color: C.textPrimary }}>{card.control === 'fire' ? `${input.firePct} %` : `${input.airC} °C`}</strong>
          </span>
          <input
            type="range"
            min={STATION_RANGE[card.control === 'fire' ? 'firePct' : 'airC'][0]}
            max={STATION_RANGE[card.control === 'fire' ? 'firePct' : 'airC'][1]}
            step={card.control === 'fire' ? 5 : 1}
            value={card.control === 'fire' ? input.firePct : input.airC}
            onChange={(e) => onInput(card.control === 'fire' ? { ...input, firePct: Number(e.target.value) } : { ...input, airC: Number(e.target.value) })}
            className="mt-1 h-7 w-full cursor-pointer"
            style={{ accentColor: 'var(--accent-primary)' }}
          />
          <span className="block text-[12.5px]" aria-live="polite">
            {card.control === 'fire'
              ? `${(result.cityKW / 1000).toFixed(1)} MW reaches the city.`
              : Math.abs(cost) < 0.05
                ? `An ordinary evening at ${STATION_BASELINE.airC} °C.`
                : `Same fire, ${Math.abs(cost).toFixed(1)} MW ${cost < 0 ? 'less' : 'more'} for the city.`}
          </span>
        </label>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-[13px]" style={{ color: C.textSecondary }}>
          {card.reading.label}{' '}
          <strong className="whitespace-nowrap text-[15px] tabular-nums" style={{ color: C.textPrimary }}>{card.reading.value}</strong>
        </p>
        <div className="ml-auto flex items-center gap-1.5">
          {card.inside && (
            <button type="button" onClick={() => onInside(inside ? null : card.inside)} aria-pressed={inside} className={`${GO} hover-band border`} style={{ borderColor: C.glassBorder, color: C.textPrimary }}>
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              {inside ? 'Step back' : 'Look inside'}
            </button>
          )}
          {card.lab ? (
            <Link href={card.lab} className={GO} style={primary}>
              Open its lab
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          ) : (
            <button type="button" onClick={onPlay} className={GO} style={primary}>
              Run the evening
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
