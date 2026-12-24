'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { EquationBlock, MathText } from '@/components/ui/MathText';
import type { BoilerLiveRecord } from '@/lib/boiler/knowledge';
import { C } from '@/lib/design/tokens';

export interface BoilerInspectorProps {
  record: BoilerLiveRecord | null;
  open: boolean;
  onClose: () => void;
  onFocusCamera: (presetId: string) => void;
  onOpenProvenance: (id: string) => void;
  ghostActive: boolean;
  isolateActive: boolean;
  onToggleGhost: () => void;
  onToggleIsolate: () => void;
  onAskGibbs: (prompt: string) => void;
}

function Pill({ on = false, onClick, children }: { on?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on || undefined}
      className="focus-ring hover-band rounded-full border px-2.5 py-1 text-[10.5px] font-semibold"
      style={{ borderColor: on ? C.accentPrimary : C.glassBorder, color: on ? C.accentPrimary : C.textPrimary, backgroundColor: on ? C.chipBg : C.bgElevated }}
    >
      {children}
    </button>
  );
}

/** What a tapped part is, what it does and what it reads now. A short sheet on phones, a card on desktop. */
export function BoilerInspector({
  record, open, onClose, onFocusCamera, onOpenProvenance, ghostActive, isolateActive, onToggleGhost, onToggleIsolate, onAskGibbs,
}: BoilerInspectorProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (!open) return null;
  const expanded = Boolean(record && expandedId === record.id);
  const onlyDesktop = expanded ? '' : 'hidden md:block';

  return (
    <aside
      className={`glass-strong cstr-inspector-aside absolute inset-x-2 bottom-2 top-auto z-40 overflow-y-auto rounded-[20px] md:inset-x-auto md:bottom-auto md:left-3 md:z-20 md:max-h-[calc(100dvh-230px)] md:w-[292px] md:p-4 ${
        expanded ? 'max-h-[54dvh] p-3' : 'max-h-[30dvh] p-2.5'
      }`}
      aria-label={record ? `Hardware inspector for ${record.title}` : 'Boiler hardware overview'}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="font-mono text-[10px] font-bold" style={{ color: C.textMuted }}>
            {record?.tag ?? 'B-101'}
          </span>
          <h2 className="text-[14px] font-bold leading-snug" style={{ color: C.textPrimary }}>
            {record?.title ?? 'Steam boiler'}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {record && (
            <button
              type="button"
              onClick={() => setExpandedId(expanded ? null : record.id)}
              aria-expanded={expanded}
              className="focus-ring hover-band inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] font-bold md:hidden"
              style={{ borderColor: C.glassBorder, color: C.textSecondary, backgroundColor: C.bgBase }}
            >
              {expanded ? 'Less' : 'More'}
              {expanded ? <ChevronDown className="h-3 w-3" aria-hidden="true" /> : <ChevronUp className="h-3 w-3" aria-hidden="true" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="focus-ring hover-band rounded-md border p-1"
            style={{ borderColor: C.glassBorder, color: C.textSecondary }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {!record ? (
        <p className="mt-2 text-[12px] leading-relaxed" style={{ color: C.textSecondary }}>
          Tap a drum, the tube wall, the burner or a valve, or use Parts, to see what it does and what it reads now.
        </p>
      ) : (
        <>
          <p className={`mt-1.5 text-[11.5px] leading-relaxed ${expanded ? '' : 'line-clamp-2 md:line-clamp-none'}`} style={{ color: C.textSecondary }}>
            {record.summary}
          </p>
          <p className={`mt-1 text-[11px] leading-relaxed ${onlyDesktop}`} style={{ color: C.textMuted }}>
            {record.detail}
          </p>
          <EquationBlock equation={record.equation} label="Governing model" compact className={`mt-2.5 ${onlyDesktop}`} />
          <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[10px]">
            {record.live.map((v, i) => (
              <div
                key={v.label}
                className={`rounded-lg border px-2 py-1 ${!expanded && i >= 2 ? 'hidden md:block' : ''}`}
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase }}
              >
                <div className="truncate" style={{ color: C.textMuted }}>
                  <MathText text={v.label} />
                </div>
                <strong style={{ color: C.textPrimary }}>{v.value}</strong>
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Pill on={ghostActive} onClick={onToggleGhost}>{ghostActive ? 'Ghosting' : 'Ghost'}</Pill>
            <Pill on={isolateActive} onClick={onToggleIsolate}>{isolateActive ? 'Show all' : 'Isolate'}</Pill>
            <Pill onClick={() => onFocusCamera(record.cameraPreset)}>Frame part</Pill>
            <Pill onClick={() => onAskGibbs(`Explain the ${record.title.toLowerCase()} and what it is doing right now.`)}>Ask Gibbs</Pill>
          </div>
          <div className={`mt-2.5 border-t pt-2 ${onlyDesktop}`} style={{ borderColor: C.glassBorder }}>
            <div className="flex flex-wrap gap-1">
              {record.provenanceIds.map((pid) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => onOpenProvenance(pid)}
                  className="focus-ring rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold"
                  style={{ borderColor: C.glassBorder, color: C.accentPrimary }}
                >
                  {pid}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
