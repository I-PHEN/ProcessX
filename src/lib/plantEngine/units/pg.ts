/**
 * The four machines of the propylene glycol plant, behind the shared contract. The physics is the plant's
 * own (src/lib/plant/solver.ts), called unchanged. One thing differs: the mixture's conversion is read from
 * the pipe instead of being handed over from the reactor. Pure TypeScript.
 */
import { getReactionMixtureProperties } from '@/lib/cstr/properties';
import type { CstrInput, CstrResult } from '@/lib/cstr/schema';
import type { FlashResult } from '@/lib/flash/schema';
import { conversionOf, fromFlashVec, toFlashVec } from '@/lib/fluids/poMixture';
import {
  BASELINE_PLANT_INPUT, BASELINE_V102_INPUT, type PlantColumnInput, type PlantColumnResult, type PlantExchangerInput,
  type PlantExchangerResult, type PlantFlashInput, type PlantStream,
} from '@/lib/plant/schema';
import { makeSpeciesStream, solveCoupledColumn, solvePlantCooler, solvePlantDrum, solvePlantReactor } from '@/lib/plant/solver';
import { massKgH, type Stream } from '../stream';
import { type UnitModel, UnitRefusal, type UnitWarning } from '../unit';

const FLUID = 'po-hydrolysis';

export function toPlantStream(s: Stream, id: PlantStream['id']): PlantStream {
  return makeSpeciesStream({
    id, label: id,
    phase: s.phase === 'vapour' ? 'vapor' : s.phase,
    tempC: s.tempC, pressureBar: s.pressureBar, speciesKmolH: toFlashVec(s.kmolH),
    q: 1 - s.vapourFrac, vaporFrac: s.vapourFrac, enthalpyKW: s.enthalpyKW,
  });
}

export function fromPlantStream(s: PlantStream): Stream {
  return {
    fluid: FLUID, kmolH: fromFlashVec(s.speciesKmolH),
    tempC: s.tempC, pressureBar: s.pressureBar, phase: s.phase === 'vapor' ? 'vapour' : s.phase,
    vapourFrac: s.vaporFrac, enthalpyKW: s.enthalpyKW,
  };
}

const pipe = (id: string, label: string, direction: 'in' | 'out') => ({ id, label, kind: 'material', direction, nominalUnit: 'kg/h' }) as const;
const power = (id: string, label: string, kind: 'thermal' | 'shaft', direction: 'in' | 'out' | 'bidirectional') => ({ id, label, kind, direction, nominalUnit: 'kW' }) as const;
/** The lab solvers name some alarms by code alone. */
const named = (codes: readonly string[]): UnitWarning[] => codes.map((code) => ({ code, severity: 'warning', message: code.toLowerCase().replaceAll('_', ' ') }));

/** R-100's settings, without the feed: that comes down the pipe. */
export type ReactorControls = Omit<CstrInput, 'feedFlowM3s' | 'feedConcMolM3' | 'feedTempC'>;

function withoutFeed({ feedFlowM3s: _f, feedConcMolM3: _c, feedTempC: _t, ...rest }: CstrInput): ReactorControls {
  return rest;
}
export { withoutFeed as reactorControls };

/** The mixture the reaction data was measured in: 36 % methanol and 64 % water by weight, no glycol yet. */
const METHANOL_PER_WATER = 0.36 / 0.64;

export const PG_REACTOR: UnitModel<ReactorControls, { r100Res: CstrResult; s2: PlantStream; sVent: PlantStream }> = {
  slug: 'cstr',
  name: 'R-100 stirred reactor',
  fluids: [FLUID],
  reacts: true,
  ports: [
    pipe('feed_in', 'Feed', 'in'), pipe('effluent_out', 'Product', 'out'), pipe('relief_out', 'Relief vent', 'out'),
    power('jacket_cooling', 'Jacket cooling', 'thermal', 'bidirectional'), power('agitator_shaft', 'Agitator', 'shaft', 'in'),
  ],
  baseline: withoutFeed(BASELINE_PLANT_INPUT.r100),
  solve({ in: { feed_in: feed }, controls }) {
    const s1 = toPlantStream(feed, 'S-1');
    const n = s1.speciesKmolH;
    const ratio = (n.meoh * 32.042) / Math.max(1e-12, n.h2o * 18.015);
    if (n.pg > 1e-9 * s1.molarFlowKmolH || Math.abs(ratio / METHANOL_PER_WATER - 1) > 0.02) {
      throw new UnitRefusal('its reaction data covers fresh oxide in 36 % methanol and 64 % water by weight, and this feed is something else.');
    }
    const feedFlowM3s = s1.massFlowKgS / getReactionMixtureProperties(feed.tempC, 0).rhoKgM3;
    const { r100Res, s2, sVent } = solvePlantReactor(
      { ...controls, feedFlowM3s, feedConcMolM3: n.po / (3.6 * feedFlowM3s), feedTempC: feed.tempC },
      s1,
    );
    return {
      out: { effluent_out: fromPlantStream(s2), relief_out: fromPlantStream(sVent) },
      energyKW: { jacket_cooling: -r100Res.qJacketKW, agitator_shaft: r100Res.mixing.shaftPowerKW },
      reactionKW: r100Res.qGenKW,
      warnings: named(r100Res.warnings),
      result: { r100Res, s2, sVent },
    };
  },
};

