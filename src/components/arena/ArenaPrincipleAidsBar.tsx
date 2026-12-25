'use client';

import { useState, type ReactNode } from 'react';
import {
  ChevronDown,
  Cpu,
  Crosshair,
  Eye,
  Flame,
  GitCompareArrows,
  HelpCircle,
  Layers,
  Layers2,
  MessageSquare,
  RotateCcw,
  SlidersHorizontal,
  Tag,
  Wind,
  X,
} from 'lucide-react';
import type { ArenaColorOption, ArenaTeardownConfig } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';
import { useTalking } from '@/lib/gibbs/talkSession';
import type { SpatialTarget } from '@/lib/three/spatialRegistry';
import type { ColorMode3D, ShellMode, StageOverlays3D } from '@/lib/three/types';
import { PartsQuickJump } from './PartsQuickJump';

const DEFAULT_COLOR_OPTIONS: ArenaColorOption[] = [
  { id: 'realistic', label: 'Real' },
  { id: 'composition', label: 'Composition' },
  { id: 'temperature', label: 'Temperature' },
];

const SHELL_LABELS: Record<ShellMode, string> = {
  assembled: 'Assembled',
  cutaway: 'Cutaway',
  glass: 'Glass',
};

const DEFAULT_TEARDOWN_CONFIG: ArenaTeardownConfig = {
  title: 'Take apart',
  stages: [
    { maxProgress: 0.05, label: 'Assembled' },
    { maxProgress: 0.38, label: 'Stage 1: Outer Guards' },
    { maxProgress: 0.72, label: 'Stage 2: Auxiliaries' },
    { maxProgress: 1.0, label: 'Stage 3: Core Internals' },
  ],
  presets: [
    { label: 'Closed', value: 0 },
    { label: 'Half', value: 0.55 },
    { label: 'All apart', value: 1.0 },
  ],
};

export interface ArenaPrincipleAidsBarProps {
  shellMode: ShellMode;
  onShellModeChange: (mode: ShellMode) => void;
  colorMode: ColorMode3D;
  onColorModeChange: (mode: ColorMode3D) => void;
  colorModeOptions?: ArenaColorOption[];
  teardownConfig?: ArenaTeardownConfig;
  overlays: StageOverlays3D;
  onOverlaysChange: (next: StageOverlays3D) => void;
  hasSelectedPart: boolean;
  hasBaseline: boolean;
  viewingBaseline: boolean;
  onToggleViewingBaseline: () => void;
  drawerOpen?: boolean;
  lowPower?: boolean;
  onToggleLowPower?: () => void;
  onOpenFeedback?: () => void;
  /** Replays the guided tour from the phone view menu. */
  onOpenTour?: () => void;
  spatialTargets?: SpatialTarget[];
  selectedPartId?: string | null;
  onSelectPart?: (partId: string) => void;
  belowBarSlot?: ReactNode;
}

