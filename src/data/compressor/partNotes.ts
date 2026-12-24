import { definePartNotes, type PartNote } from '@/lib/arena/partNotes';
import { getCompressorComponent } from '@/lib/compressor/knowledge';
import type { CompressorResult } from '@/lib/compressor/schema';

const NOTES: Record<string, PartNote> = {
  casing: { name: 'compressor casing', line: 'It is the thick steel barrel that holds the pressure in.', reads: ['Room before surge', 'Room before surge'] },
  impellers: { name: 'wheels', line: 'They fling the gas outwards, three times over, and that throw is where all the pressure comes from.', reads: ['Dirt caked on them', 'Dirt'] },
  shaft: { name: 'shaft', line: 'It carries the three wheels and spins them all together.', reads: ['Turning at', 'Speed'] },
  diffusers: { name: 'diffusers', line: 'They are quiet passages where fast gas slows down, and its speed turns into pressure.', reads: ['Pressure in to pressure out', 'Times squeezed'] },
  volute: { name: 'volute', line: 'It is a snail-shaped passage that gathers the gas from the last wheel and leads it out.', reads: ['Gas leaving at', 'Leaves at'] },
  seals: { name: 'shaft seals', line: 'They stop gas from leaking out along the spinning shaft.', reads: ['Pressure they hold at the inlet', 'Inlet pressure'] },
  bearings: { name: 'bearings', line: 'They carry the shaft on a film of oil, and a ring at the end stops the gas from pushing it sideways.', reads: ['Slammed by the gas', 'Slams'] },
  motor: { name: 'motor', line: 'It turns electricity into the spin that drives everything here.', reads: ['Working at', 'Load'] },
  gearbox: { name: 'gearbox', line: 'It speeds the motor up, because no big motor turns as fast as these wheels need.', reads: ['Power passing through', 'Shaft power'] },
  strainer: { name: 'strainer', line: 'It is a steel basket that catches rust and grit before they reach the wheels.', reads: ['Pressure lost in it', 'Lost'] },
  flow_meter: { name: 'flow meter', line: 'It measures the gas going into the wheels.', reads: ['Going in', 'Flow'] },
  gas_analyser: { name: 'gas analyser', line: 'It tells you what is in the gas, and so how heavy it is.', reads: ['Weight of the gas next to air', 'Weight'] },
  pressure_gauge: { name: 'pressure gauge', line: 'It shows the pressure the wheels are making.', reads: ['Pressure', 'Pressure'] },
  cooler: { name: 'gas cooler', line: 'It takes the heat of squeezing back out before the gas goes on.', reads: ['Heat taken out', 'Heat'] },
  check_valve: { name: 'check valve', line: 'It swings shut if the pipeline tries to push gas back in.', reads: ['Reaching the pipeline', 'Delivered'] },
  discharge_valve: { name: 'outlet valve', line: 'It sets how easily the gas gets out into the pipeline.', reads: ['Open', 'Open'] },
  recycle_valve: { name: 'recycle valve', line: 'It sends gas back to the start when the wheels would otherwise run short.', reads: ['Open', 'Open'] },
};

export const COMPRESSOR_PARTS = definePartNotes<CompressorResult>(
  (id) => NOTES[id],
  (id, r) => Object.fromEntries((getCompressorComponent(id, r)?.live ?? []).map((v) => [v.label, v.value])),
);