export const PG_COOLER: UnitModel<PlantExchangerInput, { e100Res: PlantExchangerResult; s3Pre: PlantStream }> = {
  slug: 'heat-exchanger',
  name: 'E-100 shell and tube cooler',
  fluids: [FLUID],
  // The cooling water is still a setting here, as in the plant: its heat leaves through duty_transfer.
  ports: [pipe('hot_in', 'Hot inlet', 'in'), pipe('hot_out', 'Cooled outlet', 'out'), power('duty_transfer', 'Heat to the cooling water', 'thermal', 'out')],
  baseline: BASELINE_PLANT_INPUT.e100,
  solve({ in: { hot_in: hot }, controls }) {
    if (!(massKgH(hot) > 0)) throw new UnitRefusal('nothing flows through the hot side.');
    const r = solvePlantCooler(controls, toPlantStream(hot, 'S-2'), conversionOf(hot.kmolH));
    return { out: { hot_out: fromPlantStream(r.s3Pre) }, energyKW: { duty_transfer: -r.e100Res.dutyKW }, warnings: named(r.e100Res.warnings), result: r };
  },
};

export const PG_DRUM: UnitModel<PlantFlashInput, { v102Res: FlashResult | null; s6: PlantStream; columnFeedRaw: PlantStream }> = {
  slug: 'flash-drum',
  name: 'V-102 vacuum flash drum',
  fluids: [FLUID],
  // Its liquid leaves through P-101, already at the pump's discharge pressure.
  ports: [pipe('feed_in', 'Feed', 'in'), pipe('vapour_out', 'Vapour', 'out'), pipe('liquid_out', 'Liquid', 'out')],
  baseline: BASELINE_V102_INPUT,
  solve({ in: { feed_in: feed }, controls }) {
    const r = solvePlantDrum(controls, toPlantStream(feed, 'S-3'));
    return {
      out: { vapour_out: fromPlantStream(r.s6), liquid_out: fromPlantStream(r.columnFeedRaw) },
      energyKW: {}, warnings: r.v102Res?.warnings ?? [], result: r,
    };
  },
};

/** The top tray of the tray-by-tray march must give the overhead the overall balance needs. */
const TRAY_GAP = 1e-3;

export const PG_COLUMN: UnitModel<PlantColumnInput, { s3: PlantStream; s4: PlantStream; s5: PlantStream; col: PlantColumnResult }> = {
  slug: 'distillation',
  name: 'T-101 recovery column',
  fluids: [FLUID],
  ports: [
    pipe('feed_in', 'Feed', 'in'), pipe('distillate_out', 'Overhead', 'out'), pipe('bottoms_out', 'Bottoms', 'out'),
    power('reboiler_steam', 'Reboiler heat', 'thermal', 'in'), power('condenser_cw', 'Condenser heat', 'thermal', 'out'),
  ],
  baseline: BASELINE_PLANT_INPUT.t101,
  solve({ in: { feed_in: feed }, controls }) {
    const r = solveCoupledColumn(controls, toPlantStream(feed, 'S-7'), conversionOf(feed.kmolH));
    const warnings = named(r.col.warnings);
    if (!(Math.abs(r.col.stageProfiles[0].yLight - r.col.xD) < TRAY_GAP)) {
      warnings.push({ code: 'TRAYS_NOT_CLOSED', severity: 'warning', message: 'The tray-by-tray result does not meet the column\'s overall balance here, so its top temperature and reboiler heat are not to be trusted.' });
    }
    return {
      out: { distillate_out: fromPlantStream(r.s4), bottoms_out: fromPlantStream(r.s5) },
      energyKW: { reboiler_steam: r.col.qrKW, condenser_cw: -r.col.qcKW }, warnings, result: r,
    };
  },
};
