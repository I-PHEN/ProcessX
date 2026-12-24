import { BASELINE_COMPRESSOR_INPUT, type CompressorResult } from './schema';
import { K101, solveCompressor } from './solver';

/** What the 3D compressor shows. Every field comes from the solver. */
export interface Compressor3dState {
  /** Shaft speed over design speed; zero after a trip. */
  speedFrac: number;
  /** Flow through the wheels and round the recycle, over design flow. */
  flowFrac: number;
  recycleFrac: number;
  /** One beat of surge: flow from -1 to 1 and pressure from 0 to 1. Null when the flow is steady. */
  beat: { periodS: number; flow: readonly number[]; pressure: readonly number[]; minBar: number; maxBar: number } | null;
  suctionTempC: number;
  dischargeTempC: number;
  dischargeBar: number;
  valvePct: number;
  recycleOpenPct: number;
  /** False when nothing passes the check valve. */
  delivering: boolean;
  strainerPct: number;
  foulingPct: number;
}

const DESIGN_TPH = 160;

export function resultToCompressor3dState(r: CompressorResult): Compressor3dState {
  return {
    speedFrac: r.speedRpm / K101.designRpm,
    flowFrac: r.surge ? r.surge.maxTph / DESIGN_TPH : r.throughTph / DESIGN_TPH,
    recycleFrac: r.recycleTph / DESIGN_TPH,
    beat: r.surge && { periodS: r.surge.periodS, flow: r.surge.flow, pressure: r.surge.pressure, minBar: r.surge.minBar, maxBar: r.surge.maxBar },
    suctionTempC: r.suctionTempC,
    dischargeTempC: r.dischargeTempC,
    dischargeBar: r.dischargeBar,
    valvePct: r.inputs.valvePct,
    recycleOpenPct: r.recycleOpenPct,
    delivering: r.deliveredTph > 0.5,
    strainerPct: r.inputs.strainerPct,
    foulingPct: r.inputs.foulingPct,
  };
}

let _base: Compressor3dState | null = null;
export function baselineCompressor3dState(): Compressor3dState {
  _base ??= resultToCompressor3dState(solveCompressor(BASELINE_COMPRESSOR_INPUT));
  return _base;
}
