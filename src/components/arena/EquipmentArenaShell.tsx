'use client';

import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Box, Crosshair, Flag, Laptop, X } from 'lucide-react';
import { FeedbackAsk } from '@/components/feedback/FeedbackAsk';
import { C } from '@/lib/design/tokens';
import type { LabId } from '@/lib/feedback/rules';
import { useTalking } from '@/lib/gibbs/talkSession';
import type { ProbePin } from '@/lib/three/probe';
import type { CameraPreset } from '@/lib/three/types';
import { ArenaBottomDock } from './ArenaBottomDock';
import { LAB_TOUR_ID, markTourSeen } from '@/lib/tour/progress';
import { ArenaHeader, type ArenaHeaderProps } from './ArenaHeader';
import { GuidedTour, type TourStep } from './GuidedTour';
import { ProbeReadingsPanel } from './ProbeReadingsPanel';
import {
  ArenaPrincipleAidsBar,
  type ArenaPrincipleAidsBarProps,
} from './ArenaPrincipleAidsBar';

const LAPTOP_TIP_KEY = 'processx_laptop_tip_v1';
const NO_PRESETS: CameraPreset[] = [];
/** While a fault case is open the student pays to read a part, so nothing else may show it. */
const NO_READINGS = { telemetrySlot: undefined, drawerBadgeText: null } as const;
const PLAIN_VIEW: Pick<ArenaPrincipleAidsBarProps, 'colorModeOptions' | 'hasBaseline'> = { colorModeOptions: [{ id: 'realistic', label: 'Real' }], hasBaseline: false };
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
    body: 'Tap the machine, or a name on the bar at the bottom. The part lights up and the rest fades. Tap again to bring it all back.',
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
  /** Names the part being looked at; on a phone it is then the only box on the screen. */
  partCard?: ReactNode;
  /** A job is being done with the controls: a phone keeps its goals above them and hides the bars. */
  handsOn?: boolean;
  /** A fault case is being solved: hide every reading and shortcut that would name the culprit. */
  mystery?: boolean;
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
    /** The tour ends on "Start a mission". */
    onStart?: () => void;
  };
  /** "Start with Gibbs" holds the screen: no tour over it. */
  holdTour?: boolean;
  /** From the first stop to the reveal: no Probe or Missions buttons on the 3D. */
  storyPlaying?: boolean;
  /** A story is being watched like a film: hide every bar. While asking Gibbs, only his bar returns. */
  storyMode?: 'watching' | 'asking' | null;
  /** Which lab this is, and whether a story, a case or a chapter is under way: the small question waits. */
  ask?: { lab: LabId; busy: boolean };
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
  partCard,
  handsOn = false,
  mystery = false,
  cameraPresets,
  activePresetId,
  onSelectPreset,
  probe,
  missions,
  holdTour = false,
  storyPlaying = false,
  storyMode = null,
  ask,
  overviewSlot,
}: EquipmentArenaShellProps) {
  const tipDismissed = useSyncExternalStore(
    subscribeLaptopTip,
    readLaptopTipDismissed,
    () => true,
  );

  // The tour opens only from the "?" button: a first visit gets one welcome, "Start with Gibbs".
  const [tourOpen, setTourOpen] = useState(false);

  const closeTour = useCallback(
    () => {
      setTourOpen(false);
      markTourSeen(LAB_TOUR_ID);
    },
    [],
  );
  const openTour = useCallback(() => setTourOpen(true), []);
  const talking = useTalking();
  const [asking, setAsking] = useState(false);
  const askBusy = !ask || ask.busy || holdTour || tourOpen || headerProps.mode === 'quiz' || inspectorOpen || (headerProps.mode !== 'autopsy' && Boolean(partCard));

  return (
    <div className="px-plant-arena relative flex h-dvh flex-col overflow-hidden" style={{ backgroundColor: C.bgBase }}>
      <main className="relative min-h-0 flex-1">
        {stageSlot}

        {!storyMode && <ArenaHeader {...headerProps} {...(mystery && NO_READINGS)} onOpenTour={openTour} />}

        {!storyMode && (
        <ArenaPrincipleAidsBar
          {...principleAidsProps}
          {...(mystery && PLAIN_VIEW)}
          drawerOpen={headerProps.drawerOpen}
          lowPower={headerProps.lowPower}
          onToggleLowPower={headerProps.onToggleLowPower}
          onOpenFeedback={headerProps.onOpenFeedback}
          onOpenTour={openTour}
          belowBarSlot={
            !inspectorOpen && !headerProps.cinemaMode && !storyPlaying && !mystery ? (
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
                <div className={partCard ? 'hidden md:contents' : 'contents'}>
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
              </div>
            ) : undefined
          }
        />
        )}

        {probe?.active && !mystery && !headerProps.cinemaMode && !talking && (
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
        <div className={`${talking ? 'hidden md:contents' : 'contents'} ${handsOn ? 'max-md:[&>aside]:!top-auto max-md:[&>aside]:!h-[46dvh]' : ''} ${headerProps.mode === 'quiz' ? '[&_[data-break-it]]:hidden' : ''} ${asking ? 'max-md:[&_[data-fix-scroll]]:!pb-[230px]' : ''}`}>
          {workbenchSlot}
          {!mystery && inspectorSlot}
        </div>

        <ArenaBottomDock
          drawerOpen={headerProps.drawerOpen}
          inspectorOpen={inspectorOpen}
          hidden={storyMode === 'watching'}
          captionSlot={captionSlot}
          phaseLegendSlot={storyMode ? undefined : phaseLegendSlot}
          copilotSlot={copilotSlot}
          partCard={partCard}
          askSlot={ask && <FeedbackAsk lab={ask.lab} busy={askBusy} sheetOpen={headerProps.drawerOpen && headerProps.mode !== 'autopsy'} onShown={setAsking} />}
          handsOn={handsOn}
          cameraPresets={storyMode ? NO_PRESETS : cameraPresets}
          activePresetId={activePresetId}
          onSelectPreset={onSelectPreset}
        />

        {/* On a phone the question sits where "Start with Gibbs" is; it never shows during a story. */}
        <div className={talking ? 'hidden' : asking ? 'hidden md:contents' : 'contents'}>{overviewSlot}</div>

        <GuidedTour
          open={tourOpen && !holdTour}
          steps={LAB_TOUR_STEPS}
          onClose={closeTour}
          finalAction={
            missions?.onStart
              ? { label: 'Start a mission', onClick: missions.onStart }
              : undefined
          }
        />
      </main>
    </div>
  );
}
