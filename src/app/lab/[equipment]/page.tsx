import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EquipmentPreviewPage } from '@/components/arena/EquipmentPreviewPage';
import { BoilerLabArena } from '@/components/boiler/BoilerLabArena';
import { CompressorLabArena } from '@/components/compressor/CompressorLabArena';
import { CoolingTowerLabArena } from '@/components/coolingTower/CoolingTowerLabArena';
import { CstrLabArena } from '@/components/cstr/CstrLabArena';
import { GeneratorLabArena } from '@/components/generator/GeneratorLabArena';
import { HeatExchangerLabArena } from '@/components/heatExchanger/HeatExchangerLabArena';
import { DecanterLabArena } from '@/components/decanter/DecanterLabArena';
import { FlashLabArena } from '@/components/flash/FlashLabArena';
import { DistillationLabArena } from '@/components/lab/DistillationLabArena';
import { PumpLabArena } from '@/components/pump/PumpLabArena';
import { TurbineLabArena } from '@/components/turbine/TurbineLabArena';
import { StageLoader } from '@/components/three/StageLoader';
import { LabAccessGate } from '@/components/labs/LabAccessGate';
import { getEquipmentBySlug } from '@/lib/arena/equipmentRegistry';
import type { EquipmentCatalogEntry } from '@/lib/arena/types';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ equipment: string }>;
}): Promise<Metadata> {
  const { equipment } = await params;
  const entry = getEquipmentBySlug(equipment);
  if (!entry) return { title: 'Equipment Not Found — ProcessX' };
  return {
    title: `${entry.tag} ${entry.shortTitle} — ProcessX`,
    description: `${entry.physicsSummary}. ${entry.autopsySummary}.`,
  };
}

export default async function EquipmentLabPage({
  params,
}: {
  params: Promise<{ equipment: string }>;
}) {
  const { equipment } = await params;
  const entry = getEquipmentBySlug(equipment);
  if (!entry) notFound();
  return <LabAccessGate lab={entry}>{arenaFor(entry)}</LabAccessGate>;
}

function arenaFor(entry: EquipmentCatalogEntry) {
  if (entry.slug === 'distillation') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading T-101 Distillation Lab..." />}>
        <DistillationLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'heat-exchanger') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading E-100 Shell & Tube Lab..." />}>
        <HeatExchangerLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'pump') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading P-100 Centrifugal Pump Lab..." />}>
        <PumpLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'flash-drum') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading V-102 Vacuum Flash Drum Lab..." />}>
        <FlashLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'decanter') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading D-101 Gravity Decanter Lab..." />}>
        <DecanterLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'cstr') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading R-100 Jacketed CSTR Lab..." />}>
        <CstrLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'boiler') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading B-101 Steam Boiler Lab..." />}>
        <BoilerLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'compressor') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading K-101 Gas Compressor Lab..." />}>
        <CompressorLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'turbine') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading the steam turbine lab..." />}>
        <TurbineLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'generator') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading the generator lab..." />}>
        <GeneratorLabArena />
      </Suspense>
    );
  }

  if (entry.slug === 'cooling-tower') {
    return (
      <Suspense fallback={<StageLoader visible label="Loading the cooling tower lab..." />}>
        <CoolingTowerLabArena />
      </Suspense>
    );
  }

  return <EquipmentPreviewPage equipment={entry} />;
}
