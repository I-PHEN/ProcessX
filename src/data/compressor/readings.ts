/**
 * How the compressor's lessons write a number: always read from a solved machine, rounded as the lab's
 * own gauges round it. `validate:compressor` fails on any digit in a lesson that does not come from here.
 */
import type { CompressorResult } from '@/lib/compressor/schema';
import { K101 } from '@/lib/compressor/solver';

type Read = (r: CompressorResult) => string;

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const tonnes = (v: number) => `${n0(v)} tonnes an hour`;
const bar = (v: number) => `${Number(v.toPrecision(3))} bar`;
const degC = (v: number) => `${n0(v)} °C`;
const pct = (v: number) => `${n0(v)} %`;
const mw = (kw: number) => `${(kw / 1000).toFixed(1)} MW`;
/** Air weighs 28.96 g/mol. */
const AIR = 28.96;

const READINGS = {
  // What the gauges say.
  delivered: (r) => tonnes(r.deliveredTph),
  through: (r) => tonnes(r.throughTph),
  goesRound: (r) => tonnes(r.recycleTph),
  pressure: (r) => bar(r.dischargeBar),
  /** The most it can make at this speed and gas. */
  edge: (r) => bar(r.edgeBar),
  inlet: (r) => bar(r.suctionBar),
  hot: (r) => degC(r.dischargeTempC),
  motor: (r) => mw(r.motorKW),
  load: (r) => pct(r.motorLoadPct),
  room: (r) => pct(r.roomPct),
  efficiency: (r) => pct(r.efficiencyPct),
  recycleOpen: (r) => pct(r.recycleOpenPct),
  strainer: (r) => `${r.strainerDropBar.toFixed(1)} bar`,
  weight: (r) => pct((100 * r.gasMw) / AIR),
  blows: (r) => (r.surge ? `${n0(60 * r.surge.hz)} times a minute` : 'never'),
  backwards: (r) => tonnes(r.surge ? Math.max(0, -r.surge.minTph) : 0),
  lowest: (r) => bar(r.surge ? r.surge.minBar : r.dischargeBar),
  highest: (r) => bar(r.surge ? r.surge.maxBar : r.dischargeBar),
  // What it was set to.
  speed: (r) => `${n0(r.inputs.speedRpm)} turns a minute`,
  outlet: (r) => pct(r.inputs.valvePct),
  line: (r) => bar(r.inputs.linePressureBar),
  supply: (r) => bar(r.inputs.suctionPressureBar),
  gasIn: (r) => degC(r.inputs.suctionTempC),
  hydrogen: (r) => pct(r.inputs.hydrogenPct),
  heavies: (r) => pct(r.inputs.heaviesPct),
  dirt: (r) => pct(r.inputs.foulingPct),
  // How it was built.
  coolsTo: () => degC(K101.coolerOutC),
  strainerLimit: () => bar(K101.strainerLimitBar),
  tripsAt: () => pct(K101.overloadPct),
} satisfies Record<string, Read>;

export const READ: Readonly<Record<keyof typeof READINGS, Read>> = READINGS;
