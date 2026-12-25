/** How much of what is moving through the plant's lines, from the solved streams. No geometry here: the solver uses it. */
import type { PlantResult, PlantStream } from './schema';

/** Flows the plant solver sets. */
export type SteadyFlow = 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 's7' | 'cw_total' | 'cw_r100' | 'cw_e100';
/** Flows the running tank farm sets; the 3D reads them live. */
export type TankFlow = 'fill' | 'sendout' | 's5_cooled' | 's5_bypass' | 'cw_e104';
export type FlowKind = SteadyFlow | TankFlow;

/** What a flow is doing now: cubic metres a second at its own conditions, and its temperature. */
export interface FlowNow {
  m3s: number;
  tempC: number;
  vapour: boolean;
}
export type PlantFlows = Record<SteadyFlow, FlowNow>;

const LIQUID_KG_M3 = 1000;
const GAS_R = 0.083145; // bar·m³/(kmol·K)

function ofStream(s: PlantStream): FlowNow {
  const vapourM3h = s.pressureBar > 0 ? (s.molarFlowKmolH * s.vaporFrac * GAS_R * (s.tempC + 273.15)) / s.pressureBar : 0;
  const liquidM3h = (s.massFlowKgH * (1 - s.vaporFrac)) / LIQUID_KG_M3;
  return { m3s: (vapourM3h + liquidM3h) / 3600, tempC: s.tempC, vapour: s.vaporFrac > 0.5 };
}

const water = (kgS: number, tempC: number): FlowNow => ({ m3s: kgS / LIQUID_KG_M3, tempC, vapour: false });

export function plantFlows(r: PlantResult): PlantFlows {
  const { r100, e100 } = r.inputs;
  const s = r.streams;
  return {
    s1: ofStream(s.s1),
    s2: ofStream(s.s2),
    s3: ofStream(s.s3),
    s4: ofStream(s.s4),
    s5: ofStream(s.s5),
    s6: ofStream(s.s6),
    s7: ofStream(s.s7),
    cw_r100: water(r100.coolantFlowKgS, r100.coolantInletTempC),
    cw_e100: water(e100.mColdKgS, e100.tColdInC),
    cw_total: water(r100.coolantFlowKgS + e100.mColdKgS, e100.tColdInC),
  };
}
