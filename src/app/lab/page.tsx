import { Suspense } from 'react';
import { DistillationLabArena } from '@/components/lab/DistillationLabArena';
import { StageLoader } from '@/components/three/StageLoader';

export default function LabPage() {
  return (
    <Suspense fallback={<StageLoader visible label="Warming up the column..." />}>
      <DistillationLabArena />
    </Suspense>
  );
}
