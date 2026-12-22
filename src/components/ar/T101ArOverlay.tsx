'use client';

/**
 * Lightweight UI layer for T-101 Tabletop AR:
 * 1. Android Chrome WebXR `dom-overlay` HUD (zero `backdrop-filter: blur()`, `beforexrselect`
 *    guards so dragging sliders never re-places T-101, live solver readouts + sound toggle).
 * 2. Clean, honest iOS / Desktop fallback modal with 1-tap copy link + direct interactive 3D cutaway CTA.
 */

import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Flame,
  Layers,
  Move,
  RotateCcw,
  RotateCw,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  arFallbackCopy,
  T101_AR_SCALE_PRESETS,
  T101_AR_SCENARIOS,
  t101TabletopDimensionsM,
  type T101ArSessionMode,
  type WebXrArStatus,
} from '@/lib/ar/t101ArConfig';
import type { PhysicsAudioControl } from '@/lib/audio/usePhysicsAudio';
import { C } from '@/lib/design/tokens';
import type { DistillationInput, DistillationResult } from '@/lib/distillation/schema';
import type { ShellMode, StageOverlays3D } from '@/lib/three/types';

export interface T101ArDomOverlayProps {
  hostRef: RefObject<HTMLDivElement | null>;
  active: boolean;
  mode?: T101ArSessionMode;
  surfaceFound: boolean;
  placed: boolean;
  scaleMultiplier: number;
  onScaleChange: (mult: number) => void;
  onRotateStep: () => void;
  onPlaceNow: () => void;
  onReposition: () => void;
  onExit: () => void;
  input: DistillationInput;
  result: DistillationResult;
  onInputChange: (next: DistillationInput) => void;
  shellMode: ShellMode;
  onShellModeChange: (mode: ShellMode) => void;
  overlays: StageOverlays3D;
  onToggleTeardown: () => void;
  physicsAudio: PhysicsAudioControl;
  errorMessage: string | null;
}

const SOLID_HUD_STYLE = {
  backgroundColor: 'rgba(9, 13, 21, 0.88)',
  borderColor: 'rgba(255, 255, 255, 0.14)',
} as const;

