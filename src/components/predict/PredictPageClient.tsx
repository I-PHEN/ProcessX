'use client';

import dynamic from 'next/dynamic';

const PredictPageShell = dynamic(() => import('@/components/predict/PredictFlow').then((m) => m.PredictPageShell), {
  ssr: false,
});

export function PredictPageClient() {
  return <PredictPageShell />;
}
