import assert from 'node:assert/strict';
import { assertCstrResultInvariants } from '@/lib/cstr/invariants';
import { PLANT_MW, type PlantResult, type PlantStream } from './schema';

function sumSpeciesKmolH(s: PlantStream): number {
  return (
    s.speciesKmolH.po +
    s.speciesKmolH.meoh +
    s.speciesKmolH.h2o +
    s.speciesKmolH.pg
  );
}

function sumSpeciesKgH(s: PlantStream): number {
  return (
    s.speciesKmolH.po * PLANT_MW.po +
    s.speciesKmolH.meoh * PLANT_MW.meoh +
    s.speciesKmolH.h2o * PLANT_MW.h2o +
    s.speciesKmolH.pg * PLANT_MW.pg
  );
}

function assertStreamValid(stream: PlantStream, label: string): void {
  const scalars = [
    stream.tempC,
    stream.pressureBar,
    stream.molarFlowKmolH,
    stream.massFlowKgH,
    stream.massFlowKgS,
    stream.q,
    stream.vaporFrac,
    stream.enthalpyKW,
    stream.speciesKmolH.po,
    stream.speciesKmolH.meoh,
    stream.speciesKmolH.h2o,
    stream.speciesKmolH.pg,
    stream.moleFrac.po,
    stream.moleFrac.meoh,
    stream.moleFrac.h2o,
    stream.moleFrac.pg,
  ];
  for (const val of scalars) {
    assert(Number.isFinite(val), `[${label}:${stream.id}] Non-finite stream value`);
  }

  for (const [sp, val] of Object.entries(stream.speciesKmolH)) {
    assert(val >= -1e-12, `[${label}:${stream.id}] Negative species ${sp}=${val}`);
  }

  assert(
    Math.abs(sumSpeciesKmolH(stream) - stream.molarFlowKmolH) < 1e-8,
    `[${label}:${stream.id}] Molar total mismatch`,
  );
  assert(
    Math.abs(sumSpeciesKgH(stream) - stream.massFlowKgH) < 1e-6,
    `[${label}:${stream.id}] Mass total mismatch`,
  );
  assert(
    Math.abs(stream.massFlowKgH / 3600 - stream.massFlowKgS) < 1e-9,
    `[${label}:${stream.id}] kg/h vs kg/s mismatch`,
  );

  if (stream.molarFlowKmolH > 1e-9) {
    const mfSum =
      stream.moleFrac.po +
      stream.moleFrac.meoh +
      stream.moleFrac.h2o +
      stream.moleFrac.pg;
    assert(
      Math.abs(mfSum - 1.0) < 1e-9,
      `[${label}:${stream.id}] Mole fraction sum ${mfSum} !== 1.0`,
    );
  }
}

