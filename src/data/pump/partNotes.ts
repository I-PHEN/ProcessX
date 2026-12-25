import { definePartNotes, type PartNote } from '@/lib/arena/partNotes';
import { getPumpComponentRecord } from '@/lib/pump/knowledge';
import type { PumpResult } from '@/lib/pump/schema';

const NOTES: Record<string, PartNote> = {
  casing: { name: 'pump casing', line: 'It is a spiral that catches the fast water and slows it down, which turns speed into pressure.', reads: ['Pressure leaving', 'dischargeBarG', 'bar'] },
  impeller: { name: 'impeller', line: 'It is the only part that gives the water energy, by flinging it outward as it spins.', reads: ['Spinning at', 'speedRpm', 'rpm'] },
  wear_rings: { name: 'wear rings', line: 'They leave only a hair of a gap, so little water can leak straight back to the inlet.', reads: ['Gap', 'clearanceMm', 'mm'] },
  mech_seal: { name: 'shaft seal', line: 'It presses two polished faces together to keep the water in where the spinning shaft comes out.', reads: ['Pressure behind it', 'sealChamberBarG', 'bar'] },
  bearing_frame: { name: 'bearings', line: 'They hold the spinning shaft steady and take the push of the water on the impeller.', reads: ['Shaking', 'vibrationMmS', 'mm/s'] },
  coupling: { name: 'coupling', line: 'It joins the motor to the pump, and lifts out so the pump can be opened without moving the motor.', reads: ['Power passing through', 'shaftPowerKW', 'kW'] },
  motor: { name: 'motor', line: 'It turns electricity into the spin that drives the pump.', reads: ['Load', 'motorLoadPct', '%'] },
  vfd: { name: 'speed drive', line: 'It sets how fast the motor turns, and slowing the pump wastes far less than squeezing a valve.', reads: ['Power drawn', 'electricalKW', 'kW'] },
  baseplate: { name: 'baseplate', line: 'It keeps the motor and the pump in line, so the shaft runs true.', reads: ['Shaking', 'vibrationMmS', 'mm/s'] },
  t100: { name: 'feed tank', line: 'It feeds the pump, and the depth of water in it helps push liquid into the inlet.', reads: ['Water depth', 'levelM', 'm'] },
  suction_line: { name: 'inlet pipe', line: 'It is short, straight and wide, so the water reaches the pump slowly and evenly.', reads: ['Water speed', 'velocityMs', 'm/s'] },
  discharge_line: { name: 'outlet pipe', line: 'It carries the water away under pressure, up to the reactor.', reads: ['Pressure', 'dischargeBarG', 'bar'] },
  strainer: { name: 'strainer', line: 'It is a basket that catches grit before it can reach the impeller.', reads: ['Blocked', 'strainerBlockedPct', '%'] },
  hv101: { name: 'inlet valve', line: 'It shuts the water off for repairs, and should be fully open whenever the pump runs.', reads: ['Open', 'hv101Pct', '%'] },
  pi101: { name: 'inlet gauge', line: 'It reads the pressure where the water comes in, and if that falls too low the water starts to boil.', reads: ['Pressure', 'suctionBarG', 'bar'] },
  pi102: { name: 'outlet gauge', line: 'It reads the pressure the pump is delivering.', reads: ['Pressure', 'dischargeBarG', 'bar'] },
  check_valve: { name: 'check valve', line: 'It lets water out but never back, so the pump cannot be spun backwards when it stops.', reads: ['Pressure behind it', 'dischargeBarG', 'bar'] },
  fv100: { name: 'flow valve', line: 'It sets the flow by squeezing the pipe, and wastes some of the work the pump has done.', reads: ['Open', 'openingPct', '%'] },
  ft100: { name: 'flow meter', line: 'It measures how much water goes to the reactor.', reads: ['Flow', 'flowM3h', 'm³/h'] },
  p100b: { name: 'spare pump', line: 'It is an identical pump, ready to take over or to help.', reads: ['Water through it', 'flowPerPumpM3h', 'm³/h'] },
};

export const PUMP_PARTS = definePartNotes<PumpResult>(
  (id) => NOTES[id],
  (id, r) => getPumpComponentRecord(id, r)?.liveValues,
);
