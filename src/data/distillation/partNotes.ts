import { definePartNotes, type PartNote } from '@/lib/arena/partNotes';
import { getComponentRecord } from '@/lib/distillation/knowledge';
import type { DistillationResult } from '@/lib/distillation/schema';

const NOTES: Record<string, PartNote> = {
  tower_shell: { name: 'column', line: 'It is a tall vessel where hot vapour climbs, liquid falls, and the two meet on every tray.', reads: ['How close to flooding', 'maxFloodPct', '%'] },
  feed_pump: { name: 'feed pump', line: 'It pushes the feed up past the pressure in the column.', reads: ['Pressure made', 'dischargePressureBar', 'bar'] },
  pi_102: { name: 'pump gauge', line: 'It reads the pressure the feed pump is making.', reads: ['Pressure', 'dischargePressureBar', 'bar'] },
  feed_preheater: { name: 'feed heater', line: 'It warms the feed, so it does not chill the column when it goes in.', reads: ['Feed temperature', 'feedTempC', '°C'] },
  ti_101: { name: 'feed thermometer', line: 'It reads how hot the feed is just before it goes in.', reads: ['Temperature', 'feedTempC', '°C'] },
  feed_valve: { name: 'feed valve', line: 'It sets how much feed goes into the column.', reads: ['Feed flow', 'feedFlowKmolH', 'kmol/h'] },
  feed_nozzle: { name: 'feed inlet', line: 'It brings the mixture in part-way up, with trays above it to clean the vapour and trays below to strip the liquid.', reads: ['Goes in at tray', 'feedStage'] },
  pi_101: { name: 'top gauge', line: 'It reads the pressure at the top of the column.', reads: ['Pressure', 'topPressureBar', 'bar'] },
  condenser: { name: 'condenser', line: 'It cools the vapour from the top until it turns back into liquid.', reads: ['Heat taken out', 'condenserDutyMW', 'MW'] },
  cw_valve_in: { name: 'cooling water inlet', line: 'It lets cold water into the condenser.', reads: ['Heat the water takes', 'condenserDutyMW', 'MW'] },
  cw_valve_out: { name: 'cooling water outlet', line: 'It lets the warmed water out of the condenser.', reads: ['Heat the water takes', 'condenserDutyMW', 'MW'] },
  reflux_drum: { name: 'reflux drum', line: 'It collects the liquid from the condenser, and sends part of it on as product and the rest back down the column.', reads: ['Sent back for each part kept', 'refluxRatio'] },
  lg_101: { name: 'drum level glass', line: 'It lets you see the liquid waiting in the reflux drum.', reads: ['Sent back down', 'refluxKmolH', 'kmol/h'] },
  reflux_pump: { name: 'reflux pump', line: 'It lifts liquid from the drum back to the top tray.', reads: ['Sent back', 'refluxKmolH', 'kmol/h'] },
  reflux_valve: { name: 'reflux valve', line: 'It sets how much liquid goes back down, and more of it usually means a purer product.', reads: ['Sent back for each part kept', 'refluxRatio'] },
  distillate_valve: { name: 'product valve', line: 'It sets how much top product leaves.', reads: ['Benzene in the product', 'distillateBenzenePct', '%'] },
  fi_101: { name: 'product flow meter', line: 'It measures how much top product is leaving.', reads: ['Flow', 'distillateKmolH', 'kmol/h'] },
  reboiler: { name: 'reboiler', line: 'It boils the liquid at the bottom, and that vapour drives the whole column.', reads: ['Temperature', 'reboilerTempC', '°C'] },
  steam_valve: { name: 'steam valve', line: 'It sets how much steam heats the reboiler.', reads: ['Heat put in', 'reboilerDutyMW', 'MW'] },
  lg_102: { name: 'reboiler level glass', line: 'It shows whether the heating tubes are still covered with liquid.', reads: ['Liquid temperature', 'reboilerTempC', '°C'] },
  bottoms_valve: { name: 'bottoms valve', line: 'It sets how much heavy liquid leaves at the bottom.', reads: ['Benzene lost in it', 'bottomsBenzenePct', '%'] },
  fi_102: { name: 'bottoms flow meter', line: 'It measures how much liquid leaves at the bottom.', reads: ['Flow', 'bottomsKmolH', 'kmol/h'] },
};

function noteOf(id: string): PartNote | undefined {
  const tray = /^tray_(\d+)$/.exec(id);
  if (!tray) return NOTES[id];
  return {
    name: `tray ${Number(tray[1])}`,
    line: 'It makes rising vapour bubble through falling liquid, and the vapour leaves a little richer in benzene.',
    reads: ['Temperature here', 'tempC', '°C'],
  };
}

export const DISTILLATION_PARTS = definePartNotes<DistillationResult>(noteOf, (id, r) => getComponentRecord(id, r)?.liveValues);
