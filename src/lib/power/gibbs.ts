/**
 * Gibbs at the power station. He speaks through the same adapter as the labs: this file says what the station is, what he
 * may read and what he may change. The evening game is not his: he explains it, the player plays it.
 */
import { z } from 'zod';
import { POWER_STORY } from '@/data/power/story';
import type { LabOverview } from '@/lib/arena/labOverview';
import { formatReadoutValue } from '@/lib/arena/stageReadouts';
import { type MachineBlockSpec, type MachineReadoutSpec, summarizeFailureConsequences } from '@/lib/machine/blockSpec';
import { createUniversalGibbsHandler } from '@/lib/machine/gibbsAdapter';
import { INSIDE_VIEWS, POWER_MACHINES, POWER_VIEWS } from './layout';
import { POWER_READOUTS } from './readouts';
import { solveStation, STATION_BASELINE, STATION_RANGE, type StationResult } from './station';

const [FIRE_LO, FIRE_HI] = STATION_RANGE.firePct;
const [AIR_LO, AIR_HI] = STATION_RANGE.airC;
type Controls = { firePct: number; airC: number };

const readouts: MachineReadoutSpec<StationResult>[] = Object.entries(POWER_READOUTS).map(([id, d]) => ({
  id, label: d.label, unit: '', getValue: (r) => d.read(r) ?? NaN, format: (v) => formatReadoutValue(v, d.unit),
}));

export const POWER_STATION_BLOCK: MachineBlockSpec<Controls, StationResult> = {
  id: 'The power station',
  slug: 'power',
  name: 'steam power station "Keep the lights on"',
  industryTags: ['power', 'steam', 'utilities'],
  summary: 'Gas is burned in a boiler. Steam from it turns a turbine, the turbine turns a generator, and power lines carry the electricity over the river to a city. A condenser cooled by a cooling tower turns the steam back into water, and a feed pump sends it round again.',
  baselineInput: { ...STATION_BASELINE },
  inputSchema: z.object({ firePct: z.number().min(FIRE_LO).max(FIRE_HI), airC: z.number().min(AIR_LO).max(AIR_HI) }),
  ports: [],
  controls: [
    { key: 'firePct', label: 'Fire', unit: '%', kind: 'number', min: FIRE_LO, max: FIRE_HI, step: 5, group: 'operating', description: 'How hard the boiler burns. A hundred is what it was built for.' },
    { key: 'airC', label: 'Air outside', unit: '°C', kind: 'number', min: AIR_LO, max: AIR_HI, step: 1, group: 'operating', description: 'The weather, which the cooling tower lives on.' },
  ],
  readouts: [...readouts, { id: 'homes', label: 'Enough for', unit: 'homes', getValue: (r) => Math.round(r.homes / 100) * 100, format: (v) => v.toLocaleString('en-US') }],
  stressPresets: [
    { id: 'hot_day', label: 'A very hot day', tagline: 'Same fire, hot air at the cooling tower', category: 'thermal_runaway', patch: { airC: 38 } },
    { id: 'cold_night', label: 'A cold night', tagline: 'Same fire, cold air at the cooling tower', category: 'thermal_runaway', patch: { airC: AIR_LO } },
    { id: 'low_fire', label: 'A lazy fire', tagline: 'Little gas, as in the middle of the night', category: 'control_operator', patch: { firePct: 60 } },
    { id: 'full_fire', label: 'All the fire it has', tagline: 'As hard as the boiler may burn', category: 'control_operator', patch: { firePct: FIRE_HI } },
  ],
  partIds: [...POWER_MACHINES],
  cameraPresets: [...POWER_VIEWS, ...INSIDE_VIEWS].map((v) => v.id),
  solve: (input) => solveStation(input),
  evaluatePorts: () => [],
  evaluateFailures: () => summarizeFailureConsequences('The power station', []),
  toAcousticChannels: () => ({ alertLevel: 'calm', activeSignature: 'A steady hum' }),
  gibbsDomainNotes: [
    'Here you can move the view, show the flow arrows, point at a machine, change the fire or the air outside, and play a stop of the story. You cannot take a machine apart, ghost it or change its colours here: offer its own lab instead, which opens when they tap the machine and press "Open its lab". The boiler, turbine, generator, condenser, cooling tower and feed pump all have one.',
    'These numbers are the station running steadily. Humidity is fixed; only the fire and the air temperature can be changed.',
    'The cloud over the cooling tower is clean water, not smoke.',
    'Most of the heat cannot become electricity: it has to be thrown away to turn the steam back into water. Hotter air means a warmer condenser, a weaker pull on the turbine and less power from the same fire.',
    'The game is one evening. The player sets only the fire. The boiler answers late, so the fire must move before the city does. Too little fire: pressure and frequency fall and districts go dark, the hospital last. Too much: the relief valve blows steam away. The player may switch a district off to save the rest. In the game everything slow in the boiler runs faster than in a real one.',
    'You cannot play the evening, see its score or change it. Give advice about it, then let them play.',
  ],
};

/** The two shared stage tools read only these three. */
const STATION_STORY = { tag: 'the power station', story: POWER_STORY, readouts: POWER_READOUTS } as unknown as LabOverview<Controls, StationResult, string>;

export const POWER_GIBBS = createUniversalGibbsHandler(POWER_STATION_BLOCK, STATION_STORY, { viewOptions: ['flowPath'] });
