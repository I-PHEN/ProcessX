import { definePartNotes, type PartNote } from '@/lib/arena/partNotes';
import { getDecanterComponentRecord } from '@/lib/decanter/knowledge';
import type { DecanterResult } from '@/lib/decanter/schema';

const NOTES: Record<string, PartNote> = {
  shell: { name: 'decanter tank', line: 'It keeps the liquid calm long enough for biodiesel to rise and glycerol to sink.', reads: ['Time to settle', 'Time to settle'] },
  saddles: { name: 'support legs', line: 'They hold the tank level, so both liquids lie flat along its whole length.', reads: ['Glycerol level', 'Interface'] },
  inlet_diverter: { name: 'inlet diverter', line: 'It stops the feed from shooting in like a hose and stirring up the layers.', reads: ['Feed coming in', 'Feed'] },
  plate_pack: { name: 'plate pack', line: 'It gives every falling drop a floor close by, so even fine drops land before the liquid leaves.', reads: ['Blocked', 'Channels blocked'] },
  emulsion_band: { name: 'cloudy band', line: 'It is where the two liquids meet, and drops that have landed but not yet merged pile up here.', reads: ['Thickness', 'Emulsion band'] },
  weir: { name: 'weir', line: 'It is a wall that only the top of the light layer can climb over.', reads: ['Glycerol in the biodiesel', 'Glycerol in biodiesel'] },
  biodiesel_outlet: { name: 'biodiesel outlet', line: 'It catches the biodiesel that comes over the weir and sends it on.', reads: ['Biodiesel leaving', 'Biodiesel out'] },
  glycerol_outlet: { name: 'glycerol outlet', line: 'It draws glycerol from the floor, and its crossed plates stop a whirlpool from pulling biodiesel down too.', reads: ['Glycerol leaving', 'Glycerol out'] },
  lv101: { name: 'glycerol valve', line: 'It opens and closes to keep the line between the two liquids where it belongs.', reads: ['Open', 'LV-101 opening'] },
  lt101: { name: 'level gauge', line: 'It shows where the glycerol ends and the biodiesel begins.', reads: ['Glycerol level', 'Interface'] },
  ti101: { name: 'thermometer', line: 'It watches the feed, because drops fall faster through warm, thin liquid.', reads: ['Temperature', 'Temperature'] },
  vent: { name: 'vent', line: 'It keeps nitrogen, not air, above liquid that gives off methanol vapour.', reads: ['Gas space above the liquid', 'Gas space above'] },
};

export const DECANTER_PARTS = definePartNotes<DecanterResult>(
  (id) => NOTES[id],
  (id, r) => getDecanterComponentRecord(id, r)?.liveValues,
);
