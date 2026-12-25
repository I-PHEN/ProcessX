/** The station's live numbers and machines, as Gibbs may pin them in the scene. No React: the server reads this too. */
import type { ReadoutDef } from '@/lib/arena/stageReadouts';
import type { V3 } from '@/lib/three/pipingKit';
import { AXIS, POWER_MACHINES, TOWER, type PowerMachineId } from './layout';
import type { StationResult } from './station';

const def = (label: string, unit: ReadoutDef<StationResult>['unit'], read: (r: StationResult) => number): ReadoutDef<StationResult> => ({ label, unit, read });

export const POWER_READOUTS = {
  fire: def('Fire', 'pct', (r) => r.input.firePct),
  air: def('Air outside', 'degC', (r) => r.input.airC),
  steamHot: def('Steam', 'degC', (r) => r.steamC),
  steamBar: def('Steam pressure', 'bar', (r) => r.steamBar),
  steam: def('Steam through the turbine', 'kg_s', (r) => r.steamKgS),
  gas: def('Gas burned', 't_h', (r) => (r.gasKgS * 3600) / 1000),
  made: def('It makes', 'MW', (r) => r.generatorKW / 1000),
  city: def('Reaches the city', 'MW', (r) => r.cityKW / 1000),
  ownUse: def('The station uses', 'MW', (r) => r.ownUseKW / 1000),
  tired: def('Steam turns to water at', 'degC', (r) => r.exhaustC),
  vacuum: def('Pressure in the condenser', 'bar', (r) => r.exhaustBar),
  coldWater: def('Water leaves the tower at', 'degC', (r) => r.tower.coldWaterC),
  warmWater: def('Water comes back at', 'degC', (r) => r.tower.hotWaterC),
  cloud: def('Rising as cloud', 'kg_s', (r) => r.tower.evaporatedKgS),
  thrown: def('Heat thrown away', 'MW', (r) => r.rejectedKW / 1000),
  efficiency: def('Fire that becomes electricity', 'pct', (r) => r.efficiencyPct),
} as const satisfies Record<string, ReadoutDef<StationResult>>;
export type PowerReadoutKey = keyof typeof POWER_READOUTS;
export const isPowerReadout = (k: string): k is PowerReadoutKey => Object.hasOwn(POWER_READOUTS, k);

/** Each machine as people say it, and where its label is pinned. */
export const POWER_PLACES: Readonly<Record<PowerMachineId, { name: string; aliases: readonly string[]; at: V3 }>> = {
  boiler: { name: 'boiler', aliases: ['fire', 'furnace', 'burner', 'flame', 'drum'], at: [-7.0, 5.2, -0.9] },
  turbine: { name: 'turbine', aliases: ['steam turbine', 'blades', 'shaft'], at: [0.5, 4.75, AXIS.z] },
  generator: { name: 'generator', aliases: ['magnet', 'coils', 'dynamo'], at: [4.0, 4.4, AXIS.z] },
  condenser: { name: 'condenser', aliases: ['vacuum', 'cold pipes'], at: [1.85, 1.6, 2.1] },
  tower: { name: 'cooling tower', aliases: ['tower', 'cloud', 'plume', 'smoke'], at: [TOWER.x, 6.6, TOWER.z] },
  feedpump: { name: 'feed pump', aliases: ['pump', 'feedwater pump', 'water pump'], at: [-2.95, 1.45, 2.95] },
  transformer: { name: 'power lines', aliases: ['transformer', 'wires', 'lines', 'pylons', 'grid'], at: [6.6, 2.6, -5.2] },
  city: { name: 'city', aliases: ['town', 'homes', 'houses', 'lights', 'hospital', 'stadium'], at: [-3.4, 8.2, -28] },
};

/** What Gibbs matches "show me the ..." against. */
export const POWER_ASKABLE = POWER_MACHINES.map((id) => ({ id, name: POWER_PLACES[id].name, sure: true, aliases: [...POWER_PLACES[id].aliases, POWER_PLACES[id].name] }));
