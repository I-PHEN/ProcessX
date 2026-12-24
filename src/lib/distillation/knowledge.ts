import type { Distill3dState } from '@/lib/three/types';
import {
  buildDistillationSpatialTargets,
  resolveSpatialAlias,
} from '@/lib/three/spatialRegistry';
import componentsCatalogJson from '@/data/distillation/components.json';
import provenanceCatalogJson from '@/data/distillation/provenance.json';
import type {
  ComponentRecord,
  ComponentsCatalog,
  DistillationResult,
  ProvenanceCatalog,
  ProvenanceEntry,
} from './schema';

const componentsCatalog = componentsCatalogJson as ComponentsCatalog;
const provenanceCatalog = provenanceCatalogJson as ProvenanceCatalog;

const PROVENANCE_BY_ID = new Map<string, ProvenanceEntry>(
  provenanceCatalog.entries.map((entry) => [entry.id, entry]),
);

const COMPONENT_ALIASES: Record<string, string> = {
  tower: 'tower_shell',
  feed: 'feed_nozzle',
  drum: 'reflux_drum',
  trays: 'tray_01',
};

const DEFAULT_SPATIAL_TARGETS = buildDistillationSpatialTargets({
  stages: 20,
  feedStage: 7,
});

export function normalizeComponentId(rawId: string): string {
  const trimmed = rawId.trim().toLowerCase();
  if (!trimmed) return trimmed;
  if (COMPONENT_ALIASES[trimmed]) return COMPONENT_ALIASES[trimmed];
  return resolveSpatialAlias(trimmed, DEFAULT_SPATIAL_TARGETS)?.id ?? trimmed;
}

export function resolveProvenanceEntries(ids: string[]): ProvenanceEntry[] {
  const out: ProvenanceEntry[] = [];
  for (const id of ids) {
    const found = PROVENANCE_BY_ID.get(id);
    if (found) out.push(found);
  }
  return out;
}

export function getProvenanceCatalog(): ProvenanceCatalog {
  return provenanceCatalog;
}

