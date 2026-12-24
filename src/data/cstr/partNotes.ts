import { definePartNotes, type PartNote } from '@/lib/arena/partNotes';
import { getCstrComponentRecord } from '@/lib/cstr/knowledge';
import type { CstrResult } from '@/lib/cstr/schema';

const NOTES: Record<string, PartNote> = {
  vessel_shell: { name: 'reactor vessel', line: 'It holds the liquid while it reacts, and the reaction gives off a lot of heat.', reads: ['Temperature inside', 'tempC', '°C'] },
  cooling_jacket: { name: 'cooling jacket', line: 'It wraps the reactor in cold water to carry the heat away.', reads: ['Heat carried away', 'qJacketKW', 'kW'] },
  spiral_baffle: { name: 'jacket spiral', line: 'It makes the cooling water wind around the reactor instead of taking a short cut.', reads: ['Water speed', 'jacketVelMs', 'm/s'] },
  agitator_drive: { name: 'stirrer motor', line: 'It turns the stirrer, through a gearbox.', reads: ['Stirring at', 'rpm', 'rpm'] },
  gearbox: { name: 'gearbox', line: 'It trades the speed of the motor for the strength to stir a heavy tank.', reads: ['Shaft speed', 'rpm', 'rpm'] },
  mechanical_seal: { name: 'shaft seal', line: 'It lets the shaft spin inside the reactor without letting vapour out.', reads: ['Pressure behind it', 'vesselPBar', 'bar'] },
  seal_pot: { name: 'seal pot', line: 'It keeps clean liquid pressed into the shaft seal to guard against leaks.', reads: ['Seal pressure', 'barrierPBar', 'bar'] },
  impellers: { name: 'stirrer', line: 'It keeps the whole tank mixed, and if it stops, hot spots build up.', reads: ['Stirring at', 'rpm', 'rpm'] },
  wall_baffles: { name: 'wall baffles', line: 'They stop the liquid from just spinning round with the stirrer, so it really mixes.', reads: ['Well mixed', 'effectiveMixPct', '%'] },
  manway: { name: 'manway', line: 'It is the hatch people open to look or climb inside when the reactor is empty.', reads: ['Pressure behind it', 'pressureBar', 'bar'] },
  feed_diptube: { name: 'feed pipe', line: 'It delivers fresh feed right beside the stirrer, where it mixes fastest.', reads: ['Feed coming in', 'feedLps', 'L/s'] },
  feed_valve: { name: 'feed valve', line: 'It sets how fast fresh feed comes in.', reads: ['Open', 'fv100Pct', '%'] },
  psv_relief: { name: 'relief valve', line: 'It opens by itself if the pressure gets dangerous, to save the reactor.', reads: ['Open', 'psvLiftPct', '%'] },
  n2_blanket: { name: 'nitrogen supply', line: 'It keeps nitrogen above the liquid, so the flammable vapour never meets air.', reads: ['Pressure above the liquid', 'vesselPBar', 'bar'] },
  thermowell: { name: 'temperature probe', line: 'It sits in the liquid and tells the controller how hot it is, a few seconds late.', reads: ['It reads', 'measuredTempC', '°C'] },
  pressure_gauge: { name: 'pressure gauge', line: 'It reads the pressure above the liquid.', reads: ['Pressure', 'vesselPBar', 'bar'] },
  level_glass: { name: 'level glass', line: 'It shows how full the reactor is.', reads: ['Filled', 'fillPct', '%'] },
  coolant_valve: { name: 'cooling water valve', line: 'It sets how much cold water runs through the jacket.', reads: ['Open', 'tv100Pct', '%'] },
  bottom_valve: { name: 'bottom valve', line: 'It lets the finished liquid out at the very bottom of the tank.', reads: ['Flowing out', 'flowLps', 'L/s'] },
  product_pump: { name: 'product pump', line: 'It sends what the reactor made on to the next machine.', reads: ['Pumping', 'flowLps', 'L/s'] },
  platform: { name: 'platform', line: 'It lets operators reach the top of the reactor safely.', reads: ['Reactor temperature', 'tempC', '°C'] },
};

export const CSTR_PARTS = definePartNotes<CstrResult>(
  (id) => NOTES[id],
  (id, r) => getCstrComponentRecord(id, r)?.liveValues,
);
