import { definePartNotes, type PartNote } from '@/lib/arena/partNotes';
import { getHxComponentRecord } from '@/lib/heatExchanger/knowledge';
import type { HeatExchangerResult } from '@/lib/heatExchanger/schema';

const NOTES: Record<string, PartNote> = {
  shell: { name: 'shell', line: 'It is the outer barrel that holds the hot toluene around the tubes.', reads: ['Toluene leaves at', 'tHotOutC', '°C'] },
  bundle: { name: 'tube bundle', line: 'It is a stack of thin copper tubes, with cold water inside and hot toluene outside.', reads: ['Tubes working', 'activeTubes'] },
  baffles: { name: 'baffles', line: 'They make the toluene zigzag across the tubes instead of running straight past.', reads: ['Slipping past them', 'bypassPct', '%'] },
  bonnet: { name: 'front head', line: 'It is the cap that spreads the cooling water across the tubes.', reads: ['Trips the water makes', 'tubePasses'] },
  rear_head: { name: 'rear head', line: 'It closes the far end, and is free to slide as the tubes grow with heat.', reads: ['Trips the water makes', 'tubePasses'] },
  tubesheet_front: { name: 'front tube plate', line: 'It is a drilled plate that holds the tubes and keeps the toluene and the water apart.', reads: ['Tubes working', 'activeTubes'] },
  tubesheet_rear: { name: 'rear tube plate', line: 'It holds the far ends of the tubes, and is small enough to slide out through the shell.', reads: ['Tubes working', 'activeTubes'] },
  bolts: { name: 'bolts', line: 'They squeeze the gasket between the head and the shell, so nothing leaks.', reads: ['Pressure they hold in', 'shellPressureBar', 'bar'] },
  saddles: { name: 'support legs', line: 'They carry the exchanger and let it slide a little as it grows with heat.', reads: ['Heat moved above them', 'dutyMW', 'MW'] },
  shell_inlet: { name: 'hot inlet', line: 'It is where the hot toluene comes in, onto a plate that protects the tubes.', reads: ['Toluene arrives at', 'tHotInC', '°C'] },
  shell_outlet: { name: 'cooled outlet', line: 'It is where the toluene leaves, after giving up its heat.', reads: ['Toluene leaves at', 'tHotOutC', '°C'] },
  tube_inlet: { name: 'water inlet', line: 'It is where cold water enters the tubes.', reads: ['Water arrives at', 'tColdInC', '°C'] },
  tube_outlet: { name: 'water outlet', line: 'It is where the water leaves, carrying the heat of the toluene.', reads: ['Water leaves at', 'tColdOutC', '°C'] },
  ti_201: { name: 'outlet thermometer', line: 'It reads how cool the toluene is when it leaves.', reads: ['Temperature', 'tHotOutC', '°C'] },
  pi_201: { name: 'pressure drop gauge', line: 'It shows how hard the toluene has to push to get through.', reads: ['Pressure lost', 'shellDpKPa', 'kPa'] },
};

export const HX_PARTS = definePartNotes<HeatExchangerResult>(
  (id) => NOTES[id],
  (id, r) => getHxComponentRecord(id, r)?.liveValues,
);
