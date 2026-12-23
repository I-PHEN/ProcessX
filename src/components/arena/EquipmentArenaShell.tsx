'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Box, Crosshair, Flag, Laptop, X } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { useTalking } from '@/lib/gibbs/talkSession';
import type { ProbePin } from '@/lib/three/probe';
import type { CameraPreset } from '@/lib/three/types';
import { ArenaBottomDock } from './ArenaBottomDock';
import { LAB_TOUR_ID, markTourSeen, tourSeen } from '@/lib/tour/progress';
import { ArenaHeader, type ArenaHeaderProps } from './ArenaHeader';
import { GuidedTour, type TourStep } from './GuidedTour';
import { ProbeReadingsPanel } from './ProbeReadingsPanel';
import {
  ArenaPrincipleAidsBar,
  type ArenaPrincipleAidsBarProps,
} from './ArenaPrincipleAidsBar';

const LAPTOP_TIP_KEY = 'processx_laptop_tip_v1';
const NO_PRESETS: CameraPreset[] = [];
const tipListeners = new Set<() => void>();

function readLaptopTipDismissed(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.sessionStorage.getItem(LAPTOP_TIP_KEY) === '1';
  } catch {
    return false;
  }
}

function subscribeLaptopTip(cb: () => void): () => void {
  tipListeners.add(cb);
  return () => tipListeners.delete(cb);
}

// The same four controls exist in every equipment lab, so one tour covers them all.
const LAB_TOUR_STEPS: TourStep[] = [
  {
    target: 'inspector',
    title: 'Tap any part to see what it is',
    body: 'Inspector names each part and what it does. Pick one, then press Ghost others to fade the steel around it.',
  },
  {
    target: 'probe',
    title: 'Read the inside with Probe',
    body: 'Turn on Probe and tap the equipment to drop a pin. It reads the live values at that spot. Drop a second pin to compare two places.',
  },
  {
    target: 'workbench',
    title: 'Change the conditions',
    body: 'The Workbench holds the controls. Move a slider and the 3D and every number re-solve straight away.',
  },
  {
    target: 'gibbs',
    title: 'Ask Gibbs, your AI tutor',
    body: 'Type or talk to Gibbs. Ask why something happened and the answer comes from this simulation, with its numbers checked.',
  },
];

function dismissLaptopTip(): void {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(LAPTOP_TIP_KEY, '1');
    } catch {
      // ignore storage quirks
    }
  }
  tipListeners.forEach((cb) => cb());
}

export interface EquipmentArenaShellProps {
  stageSlot: ReactNode;
  headerProps: ArenaHeaderProps;
  principleAidsProps: Omit<ArenaPrincipleAidsBarProps, 'drawerOpen'>;
  workbenchSlot: ReactNode;
  inspectorSlot: ReactNode;
  inspectorOpen: boolean;
  onOpenInspector: () => void;
  captionSlot?: ReactNode;
  phaseLegendSlot?: ReactNode;
  copilotSlot?: ReactNode;
  cameraPresets: CameraPreset[];
  activePresetId: string;
  onSelectPreset: (presetId: string) => void;
  /** Spatial probe controls; omit to hide the Probe button. */
  probe?: {
    active: boolean;
    count: number;
    onToggle: () => void;
    onClear: () => void;
    /** e.g. "Click the column to drop a probe." */
    hint: string;
    pins: ProbePin[];
    onRemove: (id: string) => void;
    onAsk?: () => void;
  };
  /** Mission list and the active mission card. */
  missions?: {
    done: number;
    total: number;
    open: boolean;
    onToggle: () => void;
    panel: ReactNode;
    /** Called once the first-visit tour closes; `openList` asks for the mission list. */
    afterTour?: (openList: boolean) => void;
  };
  /** "Start with Gibbs" holds the screen: the generic tour waits for a later visit. */
  holdTour?: boolean;
  /** From the first stop to the reveal: no Probe or Missions buttons on the 3D. */
  storyPlaying?: boolean;
  /** A story is being watched like a film: hide every bar. While asking Gibbs, only his bar returns. */
  storyMode?: 'watching' | 'asking' | null;
  /** Drawn over the stage: the offer, the replay button and the your-turn sheet. */
  overviewSlot?: ReactNode;
}

/**
 * ProcessX 5-Zone 3D Equipment Arena Shell.
 * Shared layout contract for Distillation (T-101), Shell & Tube (E-100), and WebXR bays.
 */
