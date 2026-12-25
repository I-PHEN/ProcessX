'use client';

import { X } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { capital } from '@/lib/arena/partNotes';
import type { usePartSpotlight } from '@/lib/arena/usePartSpotlight';

const PILL = 'focus-ring hover-band inline-flex h-9 items-center rounded-full border px-3.5 text-[12.5px] font-semibold';

/** What you are looking at: its name, one plain sentence and what it reads now. */
export function PartCard({
  spot,
  alone,
  actions,
}: {
  spot: ReturnType<typeof usePartSpotlight>;
  alone: boolean;
  /** Things they can do to this part here and now. */
  actions?: ReadonlyArray<{ label: string; on: boolean; act: () => void }>;
}) {
  const { card } = spot;
  if (!card) return null;
  return (
    <section
      data-testid="part-card"
      aria-label={`About the ${card.name}`}
      className="pointer-events-auto w-full max-w-[560px] rounded-[20px] border px-4 py-3 shadow-lg"
      // Solid, not glass: it opens on every tap, and blurring live 3D costs frames.
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      <div className="flex items-start gap-3">
        <h2 className="min-w-0 flex-1 text-[17px] font-bold leading-snug">{capital(card.name)}</h2>
        <button type="button" onClick={spot.bringBack} aria-label="Show the whole machine" className="focus-ring hover-band -mr-1.5 -mt-0.5 rounded-full p-1.5" style={{ color: C.textSecondary }}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-0.5 text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>
        {card.line}
      </p>
      {actions && actions.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label={`Change the ${card.name}`}>
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={a.act}
              aria-pressed={a.on}
              className={PILL}
              style={a.on ? { borderColor: C.accentPrimary, backgroundColor: C.accentPrimary, color: C.onAccentPrimary } : { borderColor: C.glassBorder, color: C.textPrimary }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-[13px]" style={{ color: C.textSecondary }}>
          {card.reading.label}{' '}
          <strong className="whitespace-nowrap text-[15px] tabular-nums" style={{ color: C.textPrimary }}>
            {card.reading.value}
          </strong>
        </p>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={spot.toggleAlone} aria-pressed={alone} className={PILL} style={{ borderColor: alone ? C.accentPrimary : C.glassBorder, color: alone ? C.accentPrimary : C.textPrimary }}>
            {alone ? 'Show the rest' : 'Only this part'}
          </button>
          <button type="button" onClick={spot.openInspector} className={PILL} style={{ borderColor: C.glassBorder, color: C.textPrimary }}>
            More
          </button>
        </div>
      </div>
    </section>
  );
}
