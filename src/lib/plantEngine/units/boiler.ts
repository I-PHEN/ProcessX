/**
 * B-101 from the boiler lab, standing in a plant: it turns whatever feedwater arrives into saturated steam and
 * blowdown. Water and steam go in and out as streams of the shared fluid; the fire's heat enters as one figure,
 * because the fuel, air and flue gas are not in the fluid library yet. Pure TypeScript.
 */
import { BASELINE_BOILER_INPUT, BOILER_INPUT_LIMITS, type BoilerInput, type BoilerResult } from '@/lib/boiler/schema';
import { solveBoiler } from '@/lib/boiler/solver';
import { getFluid } from '@/lib/fluids/registry';
import { massKgH, scaled, streamOf } from '../stream';
import { type UnitModel, UnitRefusal } from '../unit';

const ATM = 1.01325;
/** The lab settles its steam flow by halving; this is as close as it gets. */
const SAME_FLOW = 1e-6;

export type BoilerControls = Omit<BoilerInput, 'steamDemandKgH' | 'feedwaterTempC'>;

function withoutWater({ steamDemandKgH: _s, feedwaterTempC: _t, ...rest }: BoilerInput): BoilerControls {
  return rest;
}

export const BOILER_B101: UnitModel<BoilerControls, BoilerResult> = {
  slug: 'boiler',
  name: 'B-101 water-tube boiler',
  fluids: ['water'],
  ports: [
    { id: 'feedwater_in', label: 'Feedwater', kind: 'material', direction: 'in', nominalUnit: 'kg/h' },
    { id: 'steam_out', label: 'Main steam', kind: 'material', direction: 'out', nominalUnit: 'kg/h' },
    { id: 'blowdown_out', label: 'Blowdown', kind: 'material', direction: 'out', nominalUnit: 'kg/h' },
    { id: 'fire_heat', label: 'Heat into the water', kind: 'thermal', direction: 'in', nominalUnit: 'kW' },
  ],
  baseline: withoutWater(BASELINE_BOILER_INPUT),
  solve({ in: { feedwater_in: w }, controls }) {
    const feedKgH = massKgH(w);
    const steamKgH = feedKgH * (1 - controls.blowdownPct / 100);
    const [low, high] = BOILER_INPUT_LIMITS.steamDemandKgH;
    const [cold, hot] = BOILER_INPUT_LIMITS.feedwaterTempC;
    if (!(steamKgH >= low && steamKgH <= high)) throw new UnitRefusal(`it makes ${low} to ${high} kg/h of steam, and ${steamKgH.toFixed(0)} kg/h is asked of it.`);
    if (!(w.tempC >= cold && w.tempC <= hot)) throw new UnitRefusal(`its feedwater must be ${cold} to ${hot} °C, not ${w.tempC.toFixed(1)} °C.`);
    const r = solveBoiler({ ...controls, steamDemandKgH: steamKgH, feedwaterTempC: w.tempC });
    if (r.trip) throw new UnitRefusal(`it has tripped (${r.trip.replaceAll('_', ' ')}), so no steam leaves.`);
    if (!(Math.abs(r.feedKgH / feedKgH - 1) < SAME_FLOW)) throw new UnitRefusal(`it can only boil ${r.feedKgH.toFixed(0)} of the ${feedKgH.toFixed(0)} kg/h it is sent. The rest would fill the drum.`);
    if (r.reliefKgH > 0) throw new UnitRefusal(`its relief valve is blowing ${r.reliefKgH.toFixed(0)} kg/h to the sky.`);
    const drumBar = r.pressureBarG + ATM;
    if (w.pressureBar < drumBar) throw new UnitRefusal(`feedwater at ${w.pressureBar.toFixed(1)} bar cannot enter a drum at ${drumBar.toFixed(1)} bar.`);

    const water = getFluid(w.fluid);
    const down = scaled(w.kmolH, controls.blowdownPct / 100);
    const up = Object.fromEntries(Object.keys(down).map((id) => [id, w.kmolH[id] - down[id]]));
    const steam = streamOf(w.fluid, up, water.atBoiling!(up, drumBar, 1 - r.moisturePct / 100));
    const blowdown = streamOf(w.fluid, down, water.atBoiling!(w.kmolH, drumBar, 0));
    return {
      out: { steam_out: steam, blowdown_out: blowdown },
      energyKW: { fire_heat: steam.enthalpyKW + blowdown.enthalpyKW - w.enthalpyKW },
      warnings: r.warnings,
      result: r,
    };
  },
};