export function EquipmentArenaShell({
  stageSlot,
  headerProps,
  principleAidsProps,
  workbenchSlot,
  inspectorSlot,
  inspectorOpen,
  onOpenInspector,
  captionSlot,
  phaseLegendSlot,
  copilotSlot,
  cameraPresets,
  activePresetId,
  onSelectPreset,
  probe,
  missions,
  holdTour = false,
  storyPlaying = false,
  storyMode = null,
  overviewSlot,
}: EquipmentArenaShellProps) {
  const tipDismissed = useSyncExternalStore(
    subscribeLaptopTip,
    readLaptopTipDismissed,
    () => true,
  );

  // First visit to any lab: walk through the four controls once, then hand over to missions.
  const [tourOpen, setTourOpen] = useState(false);
  const hasMissions = Boolean(missions);
  const heldRef = useRef(false);
  useEffect(() => {
    if (holdTour) heldRef.current = true;
    if (!hasMissions || heldRef.current) return;
    const t = window.setTimeout(() => {
      if (!tourSeen(LAB_TOUR_ID)) setTourOpen(true);
    }, 1400);
    return () => window.clearTimeout(t);
  }, [hasMissions, holdTour]);

  const afterTour = missions?.afterTour;
  const closeTour = useCallback(
    () => {
      setTourOpen(false);
      markTourSeen(LAB_TOUR_ID);
      // Counts as this lab's first visit, so the mission list doesn't pop up later on its own.
      afterTour?.(false);
    },
    [afterTour],
  );
  const openTour = useCallback(() => setTourOpen(true), []);
  const talking = useTalking();

  return (
    <div className="px-plant-arena relative flex h-dvh flex-col overflow-hidden" style={{ backgroundColor: C.bgBase }}>
      <main className="relative min-h-0 flex-1">
        {stageSlot}

        {!storyMode && <ArenaHeader {...headerProps} onOpenTour={openTour} />}

        {!storyMode && (
        <ArenaPrincipleAidsBar
          {...principleAidsProps}
          drawerOpen={headerProps.drawerOpen}
          lowPower={headerProps.lowPower}
          onToggleLowPower={headerProps.onToggleLowPower}
          onOpenFeedback={headerProps.onOpenFeedback}
          onOpenTour={openTour}
          belowBarSlot={
            !inspectorOpen && !headerProps.cinemaMode && !storyPlaying ? (
              <div className="pointer-events-none flex flex-col items-start gap-2">
                <div className="pointer-events-none flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenInspector}
                    data-tour="inspector"
                    className="glass focus-ring hover-band pointer-events-auto hidden items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-semibold md:inline-flex"
                    style={{ color: C.textPrimary }}
                  >
                    <Box className="h-3.5 w-3.5" aria-hidden="true" />
                    Inspector
                  </button>
                  {probe && (
                    <button
                      type="button"
                      onClick={probe.onToggle}
                      aria-pressed={probe.active}
                      data-tour="probe"
                      title="Drop pins on the equipment to read live values"
                      className="glass focus-ring hover-band pointer-events-auto inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-semibold"
                      style={{
                        color: probe.active ? C.accentPrimary : C.textPrimary,
                        boxShadow: probe.active ? `inset 0 0 0 1.5px ${C.accentPrimary}` : undefined,
                      }}
                    >
                      <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                      {probe.active ? 'Probing' : 'Probe'}
                    </button>
                  )}
                  {missions && (
                    <button
                      type="button"
                      onClick={missions.onToggle}
                      aria-pressed={missions.open}
                      data-tour="missions"
                      className="glass focus-ring hover-band pointer-events-auto inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-semibold"
                      style={{
                        color: missions.open ? C.accentPrimary : C.textPrimary,
                        boxShadow: missions.open ? `inset 0 0 0 1.5px ${C.accentPrimary}` : undefined,
                      }}
                    >
                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      Missions
                      <span className="text-[12px] font-medium tabular-nums" style={{ color: C.textMuted }}>
                        {missions.done}/{missions.total}
                      </span>
                    </button>
                  )}
                  {probe && probe.count > 0 && (
                    <button
                      type="button"
                      onClick={probe.onClear}
                      className="glass focus-ring hover-band pointer-events-auto inline-flex items-center rounded-full px-3 py-2 text-[12.5px] font-medium"
                      style={{ color: C.textSecondary }}
                    >
                      Clear pins
                    </button>
                  )}
                </div>
                {missions?.open && missions.panel}
                {probe && (
                  <ProbeReadingsPanel
                    pins={probe.pins}
                    onRemove={probe.onRemove}
                    onAsk={probe.onAsk}
                    compact={Boolean(missions?.open)}
                  />
                )}
              </div>
            ) : undefined
          }
        />
        )}

        {probe?.active && !headerProps.cinemaMode && !talking && (
          <div className="pointer-events-none absolute inset-x-0 top-[188px] z-30 flex justify-center px-3 sm:top-[152px] md:top-[76px]">
            <div
              className={`glass rounded-full px-3.5 py-1.5 text-center text-[12.5px] font-medium ${
                probe.count > 0 ? 'hidden md:block' : ''
              }`}
              style={{ color: C.textPrimary }}
              role="status"
            >
              {probe.count === 0
                ? probe.hint
                : probe.count === 1
                  ? 'Drop a second pin to compare the two spots.'
                  : 'A new pin replaces the oldest. Readings follow the controls live.'}
            </div>
          </div>
        )}

        {/* A phone has no room for a sheet and a talk; a desktop keeps its controls within reach. */}
        <div className={talking ? 'hidden md:contents' : 'contents'}>
          {workbenchSlot}
          {inspectorSlot}
        </div>

        <ArenaBottomDock
          drawerOpen={headerProps.drawerOpen}
          inspectorOpen={inspectorOpen}
          hidden={storyMode === 'watching'}
          captionSlot={captionSlot}
          phaseLegendSlot={storyMode ? undefined : phaseLegendSlot}
          copilotSlot={copilotSlot}
          cameraPresets={storyMode ? NO_PRESETS : cameraPresets}
          activePresetId={activePresetId}
          onSelectPreset={onSelectPreset}
        />

        <div className={talking ? 'hidden' : 'contents'}>{overviewSlot}</div>

        <GuidedTour
          open={tourOpen && !holdTour}
          steps={LAB_TOUR_STEPS}
          onClose={closeTour}
          finalAction={
            afterTour
              ? { label: 'Start a mission', onClick: () => afterTour(true) }
              : undefined
          }
        />
      </main>
    </div>
  );
}