function buildStaticTelemetry(
  id: string,
  solved?: DistillationResult,
): Record<string, string | number | boolean> {
  if (!solved) return {};
  switch (id) {
    case 'tower_shell':
      return {
        stages: solved.inputs.stages,
        feedStage: solved.inputs.feedStage,
        alpha: Number(solved.alpha.toFixed(3)),
        Nmin: Number(solved.Nmin.toFixed(2)),
        topPressureBar: Number(solved.inputs.feedPressureBar.toFixed(2)),
        bottomPressureBar: Number(
          (solved.inputs.feedPressureBar + solved.hydraulics.columnDeltaPBar).toFixed(2),
        ),
        maxFloodPct: Number(
          (
            Math.max(
              solved.hydraulics.maxJetFloodFrac,
              solved.hydraulics.maxDowncomerBackupFrac,
            ) * 100
          ).toFixed(0),
        ),
        columnDeltaPBar: Number(solved.hydraulics.columnDeltaPBar.toFixed(3)),
        effectiveEfficiencyPct: Number((solved.hydraulics.effectiveEfficiency * 100).toFixed(0)),
        hydraulicRegime: solved.hydraulics.regimeLabel,
      };
    case 'feed_pump':
      return {
        feedFlowKmolH: Number(solved.inputs.feedFlow.toFixed(1)),
        dischargePressureBar: Number(
          (solved.inputs.feedPressureBar + solved.hydraulics.columnDeltaPBar).toFixed(2),
        ),
        feedPressureBar: Number(solved.inputs.feedPressureBar.toFixed(2)),
        zFeedPct: Number((solved.inputs.zFeed * 100).toFixed(1)),
      };
    case 'pi_102':
      return {
        dischargePressureBar: Number(
          (solved.inputs.feedPressureBar + solved.hydraulics.columnDeltaPBar).toFixed(2),
        ),
        feedPressureBar: Number(solved.inputs.feedPressureBar.toFixed(2)),
        columnDeltaPBar: Number(solved.hydraulics.columnDeltaPBar.toFixed(3)),
      };
    case 'feed_preheater':
      return {
        feedFlowKmolH: Number(solved.inputs.feedFlow.toFixed(1)),
        feedTempC: Number(solved.inputs.feedTempC.toFixed(1)),
        feedPressureBar: Number(solved.inputs.feedPressureBar.toFixed(2)),
        feedQualityQ: Number(solved.q.toFixed(3)),
        zFeedPct: Number((solved.inputs.zFeed * 100).toFixed(1)),
      };
    case 'ti_101':
      return {
        feedTempC: Number(solved.inputs.feedTempC.toFixed(1)),
        feedQualityQ: Number(solved.q.toFixed(3)),
        zFeedPct: Number((solved.inputs.zFeed * 100).toFixed(1)),
      };
    case 'feed_valve':
      return {
        feedFlowKmolH: Number(solved.inputs.feedFlow.toFixed(1)),
        feedTempC: Number(solved.inputs.feedTempC.toFixed(1)),
        feedQualityQ: Number(solved.q.toFixed(3)),
        feedStage: solved.inputs.feedStage,
      };
    case 'feed_nozzle':
      return {
        feedFlowKmolH: Number(solved.inputs.feedFlow.toFixed(1)),
        zFeedPct: Number((solved.inputs.zFeed * 100).toFixed(1)),
        feedTempC: Number(solved.inputs.feedTempC.toFixed(1)),
        feedQualityQ: Number(solved.q.toFixed(3)),
        feedStage: solved.inputs.feedStage,
        optimalFeedStage: solved.optimalFeedStage,
      };
    case 'pi_101':
      return {
        topPressureBar: Number(solved.inputs.feedPressureBar.toFixed(2)),
        overheadDewTempC: Number(solved.TdewTopC.toFixed(1)),
        topLiquidTempC: Number(solved.TtopC.toFixed(1)),
        columnDeltaPBar: Number(solved.hydraulics.columnDeltaPBar.toFixed(3)),
      };
    case 'condenser':
    case 'cw_valve_in':
    case 'cw_valve_out':
      return {
        condenserDutyMW: Number(solved.QcMW.toFixed(3)),
        overheadVaporKmolH: Number(solved.V.toFixed(1)),
        topLiquidTempC: Number(solved.TtopC.toFixed(1)),
        overheadDewTempC: Number(solved.TdewTopC.toFixed(1)),
        cwCostPerHrUsd: Number(solved.utilities.cwCostPerHr.toFixed(2)),
      };
    case 'reflux_drum':
      return {
        refluxRatio: Number(solved.inputs.refluxRatio.toFixed(2)),
        Rmin: Number(solved.Rmin.toFixed(2)),
        distillateKmolH: Number(solved.D.toFixed(1)),
        refluxKmolH: Number(solved.L.toFixed(1)),
        distillateBenzenePct: Number((solved.xD * 100).toFixed(2)),
      };
    case 'lg_101':
      return {
        refluxRatio: Number(solved.inputs.refluxRatio.toFixed(2)),
        refluxKmolH: Number(solved.L.toFixed(1)),
        distillateKmolH: Number(solved.D.toFixed(1)),
        distillateBenzenePct: Number((solved.xD * 100).toFixed(2)),
      };
    case 'reflux_pump':
      return {
        refluxKmolH: Number(solved.L.toFixed(1)),
        distillateKmolH: Number(solved.D.toFixed(1)),
        refluxRatio: Number(solved.inputs.refluxRatio.toFixed(2)),
        topLiquidTempC: Number(solved.TtopC.toFixed(1)),
      };
    case 'reflux_valve':
      return {
        refluxRatio: Number(solved.inputs.refluxRatio.toFixed(2)),
        Rmin: Number(solved.Rmin.toFixed(2)),
        refluxKmolH: Number(solved.L.toFixed(1)),
        distillateBenzenePct: Number((solved.xD * 100).toFixed(2)),
      };
    case 'distillate_valve':
      return {
        distillateKmolH: Number(solved.D.toFixed(1)),
        distillateSplitDF: Number(solved.inputs.distillateFrac.toFixed(3)),
        distillateBenzenePct: Number((solved.xD * 100).toFixed(2)),
        distillateTpd: Number(solved.distillateTpd.toFixed(1)),
      };
    case 'fi_101':
      return {
        distillateKmolH: Number(solved.D.toFixed(1)),
        distillateTpd: Number(solved.distillateTpd.toFixed(1)),
        distillateBenzenePct: Number((solved.xD * 100).toFixed(2)),
      };
    case 'reboiler': {
      const rebStage = solved.stages[solved.stages.length - 1];
      return {
        reboilerDutyMW: Number(solved.QrMW.toFixed(3)),
        boilupVaporKmolH: Number(solved.Vbar.toFixed(1)),
        strippingLiquidKmolH: Number(solved.Lbar.toFixed(1)),
        bottomsKmolH: Number(solved.B.toFixed(1)),
        bottomsBenzenePct: Number((solved.xB * 100).toFixed(2)),
        reboilerTempC: Number((rebStage?.tempC ?? solved.TbotC).toFixed(1)),
        steamCostPerHrUsd: Number(solved.utilities.steamCostPerHr.toFixed(2)),
      };
    }
    case 'steam_valve': {
      const rebStage = solved.stages[solved.stages.length - 1];
      return {
        reboilerDutyMW: Number(solved.QrMW.toFixed(3)),
        steamCostPerHrUsd: Number(solved.utilities.steamCostPerHr.toFixed(2)),
        boilupVaporKmolH: Number(solved.Vbar.toFixed(1)),
        reboilerTempC: Number((rebStage?.tempC ?? solved.TbotC).toFixed(1)),
      };
    }
    case 'lg_102': {
      const rebStage = solved.stages[solved.stages.length - 1];
      return {
        boilupRatio: Number(solved.boilupRatio.toFixed(2)),
        bottomsKmolH: Number(solved.B.toFixed(1)),
        bottomsBenzenePct: Number((solved.xB * 100).toFixed(2)),
        reboilerTempC: Number((rebStage?.tempC ?? solved.TbotC).toFixed(1)),
      };
    }
    case 'bottoms_valve': {
      const rebStage = solved.stages[solved.stages.length - 1];
      return {
        bottomsKmolH: Number(solved.B.toFixed(1)),
        bottomsTpd: Number(solved.bottomsTpd.toFixed(1)),
        bottomsBenzenePct: Number((solved.xB * 100).toFixed(2)),
        reboilerTempC: Number((rebStage?.tempC ?? solved.TbotC).toFixed(1)),
      };
    }
    case 'fi_102':
      return {
        bottomsKmolH: Number(solved.B.toFixed(1)),
        bottomsTpd: Number(solved.bottomsTpd.toFixed(1)),
        bottomsBenzenePct: Number((solved.xB * 100).toFixed(2)),
      };
    default:
      return {};
  }
}