export function T101ArDomOverlay({
  hostRef,
  active,
  mode = 'webxr',
  surfaceFound,
  placed,
  scaleMultiplier,
  onScaleChange,
  onRotateStep,
  onPlaceNow,
  onReposition,
  onExit,
  input,
  result,
  onInputChange,
  shellMode,
  onShellModeChange,
  overlays,
  onToggleTeardown,
  physicsAudio,
  errorMessage,
}: T101ArDomOverlayProps) {
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const topBarRef = useRef<HTMLDivElement | null>(null);
  const bottomBarRef = useRef<HTMLDivElement | null>(null);

  // Stop WebXR `beforexrselect` on HUD controls so slider drags and button taps never re-place T-101.
  useEffect(() => {
    if (!active) return;
    const stopSelect = (e: Event) => {
      e.preventDefault();
    };
    const nodes = [topBarRef.current, bottomBarRef.current].filter(
      (n): n is HTMLDivElement => n !== null,
    );
    nodes.forEach((n) => n.addEventListener('beforexrselect', stopSelect));
    return () => {
      nodes.forEach((n) => n.removeEventListener('beforexrselect', stopSelect));
    };
  }, [active, controlsCollapsed, placed]);

  const floodPct = Math.round(result.hydraulics.maxJetFloodFrac * 100);
  const flooding =
    result.hydraulics.regime === 'flooding' ||
    result.hydraulics.regime === 'downcomer_flood' ||
    floodPct >= 85;
  const caution = !flooding && (result.hydraulics.regime === 'near_flood' || result.hydraulics.regime === 'weeping' || result.hydraulics.regime === 'dumping');
  const dims = t101TabletopDimensionsM(scaleMultiplier);

  return (
    <div
      ref={hostRef}
      className={
        active
          ? 'pointer-events-none fixed inset-0 z-50 flex flex-col justify-between px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] text-slate-100'
          : 'pointer-events-none invisible fixed inset-0 z-0'
      }
      aria-hidden={!active}
    >
      {active && (
        <>
          {/* Top Bar: live solver telemetry, Sound toggle, Exit AR */}
          <div ref={topBarRef} className="pointer-events-auto flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div
                className="flex items-center gap-2.5 rounded-full border px-3 py-1.5 font-mono text-[11px]"
                style={SOLID_HUD_STYLE}
              >
                <span className="font-bold text-sky-300">T-101 AR</span>
                <span>
                  x<sub>D</sub> <strong>{(result.xD * 100).toFixed(1)}%</strong>
                </span>
                <span
                  className={
                    flooding
                      ? 'font-bold text-red-400'
                      : caution
                        ? 'font-semibold text-amber-300'
                        : 'text-emerald-300'
                  }
                >
                  Flood {floodPct}%
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={physicsAudio.onToggle}
                  aria-pressed={physicsAudio.enabled}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold"
                  style={{
                    ...SOLID_HUD_STYLE,
                    borderColor: physicsAudio.enabled
                      ? flooding
                        ? '#f87171'
                        : '#38bdf8'
                      : 'rgba(255,255,255,0.16)',
                    color: physicsAudio.enabled
                      ? flooding
                        ? '#fca5a5'
                        : '#7dd3fc'
                      : '#cbd5e1',
                  }}
                >
                  {physicsAudio.enabled ? (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{physicsAudio.enabled ? 'Sound' : 'Muted'}</span>
                </button>
                <button
                  type="button"
                  onClick={onExit}
                  aria-label="Exit Tabletop AR"
                  className="inline-flex h-9 items-center gap-1 rounded-full border px-3 text-[12px] font-semibold text-white"
                  style={{
                    backgroundColor: 'rgba(220, 38, 38, 0.82)',
                    borderColor: 'rgba(248, 113, 113, 0.5)',
                  }}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Exit</span>
                </button>
              </div>
            </div>

            {errorMessage && (
              <div className="rounded-xl border border-red-400/40 bg-red-950/90 px-3 py-2 text-[12px] text-red-100">
                {errorMessage}
              </div>
            )}

            {!placed && (
              <div className="flex items-center justify-center">
                <div
                  className="flex items-center gap-2.5 rounded-full border px-3.5 py-2 text-[12.5px] font-medium text-white shadow-lg"
                  style={SOLID_HUD_STYLE}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      surfaceFound ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'
                    }`}
                  />
                  <span>
                    {surfaceFound
                      ? 'Desk found — tap to place T-101'
                      : 'Move phone slowly over your desk…'}
                  </span>
                  {surfaceFound && (
                    <button
                      type="button"
                      onClick={onPlaceNow}
                      className="rounded-full bg-sky-500 px-2.5 py-0.5 text-[11.5px] font-semibold text-slate-950"
                    >
                      Place here
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Deck: collapsible live solver sliders, scale/rotate, 1-tap flood */}
          <div ref={bottomBarRef} className="pointer-events-auto mx-auto w-full max-w-[440px]">
            <div className="rounded-[18px] border p-3 shadow-2xl" style={SOLID_HUD_STYLE}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {T101_AR_SCALE_PRESETS.map((preset) => {
                    const activeScale = Math.abs(scaleMultiplier - preset.multiplier) < 0.05;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onScaleChange(preset.multiplier)}
                        className="rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                        style={{
                          borderColor: activeScale ? '#38bdf8' : 'rgba(255,255,255,0.16)',
                          backgroundColor: activeScale ? 'rgba(56,189,248,0.2)' : 'transparent',
                          color: activeScale ? '#e0f2fe' : '#cbd5e1',
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={onRotateStep}
                    aria-label="Rotate T-101 45 degrees"
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-medium text-slate-200"
                  >
                    <RotateCw className="h-3 w-3" aria-hidden="true" />
                    Turn
                  </button>
                  {placed && mode === 'webxr' && (
                    <button
                      type="button"
                      onClick={onReposition}
                      className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-medium text-slate-200"
                    >
                      <Move className="h-3 w-3" aria-hidden="true" />
                      Move
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setControlsCollapsed((v) => !v)}
                  aria-label={controlsCollapsed ? 'Expand controls' : 'Collapse controls'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/15 text-slate-200"
                >
                  {controlsCollapsed ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              {!controlsCollapsed && (
                <div className="mt-2.5 space-y-2.5 border-t border-white/10 pt-2.5">
                  {/* Live Reflux Ratio & Feed Flow sliders */}
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-[11px]">
                      <div className="flex justify-between text-slate-300">
                        <span>Reflux R</span>
                        <strong className="font-mono text-white">
                          {input.refluxRatio.toFixed(2)}
                        </strong>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={6.5}
                        step={0.05}
                        value={input.refluxRatio}
                        onChange={(e) =>
                          onInputChange({ ...input, refluxRatio: Number(e.target.value) })
                        }
                        className="mt-1 w-full accent-sky-400"
                      />
                    </label>
                    <label className="block text-[11px]">
                      <div className="flex justify-between text-slate-300">
                        <span>Feed F</span>
                        <strong className="font-mono text-white">
                          {Math.round(input.feedFlow)} kmol/h
                        </strong>
                      </div>
                      <input
                        type="range"
                        min={180}
                        max={950}
                        step={10}
                        value={input.feedFlow}
                        onChange={(e) =>
                          onInputChange({ ...input, feedFlow: Number(e.target.value) })
                        }
                        className="mt-1 w-full accent-amber-400"
                      />
                    </label>
                  </div>

                  {/* Quick view & 1-tap physics fault triggers */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onShellModeChange(
                            shellMode === 'cutaway'
                              ? 'glass'
                              : shellMode === 'glass'
                                ? 'assembled'
                                : 'cutaway',
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-100"
                      >
                        <Layers className="h-3 w-3 text-sky-300" aria-hidden="true" />
                        {shellMode === 'cutaway'
                          ? 'Cutaway'
                          : shellMode === 'glass'
                            ? 'Glass'
                            : 'Assembled'}
                      </button>
                      <button
                        type="button"
                        onClick={onToggleTeardown}
                        className="rounded-full border px-2.5 py-1 text-[11px] font-medium"
                        style={{
                          borderColor:
                            overlays.explode > 0.1 ? '#38bdf8' : 'rgba(255,255,255,0.15)',
                          backgroundColor:
                            overlays.explode > 0.1
                              ? 'rgba(56,189,248,0.2)'
                              : 'rgba(255,255,255,0.05)',
                          color: '#f8fafc',
                        }}
                      >
                        {overlays.explode > 0.1 ? 'Close shell' : 'Take apart'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onInputChange(T101_AR_SCENARIOS.flood)}
                        className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-200"
                      >
                        <Flame className="h-3 w-3" aria-hidden="true" />
                        Flood it
                      </button>
                      <button
                        type="button"
                        onClick={() => onInputChange(T101_AR_SCENARIOS.design)}
                        className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-200"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Reset
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                    <span>
                      {mode === 'camera-passthrough'
                        ? 'Pinch & drag to position on desk · Peng–Robinson + Fair'
                        : `Tabletop height: ${Math.round(dims.heightM * 100)} cm · Peng–Robinson + Fair`}
                    </span>
                    <span className="truncate text-slate-300">{result.hydraulics.regimeLabel}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export interface T101ArFallbackModalProps {
  open: boolean;
  status: WebXrArStatus;
  errorMessage: string | null;
  onClose: () => void;
  onOpenInteractiveCutaway: () => void;
}

export function T101ArFallbackModal({
  open,
  status,
  errorMessage,
  onClose,
  onOpenInteractiveCutaway,
}: T101ArFallbackModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const effectiveStatus = status === 'checking' ? 'desktop' : status;
  const copy = arFallbackCopy(effectiveStatus);

  const handleCopyLink = () => {
    if (typeof window === 'undefined' || !navigator.clipboard) return;
    const url = `${window.location.origin}/lab/distillation`;
    void navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="T-101 Tabletop AR info"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[420px] rounded-[20px] border p-5 shadow-2xl"
        style={{
          backgroundColor: C.bgElevated,
          borderColor: C.glassBorder,
          color: C.textPrimary,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-bold"
            style={{
              borderColor: C.accentPrimary,
              backgroundColor: C.chipBg,
              color: C.accentPrimary,
            }}
          >
            <Smartphone className="h-3 w-3" aria-hidden="true" />
            {copy.badge}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AR dialog"
            className="focus-ring rounded-full border p-1"
            style={{ borderColor: C.glassBorder, color: C.textSecondary }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <h2 className="mt-3 text-[17px] font-semibold tracking-tight">{copy.headline}</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: C.textSecondary }}>
          {copy.body}
        </p>

        {errorMessage && (
          <div
            className="mt-3 rounded-xl border px-3 py-2 text-[12px]"
            style={{
              borderColor: C.statusWarning,
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              color: C.textPrimary,
            }}
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              onOpenInteractiveCutaway();
              onClose();
            }}
            className="focus-ring inline-flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-[13px] font-semibold"
            style={{
              backgroundColor: C.accentPrimary,
              color: C.onAccentPrimary,
            }}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Open interactive 3D cutaway
          </button>

          <button
            type="button"
            onClick={handleCopyLink}
            className="focus-ring inline-flex w-full items-center justify-center gap-2 rounded-full border px-4 py-2 text-[12.5px] font-medium"
            style={{
              borderColor: C.glassBorder,
              backgroundColor: C.bgBase,
              color: C.textPrimary,
            }}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                Copied T-101 link — paste in Android Chrome
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy T-101 link for Android Chrome
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
