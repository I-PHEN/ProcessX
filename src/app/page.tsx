import { ProcessXCover } from '@/components/cover/ProcessXCover';
import { buildShowcase } from '@/lib/cover/showcase';
import type { CoverStats } from '@/lib/cover/story';
import { BASELINE_PLANT_INPUT } from '@/lib/plant/schema';
import { solvePlant } from '@/lib/plant/solver';

// Solved once at build time so the cover ships real numbers with zero client cost.
function coverStats(): CoverStats {
  const r = solvePlant(BASELINE_PLANT_INPUT);
  const stats: CoverStats = {
    conversionPct: r.r100.conversion * 100,
    reactorTempC: r.r100.tempC,
    dutyKW: r.e100.dutyKW,
    coolerOutC: r.streams.s3.tempC,
    flashBar: r.v102?.actualPressureBar ?? 0,
    poToColumnKgH: r.v102?.poToColumnKgH ?? 0,
    poFlashedPct: r.v102?.poRecoveryPct ?? 0,
    pgKgH: r.pgProdKgH,
    floodPct: r.t101.maxFloodFrac * 100,
  };
  return stats;
}

export default function Home() {
  return <ProcessXCover stats={coverStats()} showcase={buildShowcase()} />;
}