export function assertPlantResultInvariants(res: PlantResult, label = 'plant'): void {
  assertCstrResultInvariants(res.r100, `${label}:r100`);

  const { s1, s2, s3, s4, s5, s6, s7, sVent } = res.streams;
  for (const stream of [s1, s2, s3, s4, s5, s6, s7, sVent]) {
    assertStreamValid(stream, label);
  }

  // Unit 1 mass balance: S-1 === S-2 + S-VENT
  const r100MassDiff = Math.abs(s1.massFlowKgH - (s2.massFlowKgH + sVent.massFlowKgH));
  assert(
    r100MassDiff / Math.max(1, s1.massFlowKgH) < 1e-10,
    `[${label}] R-100 mass mismatch: S-1=${s1.massFlowKgH.toFixed(6)}, S-2+S-VENT=${(s2.massFlowKgH + sVent.massFlowKgH).toFixed(6)}`,
  );

  // Unit 2 transfer identity: S-2 === S-3 composition & mass
  for (const sp of ['po', 'meoh', 'h2o', 'pg'] as const) {
    assert(
      Math.abs(s2.speciesKmolH[sp] - s3.speciesKmolH[sp]) < 1e-11,
      `[${label}] E-100 species ${sp} mutated between S-2 and S-3`,
    );
  }
  assert(
    Math.abs(s2.massFlowKgH - s3.massFlowKgH) < 1e-9,
    `[${label}] E-100 mass changed between S-2 and S-3`,
  );

  // Unit 3 V-102 species balance: S-3 === S-6 + S-7, and the drum is adiabatic: H_S3 === H_S6 + H_S7
  for (const sp of ['po', 'meoh', 'h2o', 'pg'] as const) {
    const spDiff = Math.abs(s3.speciesKmolH[sp] - (s6.speciesKmolH[sp] + s7.speciesKmolH[sp]));
    assert(spDiff < 1e-8, `[${label}] V-102 species ${sp} balance error ${spDiff.toExponential(3)}`);
  }
  assert(
    Math.abs(s3.enthalpyKW - (s6.enthalpyKW + s7.enthalpyKW)) < 1e-8 * Math.max(1, Math.abs(s3.enthalpyKW)),
    `[${label}] V-102 enthalpy not conserved: H_S3=${s3.enthalpyKW}, H_S6+H_S7=${s6.enthalpyKW + s7.enthalpyKW}`,
  );
  if (res.v102) {
    assert(s6.tempC === s7.tempC, `[${label}] V-102 vapour and liquid leave at different temperatures`);
    assert(s7.tempC <= s3.tempC + 1e-9, `[${label}] V-102 liquid hotter than its feed (adiabatic flash only cools)`);
  } else {
    assert(s6.molarFlowKmolH === 0, `[${label}] V-102 bypassed but S-6 flows`);
  }

  // Unit 4 4-species & total mass balance: S-7 === S-4 + S-5
  for (const sp of ['po', 'meoh', 'h2o', 'pg'] as const) {
    const spDiff = Math.abs(
      s7.speciesKmolH[sp] - (s4.speciesKmolH[sp] + s5.speciesKmolH[sp]),
    );
    assert(
      spDiff < 1e-8,
      `[${label}] T-101 species ${sp} balance error ${spDiff.toExponential(3)}`,
    );
  }
  assert(
    Math.abs(s7.massFlowKgH - (s4.massFlowKgH + s5.massFlowKgH)) / Math.max(1, s7.massFlowKgH) <
      1e-10,
    `[${label}] T-101 overall mass mismatch`,
  );

  // Overall plant closure
  assert(
    res.massBalanceErrRel < 1e-10,
    `[${label}] Plant massBalanceErrRel ${res.massBalanceErrRel.toExponential(3)} >= 1e-10`,
  );
  assert(
    res.energyBalanceErrRel < 1e-10,
    `[${label}] Plant energyBalanceErrRel ${res.energyBalanceErrRel.toExponential(3)} >= 1e-10`,
  );

  // Coupled E-100 thermodynamics & LMTD rate closure
  const hx = res.e100;
  assert(
    hx.energyBalanceErrRel < 1e-8,
    `[${label}] E-100 Qh vs Qc mismatch rel=${hx.energyBalanceErrRel.toExponential(3)}`,
  );
  assert(
    hx.rateClosureErrRel < 1e-4,
    `[${label}] E-100 LMTD rate closure mismatch rel=${hx.rateClosureErrRel.toExponential(3)}`,
  );
  if (hx.tHotInC > hx.tColdInC + 0.05) {
    assert(
      hx.tHotOutC >= hx.tColdInC - 1e-6 && hx.tColdOutC <= hx.tHotInC + 1e-6,
      `[${label}] E-100 Second Law temperature cross: T_S3=${hx.tHotOutC.toFixed(2)}, T_cwOut=${hx.tColdOutC.toFixed(2)}`,
    );
  }
  assert(
    hx.uOverallWm2K <= hx.uCleanWm2K + 1e-6,
    `[${label}] E-100 U_overall exceeded U_clean`,
  );

  // Coupled T-101 overall & light-key closure + physical hydraulics
  const col = res.t101;
  assert(
    Math.abs(col.D + col.B - col.feedFlowKmolH) < 1e-8,
    `[${label}] T-101 D + B !== F`,
  );
  const lkBalanceErr = Math.abs(
    col.D * col.xD + col.B * col.xB - col.feedFlowKmolH * col.zFeedLight,
  );
  assert(
    lkBalanceErr < 1e-7,
    `[${label}] T-101 light-key component balance error=${lkBalanceErr.toExponential(3)}`,
  );
  assert(
    col.xD >= col.zFeedLight - 1e-6 && col.zFeedLight >= col.xB - 1e-6,
    `[${label}] T-101 inverted compositions xD=${col.xD}, z=${col.zFeedLight}, xB=${col.xB}`,
  );
  assert(
    col.bottomPressureBar > col.topPressureBar,
    `[${label}] T-101 bottom pressure <= top pressure`,
  );
  assert(col.qcKW > 0 && col.qrKW > 0, `[${label}] T-101 duties must be positive`);
}
