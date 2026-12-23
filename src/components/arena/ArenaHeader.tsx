'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronDown, HelpCircle, Layers, Maximize2, MessageSquare, Minimize2, PanelRight, PanelRightClose, Volume2, VolumeX } from 'lucide-react';
import { ProcessXMark, ProcessXName } from '@/components/brand/ProcessXMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { AccountButton } from '@/components/account/AccountButton';
import { EQUIPMENT_REGISTRY } from '@/lib/arena/equipmentRegistry';
import type { ArenaMode } from '@/lib/arena/types';
import type { PhysicsAudioControl } from '@/lib/audio/usePhysicsAudio';
import { C } from '@/lib/design/tokens';
import { useTalking } from '@/lib/gibbs/talkSession';

const MODES: Array<{ id: ArenaMode; label: string }> = [
  { id: 'guide', label: 'Guide' },
  { id: 'lab', label: 'Lab' },
  { id: 'autopsy', label: 'Autopsy' },
  { id: 'quiz', label: 'Quiz' },
];

export interface ArenaHeaderProps {
  mode: ArenaMode;
  onModeChange: (mode: ArenaMode) => void;
  modes?: Array<{ id: ArenaMode; label: string }>;
  equipmentTag: string;
  telemetrySlot?: ReactNode;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  cinemaMode?: boolean;
  onToggleCinemaMode?: () => void;
  lowPower: boolean;
  onToggleLowPower: () => void;
  drawerBadgeText?: string | null;
  drawerBadgeTone?: 'warning' | 'chip';
  onOpenFeedback?: () => void;
  /** Replays the guided tour; omit to hide the button. */
  onOpenTour?: () => void;
  /** Procedural physics audio toggle driven by live solver state. */
  physicsAudio?: PhysicsAudioControl;
}

