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

/** What the loader says while each lab arrives: the lab's own words, so the line never changes under the reader. */
const LOADING: Record<string, string> = {
  distillation: 'Warming up the column...',
  'heat-exchanger': 'Warming up the heat exchanger...',
  pump: 'Warming up the pump...',
  'flash-drum': 'Pulling the vacuum...',
  decanter: 'Filling the decanter...',
  cstr: 'Warming up the reactor...',
  boiler: 'Lighting the boiler...',
  compressor: 'Spinning up the compressor...',
  turbine: 'Warming the turbine...',
  generator: 'Waking the magnet...',
  'cooling-tower': 'Filling the pool...',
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
