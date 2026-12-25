import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PlantArena } from '@/components/plant/PlantArena';
import { preloadStageFiles } from '@/components/three/preloadStageFiles';
import { StageLoader } from '@/components/three/StageLoader';

export const metadata: Metadata = {
  title: 'Connected PG Plant (R-100 → E-100 → T-101) — ProcessX',
  description:
    'Integrated 1:1 metric Propylene Glycol plant coupling CSTR reactor R-100, cooler E-100, and recovery column T-101 with Smart-LOD 3D cutaways.',
};

export default function ConnectedPlantPage() {
  preloadStageFiles();
  return (
    <Suspense fallback={<StageLoader visible label="Warming Connected PG Plant Stage..." />}>
      <PlantArena />
    </Suspense>
  );
}
