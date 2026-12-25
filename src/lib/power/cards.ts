/** What each machine says when you tap it: its name, one plain line, one live number and where to go next. */
import type { PowerMachineId } from './layout';
import { STATION, type StationResult } from './station';

export interface PowerCard {
  name: string;
  line: string;
  reading: { label: string; value: string };
  /** Its lab, where it has one. */
  lab: string | null;
  /** A closer view, where there is more to see. */
  inside: string | null;
  /** The one control this machine has here. */
  control: 'fire' | 'air' | null;
}

const mw = (kw: number) => `${(kw / 1000).toFixed(1)} MW`;

export function powerCard(id: PowerMachineId, r: StationResult): PowerCard {
  switch (id) {
    case 'boiler':
      return { name: 'Boiler', line: 'The fire turns water into steam, hot and under pressure.', reading: { label: 'Steam leaves at', value: `${Math.round(r.steamC)} °C` }, lab: '/lab/boiler', inside: null, control: 'fire' };
    case 'turbine':
      return { name: 'Turbine', line: 'Steam rushes through and pushes the blades round. They grow because the steam does.', reading: { label: 'It turns', value: `${STATION.rpm.toLocaleString('en-US')} times a minute` }, lab: '/lab/turbine', inside: 'turbine-inside', control: 'fire' };
    case 'generator':
      return { name: 'Generator', line: 'A magnet spins inside coils of copper. That makes the electricity.', reading: { label: 'It makes', value: mw(r.generatorKW) }, lab: '/lab/generator', inside: 'generator-inside', control: 'fire' };
    case 'condenser':
      return { name: 'Condenser', line: 'Cold pipes turn the used steam back into water, ready to go round again.', reading: { label: 'Steam turns to water at', value: `${Math.round(r.exhaustC)} °C` }, lab: '/lab/heat-exchanger', inside: null, control: null };
    case 'tower':
      return { name: 'Cooling tower', line: 'Air cools the warm water as it falls. The cloud is clean water, not smoke.', reading: { label: 'Rising as cloud', value: `${Math.round(r.tower.evaporatedKgS)} kg a second` }, lab: '/lab/cooling-tower', inside: 'tower-inside', control: 'air' };
    case 'feedpump':
      return { name: 'Feed pump', line: 'Pushes the water back into the boiler, against all that pressure.', reading: { label: 'Pushing up to', value: `${Math.round(r.steamBar)} bar` }, lab: '/lab/pump', inside: null, control: null };
    case 'transformer':
      return { name: 'Power lines', line: 'The voltage goes up here, so less power is lost on the way to the city.', reading: { label: 'To the city', value: mw(r.cityKW) }, lab: null, inside: null, control: null };
    case 'city':
      return { name: 'The city', line: 'Every lit window over there starts as fire over here.', reading: { label: 'Enough for', value: `${(Math.round(r.homes / 100) * 100).toLocaleString('en-US')} homes` }, lab: null, inside: null, control: null };
  }
}
