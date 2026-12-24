'use client';

import { useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronDown, ChevronUp, Eye, Layers, Maximize2, Sparkles, X } from 'lucide-react';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import { C } from '@/lib/design/tokens';

export interface InspectedPart {
  id: string;
  tag: string;
  title: string;
  /** What kind of part it is, in this machine's words, and which of the three colours it wears. */
  kind: string;
  tier: 'core' | 'hydraulic' | 'instrumentation';
  summary: string;
  detail: string;
  equation: string;
  cameraPreset: string;
  provenanceIds: readonly string[];
  live: ReadonlyArray<{ label: string; value: string }>;
}

const TIER: Record<InspectedPart['tier'], { bg: string; text: string }> = {
  core: { bg: 'rgba(245, 158, 11, 0.14)', text: C.accentPrimary },
  hydraulic: { bg: 'rgba(14, 165, 233, 0.14)', text: '#38bdf8' },
  instrumentation: { bg: 'rgba(22, 163, 74, 0.14)', text: C.statusSuccess },
};

const PILL = 'focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold';
const ASIDE = 'glass-strong cstr-inspector-aside absolute inset-x-2 bottom-2 top-auto z-40 rounded-[20px] md:inset-x-auto md:bottom-auto md:left-3 md:z-20';

/** What a tapped part is, what it does and what it reads now. A short sheet on phones, a card on desktop. */
export function PartInspector({
  part: record,
  empty,
  machine,
  open,
  onClose,
  onFocusCamera,
  onOpenProvenance,
  ghostActive,
  isolateActive,
  onToggleGhost,
  onToggleIsolate,
  onAskGibbs,
}: {
  part: InspectedPart | null;
  /** Shown while no part is selected. */
  empty: { title: string; hint: ReactNode };
  /** What a person calls the machine, e.g. "pump". */
  machine: string;
  open: boolean;
  onClose: () => void;
  onFocusCamera: (presetId: string) => void;
  onOpenProvenance: (id: string) => void;
  ghostActive: boolean;
  isolateActive: boolean;
  onToggleGhost: () => void;
  onToggleIsolate: () => void;
  onAskGibbs: (prompt: string) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (!open) return null;

  const close = (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close inspector"
      className="focus-ring hover-band shrink-0 rounded-md border p-1"
      style={{ borderColor: C.glassBorder, color: C.textSecondary }}
    >
      <X className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );

  if (!record) {
    return (
      <aside className={`${ASIDE} p-3.5 md:w-[280px] md:p-4`} aria-label={`Parts of the ${machine}`}>
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-[14.5px] font-bold" style={{ color: C.textPrimary }}>
            {empty.title}
          </h2>
          {close}
        </div>
        <p className="mt-2 text-[12px] leading-relaxed" style={{ color: C.textSecondary }}>
          {empty.hint}
        </p>
      </aside>
    );
  }

  const tier = TIER[record.tier];
  const expanded = expandedId === record.id;
  const toggle = (on: boolean) => ({
    borderColor: on ? C.accentPrimary : C.glassBorder,
    color: on ? C.accentPrimary : C.textPrimary,
    backgroundColor: on ? C.chipBg : C.bgElevated,
  });

  return (
    <aside
      className={`${ASIDE} overflow-y-auto md:max-h-[calc(100dvh-230px)] md:w-[292px] md:p-4 ${expanded ? 'max-h-[54dvh] p-3' : 'max-h-[30dvh] p-2.5'}`}
      aria-label={`Inspector for ${record.title}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full border px-2 py-0.5 text-[10px] font-medium" style={{ borderColor: C.glassBorder, backgroundColor: tier.bg, color: tier.text }}>
              {record.kind}
            </span>
            <span className="font-mono text-[10px] font-bold" style={{ color: C.textMuted }}>
              {record.tag}
            </span>
          </div>
          <h2 className="mt-0.5 truncate text-[14px] font-bold leading-snug md:mt-1 md:whitespace-normal" style={{ color: C.textPrimary }}>
            {record.title}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setExpandedId(expanded ? null : record.id)}
            aria-expanded={expanded}
            className={`${PILL} md:hidden`}
            style={{ borderColor: C.glassBorder, color: C.textSecondary, backgroundColor: C.bgBase }}
          >
            {expanded ? 'Less' : 'More'}
            {expanded ? <ChevronDown className="h-3 w-3" aria-hidden="true" /> : <ChevronUp className="h-3 w-3" aria-hidden="true" />}
          </button>
          {close}
        </div>
      </div>

      <p className={`mt-1.5 text-[11.5px] leading-relaxed md:mt-2 ${expanded ? '' : 'line-clamp-2 md:line-clamp-none'}`} style={{ color: C.textSecondary }}>
        <MathText text={record.summary} />
      </p>
      <p className={`mt-1 text-[11px] leading-relaxed ${expanded ? 'block' : 'hidden md:block'}`} style={{ color: C.textMuted }}>
        <MathText text={record.detail} />
      </p>
      <EquationBlock equation={record.equation} label="Governing Model" compact className={`mt-2.5 ${expanded ? 'block' : 'hidden md:block'}`} />

      <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px] md:mt-2.5">
        {record.live.slice(0, 6).map(({ label, value }, i) => (
          <div
            key={label}
            className={`rounded-lg border px-2 py-1 ${!expanded && i >= 2 ? 'hidden md:block' : ''}`}
            style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
          >
            <div className="truncate" style={{ color: C.textMuted }}>
              <MathText text={label} />
            </div>
            <strong className="font-mono" style={{ color: C.textPrimary }}>
              {value}
            </strong>
          </div>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 md:mt-3">
        <button type="button" onClick={onToggleGhost} aria-pressed={ghostActive} className={PILL} style={toggle(ghostActive)}>
          <Layers className="h-3 w-3" aria-hidden="true" />
          {ghostActive ? 'Ghosting' : 'Ghost'}
        </button>
        <button type="button" onClick={onToggleIsolate} aria-pressed={isolateActive} className={PILL} style={toggle(isolateActive)}>
          <Eye className="h-3 w-3" aria-hidden="true" />
          {isolateActive ? 'Show all' : 'Isolate'}
        </button>
        <button type="button" onClick={() => onFocusCamera(record.cameraPreset)} className={PILL} style={{ borderColor: C.glassBorder, color: C.textPrimary }}>
          <Maximize2 className="h-3 w-3" aria-hidden="true" />
          Frame part
        </button>
        <button
          type="button"
          onClick={() => onAskGibbs(`Explain the ${record.title} and what it is doing in the ${machine} right now.`)}
          className={PILL}
          style={{ borderColor: C.ctaBorder, backgroundColor: C.ctaBg, color: C.ctaText }}
        >
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          Ask Gibbs
        </button>
      </div>

      <div className={`mt-2.5 flex-wrap gap-1 border-t pt-2 ${expanded ? 'flex' : 'hidden md:flex'}`} style={{ borderColor: C.glassBorder }}>
        {record.provenanceIds.map((pid) => (
          <button
            key={pid}
            type="button"
            onClick={() => onOpenProvenance(pid)}
            className="focus-ring inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold"
            style={{ borderColor: C.glassBorder, color: C.accentPrimary }}
          >
            {pid}
            <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
          </button>
        ))}
      </div>
    </aside>
  );
}
