import assert from 'node:assert/strict';
import type {
  HeatExchangerResult,
  HxAutopsyCasesCatalog,
  HxComponentsCatalog,
  HxGuideChaptersCatalog,
  HxProvenanceCatalog,
} from './schema';

export function assertHeatExchangerResultInvariants(
  res: HeatExchangerResult,
  label = 'heat-exchanger',
): void {
  const scalars = [
    res.tHotOutC,
    res.tColdOutC,
    res.dutyW,
    res.dutyMW,
    res.uCleanWm2K,
    res.uOverallWm2K,
    res.effectiveness,
    res.ntu,
    res.lmtdCounterC,
    res.ftCorrection,
    res.effectiveDeltaTC,
    res.bellDelaware.hoWm2K,
    res.bellDelaware.deltaPShellKPa,
    res.tubeSide.hiWm2K,
    res.tubeSide.deltaPTubeKPa,
  ];
  for (const val of scalars) {
    assert(Number.isFinite(val), `[${label}] Non-finite thermal/hydraulic output`);
  }

  // First Law energy balance closure (Qh = Qc = Q)
  assert(res.dutyW > 0, `[${label}] Duty Q must be strictly positive (got ${res.dutyW})`);
  const eBal = Math.abs(res.dutyHotW - res.dutyColdW) / res.dutyW;
  assert(
    eBal < 1e-8,
    `[${label}] Energy balance mismatch: |Qh - Qc|/Q = ${eBal.toExponential(3)}`,
  );

  // Rate equation closure: Q = U * A * Ft * LMTD (or co-current LMTD)
  if (res.inputs.flowArrangement === 'co-current') {
    const dt1 = res.inputs.tHotInC - res.inputs.tColdInC;
    const dt2 = res.tHotOutC - res.tColdOutC;
    const lmtdCo = Math.abs(dt1 - dt2) < 1e-6 ? 0.5 * (dt1 + dt2) : (dt1 - dt2) / Math.log(dt1 / dt2);
    const qRate = res.uOverallWm2K * res.areaActiveM2 * lmtdCo;
    const relErr = Math.abs(res.dutyW - qRate) / res.dutyW;
    assert(relErr < 1e-7, `[${label}] Co-current rate closure err ${relErr.toExponential(3)}`);
  } else {
    const qRate = res.uOverallWm2K * res.areaActiveM2 * res.ftCorrection * res.lmtdCounterC;
    const relErr = Math.abs(res.dutyW - qRate) / res.dutyW;
    assert(relErr < 1e-7, `[${label}] Counter-current rate closure err ${relErr.toExponential(3)}`);
  }

  // Second Law temperature bounds
  assert(
    res.tHotOutC > res.inputs.tColdInC && res.tHotOutC < res.inputs.tHotInC,
    `[${label}] Second law violation on tHotOutC=${res.tHotOutC}`,
  );
  assert(
    res.tColdOutC > res.inputs.tColdInC && res.tColdOutC < res.inputs.tHotInC,
    `[${label}] Second law violation on tColdOutC=${res.tColdOutC}`,
  );
  if (res.inputs.flowArrangement === 'co-current') {
    assert(
      res.tHotOutC > res.tColdOutC,
      `[${label}] Co-current temperature cross violation: Th_out=${res.tHotOutC} <= Tc_out=${res.tColdOutC}`,
    );
  }

  // Effectiveness & Ft bounds
  assert(res.effectiveness > 0 && res.effectiveness < 1, `[${label}] Invalid effectiveness=${res.effectiveness}`);
  assert(res.ftCorrection > 0 && res.ftCorrection <= 1.0 + 1e-9, `[${label}] Invalid Ft=${res.ftCorrection}`);
  assert(res.uOverallWm2K <= res.uCleanWm2K + 1e-6, `[${label}] Fouled U exceeded clean U`);

  // Resistance sum = 100%
  const rPctSum =
    res.resistances.shellFilmPct +
    res.resistances.wallPct +
    res.resistances.foulingPct +
    res.resistances.tubeFilmPct;
  assert(Math.abs(rPctSum - 100) < 1e-6, `[${label}] Thermal resistance pct sum=${rPctSum}`);

  // Hydraulics positivity
  assert(res.bellDelaware.hoWm2K > 0 && res.bellDelaware.deltaPShellKPa > 0, `[${label}] Invalid shell hydraulics`);
  assert(res.tubeSide.hiWm2K > 0 && res.tubeSide.deltaPTubeKPa > 0, `[${label}] Invalid tube hydraulics`);
  assert(res.axialProfile.length === 25, `[${label}] Expected 25 axial profile nodes`);
}

export function assertHxCatalogIntegrity(catalogs: {
  provenance: HxProvenanceCatalog;
  components: HxComponentsCatalog;
  autopsy: HxAutopsyCasesCatalog;
  guide: HxGuideChaptersCatalog;
}): void {
  const validProvIds = new Set(catalogs.provenance.entries.map((e) => e.id));
  assert(validProvIds.size >= 5, 'E-100 provenance catalog must include >= 5 entries');
  assert(catalogs.provenance.modelBoundaries.length >= 3, 'Must document >= 3 explicit model boundaries');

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
