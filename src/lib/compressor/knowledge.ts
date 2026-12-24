import componentsJson from '@/data/compressor/components.json';
import { READ } from '@/data/compressor/readings';
import type { CompressorComponentRecord, CompressorResult } from './schema';

const RECORDS = new Map((componentsJson.components as CompressorComponentRecord[]).map((c) => [c.id, c]));

export interface LiveValue {
  label: string;
  value: string;
}
export interface CompressorLiveRecord extends CompressorComponentRecord {
  live: LiveValue[];
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const V: Record<string, readonly [label: string, value: (r: CompressorResult) => string]> = {
  room: ['Room before surge', READ.room],
  edge: ['Most it can make', READ.edge],
  dirt: ['Dirt', READ.dirt],
  efficiency: ['Power turned into pressure', (r) => (r.surge ? 'no steady value' : READ.efficiency(r))],
  head: ['Head', (r) => `${r.headKJkg.toFixed(0)} kJ/kg`],
  speed: ['Speed', (r) => `${n0(r.speedRpm)} turns a minute`],
  ratio: ['Times squeezed', (r) => `${r.pressureRatio.toFixed(2)} times`],
  hot: ['Leaves at', READ.hot],
  inletP: ['Inlet pressure', READ.inlet],
  slams: ['Slams', (r) => `${r.surge ? n0(60 * r.surge.hz) : 0} times a minute`],
  loss: ['Friction', (r) => `${n0(r.lossKW)} kW`],
  load: ['Load', READ.load],
  motor: ['Power', READ.motor],
  shaftPower: ['Shaft power', (r) => `${(r.shaftKW / 1000).toFixed(1)} MW`],
  lost: ['Lost', (r) => (r.trip || r.strainerDropBar < 0.5 ? 'under 0.5 bar' : READ.strainer(r))],
  blocked: ['Blocked', (r) => `${n0(r.inputs.strainerPct)} %`],
  flow: ['Flow', READ.through],
  volume: ['Volume', (r) => `${n0(r.inletM3h)} m³/h`],
  surgeAt: ['Surge begins at', (r) => `${n0(r.surgeM3h)} m³/h`],
  wallAt: ['Stonewall at', (r) => `${n0(r.chokeM3h)} m³/h`],
  weight: ['Weight', READ.weight],
  molar: ['Molar mass', (r) => `${r.gasMw.toFixed(1)} g/mol`],
  pressure: ['Pressure', READ.pressure],
  heat: ['Heat', (r) => `${(r.coolerKW / 1000).toFixed(1)} MW`],
  delivered: ['Delivered', READ.delivered],
  outlet: ['Open', READ.outlet],
  recycle: ['Open', READ.recycleOpen],
  round: ['Going round', READ.goesRound],
};

const PART_VALUES: Record<string, string[]> = {
  casing: ['room', 'edge', 'pressure', 'hot'],
  impellers: ['dirt', 'efficiency', 'head', 'speed'],
  shaft: ['speed', 'shaftPower', 'slams'],
  diffusers: ['ratio', 'head', 'efficiency'],
  volute: ['hot', 'pressure'],
  seals: ['inletP', 'pressure'],
  bearings: ['slams', 'loss', 'speed'],
  motor: ['load', 'motor'],
  gearbox: ['shaftPower', 'speed'],
  strainer: ['lost', 'blocked', 'inletP'],
  flow_meter: ['flow', 'volume', 'surgeAt', 'wallAt'],
  gas_analyser: ['weight', 'molar'],
  pressure_gauge: ['pressure', 'edge'],
  cooler: ['heat', 'hot'],
  check_valve: ['delivered', 'pressure'],
  discharge_valve: ['outlet', 'delivered'],
  recycle_valve: ['recycle', 'round', 'room'],
};

export function getCompressorComponent(id: string | null, r: CompressorResult): CompressorLiveRecord | null {
  const rec = id ? RECORDS.get(id) : undefined;
  return rec ? { ...rec, live: PART_VALUES[rec.id].map((k) => ({ label: V[k][0], value: V[k][1](r) })) } : null;
}
