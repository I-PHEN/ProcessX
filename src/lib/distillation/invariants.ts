import { getComponentRecord } from './knowledge';
import {
  BASELINE_INPUT,
  DistillationInputSchema,
  type AutopsyCasesCatalog,
  type ComponentsCatalog,
  type DistillationResult,
  type GuideChaptersCatalog,
  type ProvenanceCatalog,
} from './schema';

function fail(msg: string): never {
  throw new Error(msg);
}

export function assertDistillationResultInvariants(res: DistillationResult, label = 'result'): void {
  const { inputs, diagnostics } = res;
  const { feedFlow: F, zFeed: zF } = inputs;

  if (!Number.isFinite(res.D) || !Number.isFinite(res.B) || !Number.isFinite(res.alpha)) {
    fail(`[${label}] Non-finite core output encountered`);
  }
  if (!(res.alpha > 1.0)) {
    fail(`[${label}] Relative volatility alpha=${res.alpha} must be > 1.0 for binary separation`);
  }

  // Overall mass balance check directly from reported D & B (not trusting precomputed diagnostic alone)
  const overallErr = Math.abs(F - (res.D + res.B)) / Math.max(1e-9, F);
  if (overallErr >= 1e-9 || diagnostics.overallBalanceError >= 1e-9) {
    fail(`[${label}] Overall mass balance failed closure (err=${overallErr})`);
  }

  if (!res.feasible) {
    if (!diagnostics.warnings.some((w) => w.code === 'INFEASIBLE_INTERNAL_FLOWS')) {
      fail(`[${label}] Infeasible result missing INFEASIBLE_INTERNAL_FLOWS diagnostic`);
    }
    return;
  }

  if (res.xD < 0 || res.xD > 1 || res.xB < 0 || res.xB > 1) {
    fail(`[${label}] Out-of-range product mole fraction xD=${res.xD}, xB=${res.xB}`);
  }
  if (!(res.xD >= zF - 1e-9 && zF >= res.xB - 1e-9 && res.xD > res.xB)) {
    fail(`[${label}] Invalid separation ordering: xD=${res.xD}, zF=${zF}, xB=${res.xB}`);
  }

  const compErr = Math.abs(F * zF - (res.D * res.xD + res.B * res.xB)) / Math.max(1e-9, F * zF);
  if (compErr >= 1e-9 || diagnostics.componentBalanceError >= 1e-9) {
    fail(`[${label}] Component mass balance failed closure (err=${compErr})`);
  }

  if (diagnostics.energyBalanceError >= 1e-8) {
    fail(`[${label}] Energy balance failed closure (err=${diagnostics.energyBalanceError})`);
  }
  if (diagnostics.maxStageBalanceError >= 1e-8) {
    fail(`[${label}] Stage-by-stage component balance failed closure (err=${diagnostics.maxStageBalanceError})`);
  }

  if (res.stages.length !== inputs.stages) {
    fail(`[${label}] Expected ${inputs.stages} stages, got ${res.stages.length}`);
  }

  // Hydraulic invariants
  const { hydraulics } = res;
  if (!hydraulics) {
    fail(`[${label}] Missing hydraulics summary`);
  }
  for (const sec of [hydraulics.rectifying, hydraulics.stripping]) {
    if (
      !Number.isFinite(sec.rhoV) ||
      !Number.isFinite(sec.rhoL) ||
      !Number.isFinite(sec.sigmaNm) ||
      !(sec.rhoV > 0) ||
      !(sec.rhoL > sec.rhoV) ||
      !(sec.sigmaNm > 0)
    ) {
      fail(`[${label}] Invalid hydraulic fluid properties in ${sec.section}: rhoV=${sec.rhoV}, rhoL=${sec.rhoL}, sigma=${sec.sigmaNm}`);
    }
    if (
      !Number.isFinite(sec.jetFloodFrac) ||
      !Number.isFinite(sec.downcomerBackupFrac) ||
      !Number.isFinite(sec.weepRatio) ||
      sec.jetFloodFrac < 0 ||
      sec.downcomerBackupFrac < 0 ||
      sec.weepRatio < 0
    ) {
      fail(`[${label}] Negative or non-finite hydraulic ratios in ${sec.section}`);
    }
    if (
      !Number.isFinite(sec.stageEfficiency) ||
      sec.stageEfficiency < 0.1499 ||
      sec.stageEfficiency > 1.0 + 1e-9
    ) {
      fail(`[${label}] Out-of-range stageEfficiency ${sec.stageEfficiency} in ${sec.section}`);
    }
  }
  if (!Number.isFinite(hydraulics.columnDeltaPBar) || !(hydraulics.columnDeltaPBar > 0)) {
    fail(`[${label}] Invalid hydraulic columnDeltaPBar=${hydraulics.columnDeltaPBar}`);
  }
  const lastStageP = res.stages[res.stages.length - 1]?.pressureBar;
  if (Math.abs(lastStageP - (inputs.feedPressureBar + hydraulics.columnDeltaPBar)) >= 1e-5) {
    fail(
      `[${label}] Bottom stage pressure (${lastStageP}) mismatches feedPressureBar + columnDeltaPBar (${inputs.feedPressureBar + hydraulics.columnDeltaPBar})`,
    );
  }

  for (let i = 0; i < res.stages.length; i++) {
    const st = res.stages[i];
    if (st.x < 0 || st.x > 1 || st.y < 0 || st.y > 1 || !Number.isFinite(st.tempC)) {
      fail(`[${label}] Stage ${st.stageIndex} invalid bounds (x=${st.x}, y=${st.y}, T=${st.tempC})`);
    }
    if (i > 0) {
      const prev = res.stages[i - 1];
      if (st.pressureBar < prev.pressureBar - 1e-9) {
        fail(`[${label}] Stage pressure inverted at stage ${st.stageIndex}: ${st.pressureBar} < ${prev.pressureBar}`);
      }
      if (st.y > prev.y + 1e-10) {
        fail(`[${label}] Stage vapor composition inverted at stage ${st.stageIndex}: ${st.y} > ${prev.y}`);
      }
      const sameSectionOrIdeal = !hydraulics.efficiencyDegraded || st.stageIndex !== inputs.feedStage;
      if (sameSectionOrIdeal) {
        if (st.x > prev.x + 1e-10) {
          fail(`[${label}] Stage liquid composition inverted at stage ${st.stageIndex}: ${st.x} > ${prev.x}`);
        }
        if (st.tempC < prev.tempC - 1e-5) {
          fail(`[${label}] Stage temperature inverted at stage ${st.stageIndex}: ${st.tempC} < ${prev.tempC}`);
        }
      }
    }
  }
}

