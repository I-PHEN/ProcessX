import { definePartNotes, type PartNote } from '@/lib/arena/partNotes';
import { getBoilerComponent } from '@/lib/boiler/knowledge';
import type { BoilerResult } from '@/lib/boiler/schema';

const NOTES: Record<string, PartNote> = {
  steam_drum: { name: 'steam drum', line: 'It holds boiling water, with the steam gathering above it.', reads: ['Water level', 'Level'] },
  separators: { name: 'steam separators', line: 'They make the steam turn sharply, so water drops fall out before it leaves.', reads: ['Water still in the steam', 'Water in steam'] },
  mud_drum: { name: 'mud drum', line: 'It feeds water to the hot tubes, and sludge settles at the bottom of it.', reads: ['Drained off', 'Blowdown'] },
  furnace_tubes: { name: 'tube wall', line: 'It is steel tubes full of boiling water, wrapped around the flame to catch its heat.', reads: ['Hottest steel', 'Hottest metal'] },
  generating_bank: { name: 'tube bank', line: 'It takes the heat the flame left in the gas and boils more water with it.', reads: ['Gas coming in', 'Gas leaving furnace'] },
  burner: { name: 'burner', line: 'It mixes gas with air and holds the flame.', reads: ['Firing at', 'Firing'] },
  fan: { name: 'air fan', line: 'It pushes in the air the flame needs to burn cleanly.', reads: ['Air', 'Air'] },
  stack: { name: 'chimney', line: 'It carries the burned gas away, and the hotter that gas is, the more heat was missed.', reads: ['Gas going up', 'Stack'] },
  casing: { name: 'casing', line: 'It is an insulated steel box that keeps the heat in and people safe.', reads: ['Heat lost through it', 'Casing loss'] },
  gauge_glass: { name: 'gauge glass', line: 'It shows where the water stands in the drum, and a switch beside it stops the fire before a tube runs dry.', reads: ['Water level', 'Level'] },
  pressure_gauge: { name: 'pressure gauge', line: 'It reads the pressure inside the steam drum.', reads: ['Pressure', 'Pressure'] },
  relief_valve: { name: 'relief valve', line: 'It springs open by itself if the pressure climbs past what the drum can safely hold.', reads: ['Steam escaping', 'Relief flow'] },
  steam_line: { name: 'steam line', line: 'It carries the steam out to the plant.', reads: ['Steam leaving', 'Steam'] },
  feed_valve: { name: 'feedwater valve', line: 'It lets in water to replace the steam that leaves.', reads: ['Water coming in', 'Feedwater'] },
  blowdown_valve: { name: 'drain valve', line: 'It drains a little water all the time to carry dissolved salts out.', reads: ['Draining', 'Blowdown'] },
};

export const BOILER_PARTS = definePartNotes<BoilerResult>(
  (id) => NOTES[id],
  // "bar g" is an engineer's shorthand; everyone else reads it as bar.
  (id, r) => Object.fromEntries((getBoilerComponent(id, r)?.live ?? []).map((v) => [v.label, v.value.replace(/ bar g$/, ' bar')])),
);
