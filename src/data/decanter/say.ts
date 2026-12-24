/**
 * The decanter's readings in words. Its episodes, fault cases, missions and quiz take every number
 * from here, so a sentence cannot drift from the solver (scripts/validate-decanter.ts).
 */
import { BASELINE_DECANTER_INPUT, type DecanterInput, type DecanterResult } from '@/lib/decanter/schema';
import { D101, DECANTER_SPEC, solveDecanter } from '@/lib/decanter/solver';

type Say = (r: DecanterResult) => string;
const cm = (m: number) => `${(m * 100).toFixed(m < 0.1 ? 1 : 0)} cm`;
const whole = (v: number) => Math.round(v).toLocaleString('en-US');
const share = (pct: number) => `${pct.toFixed(pct < 10 ? 2 : 0)} %`;

export const SAY = {
  feed: (r) => `${Number(r.inputs.feedFlowM3h.toFixed(1))} m³/h`,
  glycerolInFeed: (r) => `${r.inputs.glycerolVolPct} %`,
  temp: (r) => `${r.inputs.tempC} °C`,
  dropWidth: (r) => `${r.inputs.dropletMicron} µm`,
  soap: (r) => `${whole(r.inputs.soapPpm)} ppm`,
  blocked: (r) => `${r.inputs.plateFoulingPct} %`,
  lineSet: (r) => `${r.inputs.interfaceSetPct} %`,

  /** Glycerol in the fuel, and the fuel lost with the glycerol. */
  fuel: (r) => share(r.glycerolInBiodieselPct),
  fuelInGlycerol: (r) => share(r.biodieselInGlycerolPct),
  fuelLost: (r) => `${whole(r.biodieselLossKgH)} kg/h`,
  line: (r) => `${r.interfacePct.toFixed(0)} %`,
  cloud: (r) => cm(r.bandM),
  room: (r) => cm(r.clearLightM),
  time: (r) => `${r.residenceLightMin.toFixed(0)} minutes`,
  fall: (r) => `${r.medianSettleMmS.toFixed(2)} mm/s`,
  caught: (r) => `${r.cutMicron.toFixed(0)} µm`,
  thickness: (r) => `${(r.props.muLightPaS * 1000).toFixed(1)} mPa·s`,
  glycerolIn: (r) => `${r.heavyFeedM3h.toFixed(2)} m³/h`,
  glycerolOut: (r) => `${r.streams.heavy.volM3h.toFixed(2)} m³/h`,
  valve: (r) => `${r.valveOpeningPct.toFixed(0)} %`,
  hoursToWeir: (r) => `${(r.minutesToWeir / 60).toFixed(0)} hours`,
  leg: (r) => cm(r.heavyLegM),

  limit: () => `${DECANTER_SPEC.maxGlycerolInBiodieselPct} %`,
  plateGap: () => `${D101.plateGapM * 100} cm`,
} satisfies Record<string, Say>;

/** The decanter as designed, with these controls changed. */
export const decanterAt = (patch: Partial<DecanterInput> = {}): DecanterResult => solveDecanter({ ...BASELINE_DECANTER_INPUT, ...patch });
