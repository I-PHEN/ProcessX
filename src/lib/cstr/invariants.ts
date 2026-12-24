import assert from 'node:assert/strict';
import {
  CSTR_GEOMETRY,
  type CstrAutopsyCasesCatalog,
  type CstrComponentsCatalog,
  type CstrGuideChaptersCatalog,
  type CstrProvenanceCatalog,
  type CstrResult,
} from './schema';

export function assertCstrResultInvariants(res: CstrResult, label = 'cstr'): void {
  const scalars = [
    res.tempC,
    res.measuredTempC,
    res.jacketTempC,
    res.jacketOutletTempC,
    res.concMolM3,
    res.conversion,
    res.rateMolM3S,
    res.residenceTimeSec,
    res.damkohler,
    res.adiabaticTempRiseK,
    res.qGenKW,
    res.qRemKW,
    res.qSensibleFeedKW,
    res.qJacketKW,
    res.qShaftKW,
    res.coolantFlowActualKgS,
    res.heatTransfer.hiWm2K,
    res.heatTransfer.hoWm2K,
    res.heatTransfer.uOverallWm2K,
    res.heatTransfer.uCleanWm2K,
    res.heatTransfer.jacketDpKPa,
    res.mixing.reynolds,
    res.mixing.powerNumber,
    res.mixing.blendTime95Sec,
    res.safety.vesselPressureBar,
    res.safety.bubblePointC,
    res.massBalanceRelErr,
    res.energyBalanceRelErr,
  ];
  for (const val of scalars) {
    assert(Number.isFinite(val), `[${label}] Non-finite CSTR output detected`);
  }

  assert(
    res.conversion >= 0 && res.conversion <= 1,
    `[${label}] Conversion out of [0,1]: ${res.conversion}`,
  );
  assert(
    res.concMolM3 >= 0 && res.concMolM3 <= res.inputs.feedConcMolM3 + 1e-6,
    `[${label}] Concentration out of bounds: ${res.concMolM3}`,
  );

  if (!res.isDynamicSnapshot) {
    assert(
      res.massBalanceRelErr < 1e-12,
      `[${label}] Steady-state mass balance error ${res.massBalanceRelErr.toExponential(3)} >= 1e-12`,
    );
    assert(
      res.energyBalanceRelErr < 1e-9,
      `[${label}] Steady-state energy balance error ${res.energyBalanceRelErr.toExponential(3)} >= 1e-9`,
    );
  }

  assert(
    res.heatTransfer.uOverallWm2K <= res.heatTransfer.uCleanWm2K + 1e-6,
    `[${label}] Fouled U exceeded clean U`,
  );
  assert(
    res.heatTransfer.hiWm2K >= 160 && res.heatTransfer.hoWm2K >= 200,
    `[${label}] Film coefficients below physical floors`,
  );
  assert(
    res.safety.vesselPressureBar >= CSTR_GEOMETRY.normalBlanketPressureBar - 1e-6,
    `[${label}] Vessel pressure fell below nitrogen blanket pressure`,
  );

  // Resistance sum = 100%
  const r = res.heatTransfer.resistances;
  const pctSum = r.internalFilmPct + r.wallPct + r.foulingPct + r.jacketFilmPct;
  assert(
    Math.abs(pctSum - 100) < 1e-5,
    `[${label}] Thermal resistance share sum=${pctSum} !== 100%`,
  );

  // Second Law jacket outlet temperature check when reactor is hotter than coolant inlet
  if (res.tempC > res.inputs.coolantInletTempC + 0.2) {
    assert(
      res.jacketOutletTempC >= res.inputs.coolantInletTempC - 1e-4 &&
        res.jacketOutletTempC <= res.tempC + 0.5,
      `[${label}] Second law violation on Tj,out=${res.jacketOutletTempC.toFixed(2)} vs T=${res.tempC.toFixed(2)}`,
    );
  }

  assert(res.vanHeerdenCurve.length >= 60, `[${label}] Missing van Heerden curve samples`);
  assert(res.roots.length >= 1, `[${label}] Expected at least 1 steady-state root`);
}

export function assertCstrCatalogIntegrity(catalogs: {
  provenance: CstrProvenanceCatalog;
  components: CstrComponentsCatalog;
  autopsy: CstrAutopsyCasesCatalog;
  guide: CstrGuideChaptersCatalog;
}): void {
  const validProvIds = new Set(catalogs.provenance.entries.map((e) => e.id));
  assert(validProvIds.size >= 8, 'R-100 provenance catalog must include >= 8 entries');
  assert(
    catalogs.provenance.modelBoundaries.length >= 4,
    'R-100 provenance must document >= 4 explicit model boundaries',
  );

  for (const c of catalogs.components.components) {
    assert(c.provenanceIds.length > 0, `Component ${c.id} missing provenanceIds`);
    for (const pid of c.provenanceIds) {
      assert(validProvIds.has(pid), `Component ${c.id} references unknown provenanceId "${pid}"`);
    }
  }

  for (const ac of catalogs.autopsy.cases) {
    assert(ac.clues.length >= 2, `Autopsy ${ac.id} needs >= 2 clues`);
    for (const pid of ac.provenanceIds) {
      assert(validProvIds.has(pid), `Autopsy ${ac.id} references unknown provenanceId "${pid}"`);
    }
  }

  for (const ch of catalogs.guide.chapters) {
    assert(ch.keyTakeaways.length >= 2, `Guide chapter ${ch.id} needs >= 2 takeaways`);
    for (const pid of ch.provenanceIds) {
      assert(validProvIds.has(pid), `Guide chapter ${ch.id} references unknown provenanceId "${pid}"`);
    }
  }
}
