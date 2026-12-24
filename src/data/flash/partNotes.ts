import { definePartNotes, type PartNote } from '@/lib/arena/partNotes';
import { getFlashComponentRecord } from '@/lib/flash/knowledge';
import type { FlashResult } from '@/lib/flash/schema';

const NOTES: Record<string, PartNote> = {
  shell: { name: 'flash drum', line: 'It drops the feed into a vacuum, where part of it boils, and keeps the vapour and the liquid apart.', reads: ['Temperature inside', 'tempC', '°C'] },
  skirt: { name: 'support skirt', line: 'It lifts the drum high, so the liquid has some weight behind it when it reaches the pump.', reads: ['Head left at the pump', 'npshaM', 'm'] },
  inlet_device: { name: 'vane inlet', line: 'It splits the rushing feed into thin sheets, so it enters gently instead of blasting the liquid.', reads: ['Feed coming in', 'feedKgH', 'kg/h'] },
  mesh_pad: { name: 'mesh pad', line: 'It is a thick mat of knitted wire that catches the mist the vapour carries up.', reads: ['Mist it catches', 'efficiencyPct', '%'] },
  vortex_breaker: { name: 'vortex breaker', line: 'It stops the liquid from swirling into a funnel, which would drag vapour down into the pump.', reads: ['Liquid level', 'levelPct', '%'] },
  lt105: { name: 'level gauge', line: 'It measures how deep the liquid is, and that reading moves the level valve.', reads: ['Liquid level', 'levelPct', '%'] },
  ti105: { name: 'thermometer', line: 'It shows how cold the drum runs, because boiling part of the feed uses up its heat.', reads: ['Temperature', 'tempC', '°C'] },
  pi105: { name: 'vacuum gauge', line: 'It reads how little pressure is left inside the drum.', reads: ['Pressure', 'pressureBar', 'bar'] },
  pt105: { name: 'pressure sensor', line: 'It tells the vacuum valve what the pressure is, so the valve knows which way to move.', reads: ['Pressure', 'pressureBar', 'bar'] },
  psv105: { name: 'relief valve', line: 'It opens if pressure ever builds up in a drum that should be under vacuum.', reads: ['Pressure', 'pressureBar', 'bar'] },
  pv105: { name: 'vacuum valve', line: 'It decides how hard the vacuum pulls on the drum.', reads: ['Open', 'pv105Pct', '%'] },
  e106: { name: 'vacuum package', line: 'It pulls the vacuum and cools the vapour back into liquid.', reads: ['Vapour arriving', 'vapourKgH', 'kg/h'] },
  fv300: { name: 'let-down valve', line: 'It drops the feed from high pressure to low, so that it can start to boil.', reads: ['Feed coming in', 'feedKgH', 'kg/h'] },
  p101: { name: 'liquid pump', line: 'It takes liquid that is close to boiling and pushes it on to the column.', reads: ['Pumping', 'liquidM3h', 'm³/h'] },
  lv105: { name: 'level valve', line: 'It opens and closes to keep the right depth of liquid in the drum.', reads: ['Open', 'lv105Pct', '%'] },
};

export const FLASH_PARTS = definePartNotes<FlashResult>(
  (id) => NOTES[id],
  (id, r) => getFlashComponentRecord(id, r)?.liveValues,
);
