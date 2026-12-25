import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EquipmentPreviewPage } from '@/components/arena/EquipmentPreviewPage';
import { LabRoute } from '@/components/lab/LabRoutes';
import { preloadStageFiles } from '@/components/three/preloadStageFiles';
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
  preloadStageFiles();
  return <LabAccessGate lab={entry}>{arenaFor(entry)}</LabAccessGate>;
}

/** What the loader says while each lab arrives. */
const LOADING: Record<string, string> = {
  distillation: 'Loading T-101 Distillation Lab...',
  'heat-exchanger': 'Loading E-100 Shell & Tube Lab...',
  pump: 'Loading P-100 Centrifugal Pump Lab...',
  'flash-drum': 'Loading V-102 Vacuum Flash Drum Lab...',
  decanter: 'Loading D-101 Gravity Decanter Lab...',
  cstr: 'Loading R-100 Jacketed CSTR Lab...',
  boiler: 'Loading B-101 Steam Boiler Lab...',
  compressor: 'Loading K-101 Gas Compressor Lab...',
  turbine: 'Loading the steam turbine lab...',
  generator: 'Loading the generator lab...',
  'cooling-tower': 'Loading the cooling tower lab...',
};

function arenaFor(entry: EquipmentCatalogEntry) {
  const label = LOADING[entry.slug];
  if (!label) return <EquipmentPreviewPage equipment={entry} />;
  return (
    <Suspense fallback={<StageLoader visible label={label} />}>
      <LabRoute slug={entry.slug} />
    </Suspense>
  );
}