export function getComponentRecord(
  rawId: string,
  solved?: DistillationResult,
): ComponentRecord | null {
  const id = normalizeComponentId(rawId);

  const staticDef = componentsCatalog.components.find((c) => c.id === id);
  if (staticDef) {
    const isReboiler = id === 'reboiler';
    const rebStage = isReboiler && solved ? solved.stages[solved.stages.length - 1] : undefined;
    return {
      id: staticDef.id,
      tag: staticDef.tag,
      title: staticDef.title,
      summary: staticDef.summary,
      detail: staticDef.detail,
      equation: staticDef.equation,
      presetId: staticDef.presetId,
      ...(isReboiler && solved ? { stageIndex: solved.inputs.stages, section: 'reboiler' as const } : {}),
      liveValues: {
        ...buildStaticTelemetry(id, solved),
        ...(rebStage
          ? {
              stageX: Number(rebStage.x.toFixed(4)),
              stageY: Number(rebStage.y.toFixed(4)),
            }
          : {}),
      },
      provenance: resolveProvenanceEntries(staticDef.provenanceIds),
      assumptions: solved?.assumptions ?? provenanceCatalog.entries.filter((e) => e.tier === 'idealization').map((e) => e.label),
      limitations: provenanceCatalog.limitations,
    };
  }

  const trayMatch = /^tray_(\d{1,2})$/.exec(id);
  if (trayMatch) {
    const idx = Number.parseInt(trayMatch[1], 10);
    const maxStageCount = solved ? solved.inputs.stages : 20;
    if (!Number.isFinite(idx) || idx < 1 || idx >= maxStageCount) {
      return null;
    }
    const tpl = componentsCatalog.trayTemplate;
    const st = solved?.stages.find((s) => s.stageIndex === idx);
    const nf = solved?.inputs.feedStage ?? 7;
    const section: 'rectifying' | 'feed' | 'stripping' =
      st?.section === 'rectifying' || st?.section === 'feed' || st?.section === 'stripping'
        ? st.section
        : idx < nf
          ? 'rectifying'
          : idx === nf
            ? 'feed'
            : 'stripping';
    const nextLabel = idx + 1 >= maxStageCount ? 'reboiler E-103' : `tray ${idx + 1}`;
    const canonicalId = `tray_${String(idx).padStart(2, '0')}`;

    const secHyd =
      solved && section === 'rectifying' ? solved.hydraulics.rectifying : solved?.hydraulics.stripping;

    return {
      id: canonicalId,
      tag: `${tpl.tagPrefix} ${idx}${section === 'feed' ? ' (FEED)' : ''}`,
      title: tpl.titleFormat.replace('{index}', String(idx)),
      summary: tpl.summary
        .replace('{index}', String(idx))
        .replace('{section}', section),
      detail: tpl.detail.replace('{nextIndex}', nextLabel),
      equation: tpl.equation,
      presetId: section === 'feed' ? 'feed' : tpl.presetId,
      stageIndex: idx,
      section,
      liveValues: st
        ? {
            stageIndex: st.stageIndex,
            section: st.section,
            liquidBenzenePct: Number((st.x * 100).toFixed(2)),
            vaporBenzenePct: Number((st.y * 100).toFixed(2)),
            tempC: Number(st.tempC.toFixed(1)),
            pressureBar: Number(st.pressureBar.toFixed(3)),
            ...(secHyd
              ? {
                  trayDeltaPMbar: Number((secHyd.trayDeltaPBar * 1000).toFixed(1)),
                  sectionFloodPct: Number(
                    (Math.max(secHyd.jetFloodFrac, secHyd.downcomerBackupFrac) * 100).toFixed(0),
                  ),
                  sectionWeepRatio: Number(secHyd.weepRatio.toFixed(2)),
                  stageEfficiencyPct: Number((secHyd.stageEfficiency * 100).toFixed(0)),
                }
              : {}),
          }
        : {},
      provenance: resolveProvenanceEntries(tpl.provenanceIds),
      assumptions: solved?.assumptions ?? provenanceCatalog.entries.filter((e) => e.tier === 'idealization').map((e) => e.label),
      limitations: provenanceCatalog.limitations,
    };
  }

  return null;
}

