/** What the plant says about a machine you tap: its name, one plain line, one live reading and where to go next. */
import type { PlantResult } from './schema';
import { formatPlantReadout } from './stageReadouts';
import type { TankSimState } from './tanks';

export const PLANT_MACHINES = ['t100', 'p100', 'r100', 'e100', 'v102', 't101', 't102'] as const;
export type PlantMachineId = (typeof PLANT_MACHINES)[number];

export function isPlantMachine(id: string): id is PlantMachineId {
  return (PLANT_MACHINES as readonly string[]).includes(id);
}

export interface MachineCard {
  name: string;
  line: string;
  reading: { label: string; value: string };
  /** Its own lab; the tanks have none, they open their controls. */
  lab: string | null;
}

/** The live number of a tank, rounded so the card changes only when the reading does. */
export function tankReading(id: 't100' | 't102', sim: TankSimState): string {
  return `${Math.round(sim.tanks[id].levelPct)} % full`;
}

export function plantMachineCard(id: PlantMachineId, r: PlantResult, tankLevel: string): MachineCard {
  switch (id) {
    case 't100':
      return { name: 'Feed tank', line: 'Holds the liquid the plant starts from.', reading: { label: 'Now', value: tankLevel }, lab: null };
    case 't102':
      return { name: 'Product tank', line: 'Collects the finished propylene glycol, ready to send out.', reading: { label: 'Now', value: tankLevel }, lab: null };
    case 'p100':
      return {
        name: 'Feed pump',
        line: 'Pushes the feed from the tank up to the reactor.',
        reading: { label: 'Pumping', value: `${(r.inputs.r100.feedFlowM3s * 3600).toFixed(1)} m³/h` },
        lab: '/lab/pump',
      };
    case 'r100':
      return {
        name: 'Reactor',
        line: 'Propylene oxide meets water here and turns into propylene glycol.',
        reading: { label: 'Inside', value: formatPlantReadout('r100.tempC', r).text },
        lab: '/lab/cstr',
      };
    case 'e100':
      return {
        name: 'Heat exchanger',
        line: 'Cooling water takes the reactor’s heat out of the liquid.',
        reading: { label: 'Liquid leaves at', value: formatPlantReadout('e100.hotOutC', r).text },
        lab: '/lab/heat-exchanger',
      };
    case 'v102':
      return {
        name: 'Flash drum',
        line: 'The pressure drops, and the lightest part boils off.',
        reading: r.v102 ? { label: 'Boils off', value: formatPlantReadout('v102.vapourPct', r).text } : { label: 'Now', value: 'bypassed' },
        lab: '/lab/flash-drum',
      };
    case 't101':
      return {
        name: 'Column',
        line: 'Light liquids climb to the top, and the glycol leaves at the bottom.',
        reading: { label: 'Glycol made', value: formatPlantReadout('t101.pgKgH', r).text },
        lab: '/lab/distillation',
      };
  }
}