export function ArenaPrincipleAidsBar({
  shellMode,
  onShellModeChange,
  colorMode,
  onColorModeChange,
  colorModeOptions = DEFAULT_COLOR_OPTIONS,
  teardownConfig = DEFAULT_TEARDOWN_CONFIG,
  overlays,
  onOverlaysChange,
  hasSelectedPart,
  hasBaseline,
  viewingBaseline,
  onToggleViewingBaseline,
  drawerOpen = true,
  lowPower = false,
  onToggleLowPower,
  onOpenFeedback,
  onOpenTour,
  spatialTargets,
  selectedPartId = null,
  onSelectPart,
  belowBarSlot,
}: ArenaPrincipleAidsBarProps) {
  const talking = useTalking();
  const [teardownOpen, setTeardownOpen] = useState(false);
  const [partsOpen, setPartsOpen] = useState(false);
  const [partsHint, setPartsHint] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobilePartsOpen, setMobilePartsOpen] = useState(false);

  const toggleOverlay = (key: 'flowPath' | 'heatPath' | 'pidTags') => {
    // Most of what flows is inside: showing the flow opens a closed machine.
    if (key === 'flowPath' && !overlays.flowPath && shellMode === 'assembled') onShellModeChange('cutaway');
    onOverlaysChange({ ...overlays, [key]: !overlays[key] });
  };

  const handleToggleIsolate = (mobile = false) => {
    if (!hasSelectedPart && !overlays.isolate) {
      setPartsHint('Select any 3D part below to isolate it');
      if (mobile) {
        setMobilePartsOpen(true);
      } else {
        setTeardownOpen(false);
        setPartsOpen(true);
      }
      return;
    }
    const nextIsolate = !overlays.isolate;
    onOverlaysChange({
      ...overlays,
      isolate: nextIsolate,
      ghost: nextIsolate ? false : overlays.ghost,
    });
  };

  const handleToggleGhost = (mobile = false) => {
    if (!hasSelectedPart && !overlays.ghost) {
      setPartsHint('Select any 3D part below to ghost surrounding steel');
      if (mobile) {
        setMobilePartsOpen(true);
      } else {
        setTeardownOpen(false);
        setPartsOpen(true);
      }
      return;
    }
    const nextGhost = !overlays.ghost;
    onOverlaysChange({
      ...overlays,
      ghost: nextGhost,
      isolate: nextGhost ? false : overlays.isolate,
    });
  };

  const activeTeardownLabel =
    teardownConfig.stages.find((stage) => overlays.explode <= stage.maxProgress)?.label ??
    teardownConfig.stages[teardownConfig.stages.length - 1]?.label ??
    'Assembled';

  return (
    <div
      className={`${talking ? 'hidden' : 'flex'} pointer-events-none absolute left-3 top-[94px] max-w-[calc(100vw-24px)] flex-col items-start gap-2 sm:top-[56px] md:top-[58px] ${
        partsOpen || teardownOpen || mobileMenuOpen ? 'z-[25]' : 'z-20'
      } ${
        drawerOpen ? 'md:max-w-[calc(100vw-384px)] xl:max-w-[calc(100vw-404px)]' : ''
      }`}
    >
      {/* One View menu on every screen: shell, colour, overlays, parts, teardown */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-expanded={mobileMenuOpen}
          className="glass focus-ring hover-band pointer-events-auto inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-semibold"
          style={{
            color: mobileMenuOpen ? C.accentPrimary : C.textPrimary,
            borderColor: mobileMenuOpen ? C.accentPrimary : undefined,
          }}
        >
          <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
          <span>
            View <span style={{ color: C.textMuted }}>· {SHELL_LABELS[shellMode]}</span>
          </span>
          <ChevronDown
            className={`h-3 w-3 transition-transform ${mobileMenuOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {hasBaseline && (
          <button
            type="button"
            onClick={onToggleViewingBaseline}
            aria-pressed={viewingBaseline}
            className="glass focus-ring hover-band pointer-events-auto inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-semibold"
            style={{
              backgroundColor: viewingBaseline ? C.accentPrimary : undefined,
              color: viewingBaseline ? C.onAccentPrimary : C.textPrimary,
            }}
          >
            <GitCompareArrows className="h-3 w-3" aria-hidden="true" />
            {viewingBaseline ? 'Showing baseline' : 'Compare'}
          </button>
        )}
      </div>

      {/* Mobile Expandable 3D View & Controls Popover */}
      {mobileMenuOpen && (
        <div
          className="glass-strong pointer-events-auto flex w-[min(320px,calc(100vw-24px))] flex-col gap-3 rounded-[18px] p-3.5"
          role="region"
          aria-label="3D view controls"
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold" style={{ color: C.textPrimary }}>
              View
            </span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close 3D view menu"
              className="focus-ring rounded-md border p-1"
              style={{ borderColor: C.glassBorder, color: C.textSecondary }}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          <div
            className="grid grid-cols-3 overflow-hidden rounded-full border text-[12px] font-medium"
            style={{ borderColor: C.glassBorder }}
            role="group"
            aria-label="Mobile shell mode"
          >
            {(
              [
                ['assembled', 'Assembled'],
                ['cutaway', 'Cutaway'],
                ['glass', 'Glass'],
              ] as const
            ).map(([val, label], idx) => (
              <button
                key={val}
                type="button"
                onClick={() => onShellModeChange(val)}
                aria-pressed={shellMode === val}
                className={`focus-ring py-1.5 text-center transition-colors ${idx > 0 ? 'border-l' : ''}`}
                style={{
                  borderColor: C.glassBorder,
                  backgroundColor: shellMode === val ? C.bgElevated : 'transparent',
                  color: shellMode === val ? C.textPrimary : C.textSecondary,
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            className="grid overflow-hidden rounded-full border text-[12px] font-medium"
            style={{
              borderColor: C.glassBorder,
              gridTemplateColumns: `repeat(${colorModeOptions.length}, minmax(0, 1fr))`,
            }}
            role="group"
            aria-label="Mobile colormap mode"
          >
            {colorModeOptions.map((opt, idx) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onColorModeChange(opt.id)}
                aria-pressed={colorMode === opt.id}
                className={`focus-ring truncate px-1 py-1.5 text-center transition-colors ${idx > 0 ? 'border-l' : ''}`}
                style={{
                  borderColor: C.glassBorder,
                  backgroundColor: colorMode === opt.id ? C.bgElevated : 'transparent',
                  color: colorMode === opt.id ? C.textPrimary : C.textSecondary,
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => toggleOverlay('flowPath')}
              aria-pressed={overlays.flowPath}
              className="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
              style={{
                borderColor: overlays.flowPath ? C.accentPrimary : C.glassBorder,
                color: overlays.flowPath ? C.accentPrimary : C.textSecondary,
                backgroundColor: C.bgBase,
              }}
            >
              <Wind className="h-3 w-3" aria-hidden="true" />
              Flow
            </button>
            <button
              type="button"
              onClick={() => toggleOverlay('heatPath')}
              aria-pressed={overlays.heatPath}
              className="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
              style={{
                borderColor: overlays.heatPath ? C.energy : C.glassBorder,
                color: overlays.heatPath ? C.energy : C.textSecondary,
                backgroundColor: C.bgBase,
              }}
            >
              <Flame className="h-3 w-3" aria-hidden="true" />
              Heat
            </button>
            <button
              type="button"
              onClick={() => handleToggleIsolate(true)}
              aria-pressed={overlays.isolate}
              title={
                hasSelectedPart
                  ? 'Isolate selected assembly'
                  : 'Select any part first (or pick from PARTS) to isolate'
              }
              className={`focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium ${
                !hasSelectedPart && !overlays.isolate ? 'opacity-60' : ''
              }`}
              style={{
                borderColor: overlays.isolate ? C.accentPrimary : C.glassBorder,
                color: overlays.isolate ? C.accentPrimary : C.textSecondary,
                backgroundColor: C.bgBase,
              }}
            >
              <Eye className="h-3 w-3" aria-hidden="true" />
              Isolate
            </button>
            <button
              type="button"
              onClick={() => handleToggleGhost(true)}
              aria-pressed={Boolean(overlays.ghost)}
              title={
                hasSelectedPart
                  ? 'Ghost non-focused steel around selected part'
                  : 'Select any part first to ghost surrounding steel'
              }
              className={`focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium ${
                !hasSelectedPart && !overlays.ghost ? 'opacity-60' : ''
              }`}
              style={{
                borderColor: overlays.ghost ? C.accentPrimary : C.glassBorder,
                color: overlays.ghost ? C.accentPrimary : C.textSecondary,
                backgroundColor: C.bgBase,
              }}
            >
              <Layers2 className="h-3 w-3" aria-hidden="true" />
              Ghost
            </button>
            <button
              type="button"
              onClick={() => toggleOverlay('pidTags')}
              aria-pressed={Boolean(overlays.pidTags)}
              title="Toggle top-level P&ID unit badges"
              className="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
              style={{
                borderColor: overlays.pidTags ? C.accentPrimary : C.glassBorder,
                color: overlays.pidTags ? C.accentPrimary : C.textSecondary,
                backgroundColor: C.bgBase,
              }}
            >
              <Tag className="h-3 w-3" aria-hidden="true" />
              Tags
            </button>
            {spatialTargets && spatialTargets.length > 0 && onSelectPart && (
              <button
                type="button"
                onClick={() => {
                  setPartsHint(null);
                  setMobilePartsOpen((v) => !v);
                }}
                aria-expanded={mobilePartsOpen}
                className="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                style={{
                  borderColor: mobilePartsOpen ? C.accentPrimary : C.glassBorder,
                  color: mobilePartsOpen ? C.accentPrimary : C.textSecondary,
                  backgroundColor: C.bgBase,
                }}
              >
                <Crosshair className="h-3 w-3" aria-hidden="true" />
                Parts
              </button>
            )}
          </div>

          {mobilePartsOpen && spatialTargets && spatialTargets.length > 0 && onSelectPart && (
            <PartsQuickJump
              compact
              targets={spatialTargets}
              selectedPartId={selectedPartId}
              hintMessage={partsHint}
              onSelectPart={(pid) => {
                setPartsHint(null);
                onSelectPart(pid);
                setMobilePartsOpen(false);
                setMobileMenuOpen(false);
              }}
              onClose={() => {
                setPartsHint(null);
                setMobilePartsOpen(false);
              }}
            />
          )}

          <div>
            <div className="flex items-baseline justify-between text-[10.5px]">
              <span className="font-medium" style={{ color: C.textSecondary }}>
                {teardownConfig.title} · {activeTeardownLabel}
              </span>
              <span className="font-mono font-bold" style={{ color: C.textPrimary }}>
                {Math.round(overlays.explode * 100)}%
              </span>
            </div>
            <input
              type="range"
              className="op-slider mt-1"
              min={0}
              max={1}
              step={0.01}
              value={overlays.explode}
              aria-label="Mobile equipment teardown explosion progress"
              onChange={(e) => onOverlaysChange({ ...overlays, explode: Number(e.target.value) })}
              style={
                {
                  '--op-fill': `linear-gradient(to right, var(--fs-ink) 0%, var(--fs-ink) ${overlays.explode * 100}%, var(--fs-band-line) ${overlays.explode * 100}%, var(--fs-band-line) 100%)`,
                } as React.CSSProperties
              }
            />
          </div>

          <div className="flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: C.glassBorder }}>
            {onToggleLowPower && (
              <button
                type="button"
                onClick={onToggleLowPower}
                aria-pressed={lowPower}
                className="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                style={{
                  borderColor: lowPower ? C.statusSuccess : C.glassBorder,
                  color: lowPower ? C.statusSuccess : C.textSecondary,
                  backgroundColor: C.bgBase,
                }}
              >
                <Cpu className="h-3 w-3" aria-hidden="true" />
                {lowPower ? 'Eco graphics on' : 'Eco graphics'}
              </button>
            )}
            {onOpenFeedback && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenFeedback();
                }}
                className="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                style={{
                  borderColor: C.glassBorder,
                  color: '#25D366',
                  backgroundColor: C.bgBase,
                }}
              >
                <MessageSquare className="h-3 w-3" aria-hidden="true" />
                Feedback
              </button>
            )}
            {onOpenTour && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenTour();
                }}
                className="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium"
                style={{ borderColor: C.glassBorder, color: C.textSecondary, backgroundColor: C.bgBase }}
              >
                <HelpCircle className="h-3 w-3" aria-hidden="true" />
                Take the tour
              </button>
            )}
          </div>
        </div>
      )}

      {belowBarSlot}
    </div>
  );
}
