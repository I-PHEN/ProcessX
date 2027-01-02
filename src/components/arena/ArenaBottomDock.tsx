'use client';

import type { ReactNode } from 'react';
import { C } from '@/lib/design/tokens';
import { useTalking } from '@/lib/gibbs/talkSession';
import type { CameraPreset } from '@/lib/three/types';

export interface ArenaBottomDockProps {
  drawerOpen: boolean;
  inspectorOpen?: boolean;
  /** Out of sight but still mounted, so a conversation with Gibbs survives a story. */
  hidden?: boolean;
  captionSlot?: ReactNode;
  phaseLegendSlot?: ReactNode;
  copilotSlot?: ReactNode;
  /** Names the part being looked at. It takes the legend's place. */
  partCard?: ReactNode;
  /** The small question after a story or a case. It draws nothing until it has something to ask. */
  askSlot?: ReactNode;
  /** Hides the bars on a phone, so the controls have the room. */
  handsOn?: boolean;
  cameraPresets: CameraPreset[];
  /** The button to show as pressed; none when it matches no view. */
  activePresetId: string;
  onSelectPreset: (presetId: string) => void;
}

/**
 * Canonical centered bottom dock across every ProcessX 3D equipment lab:
 * Optional blur-free Cinema Caption + Phase Legend + Voice-first Gibbs copilot stacked cleanly over Camera Preset Rail.
 */
export function ArenaBottomDock({
  drawerOpen,
  inspectorOpen = false,
  hidden = false,
  captionSlot,
  phaseLegendSlot,
  copilotSlot,
  partCard,
  askSlot,
  handsOn = false,
  cameraPresets,
  activePresetId,
  onSelectPreset,
}: ArenaBottomDockProps) {
  const talking = useTalking();
  return (
    <div
      className={`pointer-events-none absolute bottom-3 left-3 right-3 z-30 flex-col items-center gap-1.5 ${
        talking ? 'flex' : hidden ? 'hidden' : inspectorOpen ? 'hidden md:flex' : 'flex'
      } ${
        drawerOpen ? 'md:right-[368px] xl:right-[388px]' : ''
      }`}
    >
      {talking && (
        <div
          className="absolute -bottom-3 -left-3 -right-3 -z-10 h-64 bg-gradient-to-t from-black/80 via-black/45 to-transparent"
          aria-hidden="true"
        />
      )}
      {!talking && captionSlot}
      {askSlot}
      {!talking && (partCard ?? phaseLegendSlot)}
      <div className={handsOn && !talking ? 'hidden md:contents' : 'contents'}>{copilotSlot}</div>

      {!talking && cameraPresets.length > 0 && (
        <div
          className={`glass no-scrollbar pointer-events-auto max-w-[calc(100vw-24px)] items-center overflow-x-auto rounded-full text-[12.5px] font-medium max-sm:[mask-image:linear-gradient(to_right,black_88%,transparent)] ${handsOn ? 'hidden md:flex' : 'flex'}`}
          role="group"
          aria-label="Camera presets"
        >
          {cameraPresets.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={(e) => {
                onSelectPreset(p.id);
                // On a phone the bar is wider than the screen: keep the next parts in reach.
                e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
              }}
              aria-pressed={activePresetId === p.id}
              className={`focus-ring shrink-0 whitespace-nowrap px-3 py-1.5 transition-colors sm:px-3.5 ${idx > 0 ? 'border-l' : ''}`}
              style={{
                borderColor: C.glassBorder,
                backgroundColor: activePresetId === p.id ? C.bgElevated : 'transparent',
                color: activePresetId === p.id ? C.textPrimary : C.textSecondary,
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