export function assertCatalogIntegrity(catalogs: {
  provenance: ProvenanceCatalog;
  components: ComponentsCatalog;
  autopsy: AutopsyCasesCatalog;
  guide: GuideChaptersCatalog;
}): void {
  const provIds = new Set(catalogs.provenance.entries.map((e) => e.id));
  if (provIds.size === 0) fail('Provenance catalog must contain entries');

  const checkProv = (ids: string[], ctx: string) => {
    for (const id of ids) {
      if (!provIds.has(id)) {
        fail(`[${ctx}] Unknown provenanceId "${id}"`);
      }
    }
  };

  for (const c of catalogs.components.components) {
    checkProv(c.provenanceIds, `component:${c.id}`);
    if (!getComponentRecord(c.id)) {
      fail(`[component:${c.id}] Failed to resolve via knowledge.ts`);
    }
  }
  checkProv(catalogs.components.trayTemplate.provenanceIds, 'component:trayTemplate');
  if (!getComponentRecord('tray_01')) {
    fail('[tray_01] Failed to resolve via knowledge.ts');
  }

  if (!DistillationInputSchema.safeParse(catalogs.autopsy.baseline).success) {
    fail('[autopsy.baseline] Invalid DistillationInput');
  }
  for (const ac of catalogs.autopsy.cases) {
    if (!DistillationInputSchema.safeParse(ac.faultyInput).success) {
      fail(`[autopsy:${ac.id}] Invalid faultyInput`);
    }
    checkProv(ac.provenanceIds, `autopsy:${ac.id}`);
    for (const clue of ac.clues) {
      if (!getComponentRecord(clue.focusPart)) {
        fail(`[autopsy:${ac.id}:clue${clue.step}] Unknown componentId "${clue.focusPart}"`);
      }
    }
  }

  for (const ch of catalogs.guide.chapters) {
    checkProv(ch.provenanceIds, `guide:${ch.id}`);
    if (!getComponentRecord(ch.highlightPart)) {
      fail(`[guide:${ch.id}] Unknown highlightPart "${ch.highlightPart}"`);
    }
    if (ch.specOverride) {
      const merged = { ...BASELINE_INPUT, ...ch.specOverride };
      if (!DistillationInputSchema.safeParse(merged).success) {
        fail(`[guide:${ch.id}] specOverride failed DistillationInputSchema`);
      }
    }
  }
}
