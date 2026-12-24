import Link from 'next/link';
import { ArrowLeft, ArrowRight, Cpu, FlaskConical, Glasses, Layers, Wrench } from 'lucide-react';
import { ProcessXMark, ProcessXName } from '@/components/brand/ProcessXMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { AmbientBackground } from '@/components/ui/ambient-background';
import type { EquipmentCatalogEntry } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';

const ARENA_ZONES = [
  'Top Telemetry & Modes',
  'Upper-Left Principle Aids',
  'Left Part Inspector',
  'Right Workbench Drawer',
  'Bottom Gibbs Voice + Camera Rail',
];

export function EquipmentPreviewPage({ equipment }: { equipment: EquipmentCatalogEntry }) {
  const isVr = equipment.slug === 'vr-bay';

  return (
    <div
      className="relative flex min-h-dvh flex-col overflow-x-hidden"
      style={{ backgroundColor: C.bgBase, color: C.textPrimary }}
    >
      <AmbientBackground />

      <header className="relative z-10 mx-auto flex w-full max-w-[1160px] items-center justify-between px-5 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            aria-label="Back to ProcessX cover"
            className="glass focus-ring hover-band inline-flex h-8 w-8 items-center justify-center rounded-full"
            style={{ color: C.textPrimary }}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <ProcessXMark size={26} />
          <span className="font-display text-xl font-medium tracking-tight" style={{ color: C.textPrimary }}>
            <ProcessXName />
          </span>
          <span
            className="rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-[0.14em]"
            style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated, color: C.textMuted }}
          >
            {equipment.tag} · {equipment.statusLabel}
          </span>
        </div>

        <ThemeToggle />
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[1160px] flex-1 flex-col justify-center px-5 pb-12 pt-4 sm:px-8">
        <div className="glass-strong rounded-[24px] p-6 sm:p-10">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10.5px] font-bold tracking-[0.14em]"
              style={{
                backgroundColor: C.chipBg,
                color: C.chipText,
                borderColor: C.chipBorder,
              }}
            >
              {isVr ? <Glasses className="h-3.5 w-3.5" aria-hidden="true" /> : <Layers className="h-3.5 w-3.5" aria-hidden="true" />}
              {equipment.statusLabel}
            </span>
            <span className="font-mono text-[11px] font-bold" style={{ color: C.textMuted }}>
              {equipment.systemSummary}
            </span>
          </div>

          <h1
            className="font-display mt-4 text-[2.1rem] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[2.85rem]"
            style={{ color: C.textPrimary }}
          >
            {equipment.name}
          </h1>

          <p className="mt-3 max-w-[700px] text-[15px] leading-relaxed" style={{ color: C.textSecondary }}>
            {isVr
              ? 'ProcessX builds every 3D unit on React Three Fiber at true 1:1 metric scale with decoupled simulation state—enabling direct WebXR headset walk-ups and voice-first Gibbs diagnostics in VR without rewriting the physics.'
              : 'This unit module plugs directly into the shared 5-zone ProcessX Equipment Arena Shell, reusing the exact viewport aids, inspector, workbench drawer, and Gibbs voice dock shared across every live ProcessX lab.'}
          </p>

          <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="glass rounded-[16px] p-4">
              <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-bold tracking-[0.12em]" style={{ color: C.statusRunning }}>
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                FIRST-PRINCIPLES SOLVER
              </div>
              <p className="mt-2 text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>
                {equipment.physicsSummary}
              </p>
            </div>

            <div className="glass rounded-[16px] p-4">
              <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-bold tracking-[0.12em]" style={{ color: C.statusWarning }}>
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                FIND IT AND FIX IT
              </div>
              <p className="mt-2 text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>
                {equipment.autopsySummary}
              </p>
            </div>

            <div className="glass rounded-[16px] p-4">
              <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-bold tracking-[0.12em]" style={{ color: C.statusSuccess }}>
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                HARDWARE RIG &amp; SCALE
              </div>
              <p className="mt-2 text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>
                {isVr
                  ? 'WebXR spatial session over HTTPS with diegetic 3D controls and Eco 72–90 Hz stereo profile.'
                  : 'Procedural PBR TEMA-AES assembly already staged as 1:1 metric CAD assets with cutaway, glass, and baffle presets.'}
              </p>
            </div>
          </div>

          <div className="mt-7 border-t pt-5" style={{ borderColor: C.glassBorder }}>
            <div className="font-mono text-[10.5px] font-bold tracking-[0.14em]" style={{ color: C.textMuted }}>
              INHERITED 5-ZONE ARENA BLUEPRINT
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {ARENA_ZONES.map((zone) => (
                <span
                  key={zone}
                  className="glass rounded-full px-3 py-1 font-mono text-[11px] font-bold"
                  style={{ color: C.textSecondary }}
                >
                  {zone}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              href="/lab/distillation"
              className="focus-ring inline-flex items-center gap-2 rounded-full border px-6 py-3 text-[14px] font-bold transition-transform hover:-translate-y-0.5"
              style={{
                backgroundColor: C.ctaBg,
                color: C.ctaText,
                borderColor: C.ctaBorder,
                boxShadow: C.ctaShadow,
              }}
            >
              Launch Live Lab (T-101)
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <Link
              href="/"
              className="glass focus-ring hover-band inline-flex items-center gap-2 rounded-full px-5 py-3 text-[14px] font-bold"
              style={{ color: C.textPrimary }}
            >
              Back to Cover
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