export function listAllComponentIds(stages = 14): string[] {
  const staticIds = componentsCatalog.components.map((c) => c.id);
  const trayIds = Array.from({ length: Math.max(1, stages - 1) }, (_, i) =>
    `tray_${String(i + 1).padStart(2, '0')}`,
  );
  return [...staticIds, ...trayIds];
}

export function resultTo3dState(res: DistillationResult): Distill3dState {
  return {
    stages: res.inputs.stages,
    feedStage: res.inputs.feedStage,
    reflux: res.inputs.refluxRatio,
    rmin: res.Rmin,
    pinched: res.pinched,
    xD: res.xD,
    xB: res.xB,
    V: res.V,
    L: res.L,
    Vbar: res.Vbar,
    Lbar: res.Lbar,
    QcMW: res.QcMW,
    QrMW: res.QrMW,
    stageX: res.stages.map((s) => s.x),
    stageY: res.stages.map((s) => s.y),
    stageTempC: res.stages.map((s) => s.tempC),
    heaterTC: res.inputs.feedTempC,
    feedBenzene: res.inputs.zFeed,
    topPressureBar: res.inputs.feedPressureBar,
    columnDeltaPBar: res.hydraulics.columnDeltaPBar,
    q: res.q,
    floodFrac: Math.max(
      res.hydraulics.maxJetFloodFrac,
      res.hydraulics.maxDowncomerBackupFrac,
    ),
    downcomerBackupFrac: res.hydraulics.maxDowncomerBackupFrac,
    weepRatio: res.hydraulics.maxWeepRatio,
    hydraulicRegime: res.hydraulics.regime,
  };
}