export function ArenaHeader({
  mode,
  onModeChange,
  modes = MODES,
  equipmentTag,
  telemetrySlot,
  drawerOpen,
  onToggleDrawer,
  cinemaMode = false,
  onToggleCinemaMode,
  lowPower,
  onToggleLowPower,
  drawerBadgeText = null,
  drawerBadgeTone = 'chip',
  onOpenFeedback,
  onOpenTour,
  physicsAudio,
}: ArenaHeaderProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const talking = useTalking();
  const liveUnits = EQUIPMENT_REGISTRY.filter((u) => u.availableInLab);
  const isPlantPage = equipmentTag.startsWith('PLANT');

  return (
    <header className={`${talking ? 'hidden' : 'flex'} pointer-events-none absolute inset-x-2.5 top-2.5 z-30 flex-wrap items-center justify-between gap-x-1.5 gap-y-1.5 sm:inset-x-3 sm:top-3 sm:flex-nowrap sm:gap-2`}>
      {/* Left: Brand Pill + Clickable Equipment Switcher + Live Telemetry Slot */}
      <div className={`relative order-1 flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2 lg:shrink-0 ${switcherOpen ? 'z-50' : ''}`}>
        <div className="glass pointer-events-auto inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-full pl-1 pr-2 sm:h-[40px] sm:gap-2 sm:pl-1.5 sm:pr-3">
          <Link
            href="/"
            aria-label="Back to ProcessX cover"
            className="focus-ring hover-band flex h-7 w-7 shrink-0 items-center justify-center rounded-full border"
            style={{
              borderColor: C.glassBorder,
              color: C.textPrimary,
              backgroundColor: C.bgElevated,
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => setSwitcherOpen((v) => !v)}
            aria-expanded={switcherOpen}
            aria-label="Switch live lab equipment unit"
            className="focus-ring hover-band inline-flex items-center gap-1 rounded-full px-1 py-0.5 font-mono text-[9.5px] font-bold tracking-[0.08em] sm:border sm:px-2"
            style={{
              borderColor: switcherOpen ? C.accentPrimary : C.glassBorder,
              backgroundColor: C.bgBase,
              color: switcherOpen ? C.accentPrimary : C.textPrimary,
            }}
          >
            <ProcessXMark size={20} className="shrink-0" />
            <span
              className="font-display hidden text-[17px] font-medium tracking-tight md:inline"
              style={{ color: C.textPrimary }}
            >
              <ProcessXName />
            </span>
            <span className="inline">{equipmentTag.split('·')[0]?.trim() || equipmentTag}</span>
            <ChevronDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
          </button>
        </div>

        {switcherOpen && (
          <div
            className="glass-strong pointer-events-auto absolute left-0 top-[44px] z-50 w-[252px] rounded-[16px] p-1.5 shadow-lg"
            role="menu"
            aria-label="Available 3D equipment labs"
          >
            <div className="px-2 py-1 font-mono text-[10px] font-bold tracking-[0.12em]" style={{ color: C.textMuted }}>
              CONNECTED TRAIN
            </div>
            <Link
              href="/plant"
              onClick={() => setSwitcherOpen(false)}
              role="menuitem"
              className="focus-ring hover-band mt-0.5 flex items-center justify-between rounded-xl border px-2.5 py-1.5 text-left"
              style={{
                borderColor: isPlantPage ? C.accentPrimary : C.chipBorder,
                backgroundColor: isPlantPage ? C.bgElevated : 'transparent',
                color: C.accentPrimary,
              }}
            >
              <div>
                <div className="font-mono text-[10px] font-extrabold">PLANT · PG TRAIN</div>
                <div className="text-[11px]" style={{ color: C.textSecondary }}>
                  Connected R-100 → E-100 → T-101
                </div>
              </div>
              <span
                className="rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-bold"
                style={{
                  borderColor: C.accentPrimary,
                  color: C.accentPrimary,
                }}
              >
                {isPlantPage ? 'ACTIVE' : 'OPEN'}
              </span>
            </Link>

            <div className="mt-1.5 px-2 py-1 font-mono text-[10px] font-bold tracking-[0.12em]" style={{ color: C.textMuted }}>
              UNIT OPERATIONS LABS
            </div>
            {liveUnits.map((u) => {
              const current = !isPlantPage && equipmentTag.startsWith(u.tag);
              return (
                <Link
                  key={u.id}
                  href={u.href}
                  onClick={() => setSwitcherOpen(false)}
                  role="menuitem"
                  className="focus-ring hover-band mt-0.5 flex items-center justify-between rounded-xl px-2.5 py-1.5 text-left"
                  style={{
                    backgroundColor: current ? C.bgElevated : 'transparent',
                    color: current ? C.accentPrimary : C.textPrimary,
                  }}
                >
                  <div>
                    <div className="font-mono text-[10px] font-extrabold">{u.tag}</div>
                    <div className="text-[11px]" style={{ color: C.textSecondary }}>
                      {u.shortTitle}
                    </div>
                  </div>
                  <span
                    className="rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-bold"
                    style={{
                      borderColor: current ? C.accentPrimary : C.glassBorder,
                      color: current ? C.accentPrimary : C.textMuted,
                    }}
                  >
                    {current ? 'ACTIVE' : 'OPEN'}
                  </span>
                </Link>
              );
            })}
          </div>
        )}

        {!isPlantPage && (
          <Link
            href="/plant"
            title="Open Connected 3-Unit Plant Train (R-100 → E-100 → T-101)"
            className="glass focus-ring hover-band pointer-events-auto hidden h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold sm:h-[40px] md:inline-flex"
            style={{ borderColor: C.chipBorder, color: C.accentPrimary }}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Plant</span>
          </Link>
        )}

        {telemetrySlot}
      </div>

      {/* Mobile row break so mode tabs sit cleanly beneath Back/Switcher + actions */}
      <div className="order-3 h-0 basis-full sm:hidden" aria-hidden="true" />

      {/* Center: Intent-Driven Mode Switcher */}
      <nav
        className="glass pointer-events-auto order-4 mx-auto flex h-[34px] shrink-0 items-center overflow-hidden rounded-full px-1 text-[12px] font-semibold sm:order-2 sm:mx-0 sm:h-[40px] sm:p-1 sm:text-[13px]"
        aria-label="ProcessX lab modes"
      >
        {modes.map((m) => {
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onModeChange(m.id)}
              aria-current={active ? 'page' : undefined}
              className="focus-ring rounded-full px-2.5 py-1 transition-colors sm:px-3.5 sm:py-1.5"
              style={{
                backgroundColor: active ? C.accentPrimary : 'transparent',
                color: active ? C.onAccentPrimary : C.textSecondary,
              }}
            >
              {m.label}
            </button>
          );
        })}
      </nav>

      {/* Right: Full Stage, Workbench Drawer, Feedback, Eco 60 FPS, Theme */}
      <div className="pointer-events-auto order-2 flex shrink-0 items-center gap-1.5 sm:order-3 sm:gap-2">
        {onToggleCinemaMode && (
          <button
            type="button"
            onClick={onToggleCinemaMode}
            aria-pressed={cinemaMode}
            aria-label={cinemaMode ? 'Exit Full Stage view' : 'Enter Full Stage view'}
            title="Full Stage view (hides side drawer & zooms cleanly)"
            className="glass focus-ring hover-band hidden h-[38px] items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold sm:inline-flex sm:h-[40px] sm:px-3"
            style={{
              color: cinemaMode ? C.accentPrimary : C.textSecondary,
              borderColor: cinemaMode ? C.accentPrimary : undefined,
            }}
          >
            {cinemaMode ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden 2xl:inline">{cinemaMode ? 'Exit full view' : 'Full view'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleDrawer}
          aria-pressed={drawerOpen}
          aria-label="Toggle engineering workbench"
          data-tour="workbench"
          className="glass focus-ring hover-band inline-flex h-[38px] items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold sm:h-[40px] sm:px-3.5"
          style={{
            color: drawerOpen ? C.accentPrimary : C.textPrimary,
            borderColor: drawerOpen ? C.accentPrimary : undefined,
          }}
        >
          {drawerOpen ? (
            <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">Workbench</span>
          {drawerBadgeText && (
            <span
              className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9.5px] font-extrabold"
              style={{
                backgroundColor: drawerBadgeTone === 'warning' ? C.statusWarning : C.chipBg,
                color: drawerBadgeTone === 'warning' ? '#0B0D11' : C.chipText,
              }}
            >
              {drawerBadgeText}
            </span>
          )}
        </button>

        {onOpenFeedback && (
          <button
            type="button"
            onClick={onOpenFeedback}
            title="Send quick feedback via WhatsApp"
            className="glass focus-ring hover-band hidden h-[40px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold lg:inline-flex"
            style={{
              color: '#25D366',
              borderColor: C.glassBorder,
            }}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden 2xl:inline">Feedback</span>
          </button>
        )}

        {onOpenTour && (
          <button
            type="button"
            onClick={onOpenTour}
            aria-label="Take the tour"
            title="Take the tour"
            className="glass focus-ring hover-band hidden h-[40px] w-[40px] items-center justify-center rounded-full sm:inline-flex"
            style={{ color: C.textSecondary }}
          >
            <HelpCircle className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        {physicsAudio && (
          <button
            type="button"
            data-physics-audio-toggle="true"
            onClick={physicsAudio.onToggle}
            aria-pressed={physicsAudio.enabled}
            aria-label={
              physicsAudio.enabled
                ? `Mute plant physics audio (${physicsAudio.activeSignature})`
                : `Turn on live plant physics audio (${physicsAudio.activeSignature})`
            }
            title={
              physicsAudio.enabled
                ? `Live audio: ${physicsAudio.activeSignature} (click to mute)`
                : `Hear live physics audio: ${physicsAudio.activeSignature}`
            }
            className="glass focus-ring hover-band relative inline-flex h-[38px] items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold sm:h-[40px] sm:px-3"
            style={{
              color: physicsAudio.enabled
                ? physicsAudio.alertLevel === 'alarm'
                  ? C.statusError
                  : physicsAudio.alertLevel === 'caution'
                    ? C.statusWarning
                    : C.accentPrimary
                : C.textSecondary,
              borderColor: physicsAudio.enabled
                ? physicsAudio.alertLevel === 'alarm'
                  ? C.statusError
                  : physicsAudio.alertLevel === 'caution'
                    ? C.statusWarning
                    : C.accentPrimary
                : undefined,
            }}
          >
            {physicsAudio.enabled ? (
              <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden lg:inline">{physicsAudio.enabled ? 'Sound on' : 'Sound'}</span>
            {physicsAudio.alertLevel === 'alarm' && (
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${physicsAudio.enabled ? 'animate-pulse' : ''}`}
                style={{ backgroundColor: C.statusError }}
                aria-hidden="true"
              />
            )}
          </button>
        )}

        <ThemeToggle />
        <AccountButton />
      </div>
    </header>
  );
}
