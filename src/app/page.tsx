import { ProcessXCover } from '@/components/cover/ProcessXCover';
import autopsyCatalogJson from '@/data/plant/autopsy-cases.json';
import type { CoverCase, CoverStats } from '@/lib/cover/story';
import { BASELINE_PLANT_INPUT, type PlantAutopsyCase } from '@/lib/plant/schema';
import { solvePlant } from '@/lib/plant/solver';

// Solved once at build time so the cover ships real numbers with zero client cost.
function coverData(): { stats: CoverStats; cases: CoverCase[] } {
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
  const catalog = (autopsyCatalogJson as { cases: PlantAutopsyCase[] }).cases;
  const cases: CoverCase[] = catalog.slice(0, 3).map((c) => ({
    id: c.id,
    caseNumber: c.caseNumber.replace(/^CASE\s+/i, ''),
    severity: c.severity,
    title: c.title,
    symptom: c.symptomSummary,
  }));
  return { stats, cases };
}

export default function Home() {
  const { stats, cases } = coverData();
  return <ProcessXCover stats={stats} cases={cases} />;
}
