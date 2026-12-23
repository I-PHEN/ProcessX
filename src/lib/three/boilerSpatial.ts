/** Callout anchors and camera framing for every selectable part of B-101, from the model's own layout. */
import {
  BLOWDOWN_VALVE, BURNER, CASING, FAN, FEED_VALVE, FURNACE, GAUGE, GLASS, MUD_DRUM, RELIEF, STACK, STEAM_DRUM, STEAM_LINE, TEARDOWN,
} from '@/lib/boiler/layout';
import { computeTeardownFactors, type SpatialTarget } from './spatialRegistry';

export function buildBoilerSpatialTargets(opts: { explode?: number } = {}): SpatialTarget[] {
  const { u1, u2, u3 } = computeTeardownFactors(opts.explode ?? 0);
  const casingZ = TEARDOWN.casingZ * u1;
  const tubesZ = TEARDOWN.tubesZ * u2;
  const drumY = TEARDOWN.drumY * u3;
  const burnerX = TEARDOWN.burnerX * u3;
  type P3 = [number, number, number];
  const t = (
    id: string, tag: string, title: string,
    category: SpatialTarget['category'], subsystem: SpatialTarget['subsystem'],
    anchor: P3, boundsSize: P3, viewNormal: P3, aliases: string[], extra: Partial<SpatialTarget> = {},
  ): SpatialTarget => ({
    id, tag, title, category, subsystem, anchor, boundsSize, viewNormal,
    focusPadding: 1.6, fov: 38, calloutOffset: [0.3, 0.35, 0.2], aliases, ...extra,
  });
  const { y: sy, z: sz, r: sr } = STEAM_DRUM;
  return [
    t('steam_drum', 'Steam drum', 'Steam Drum', 'vessel', 'vessel', [0.2, sy + drumY, sz + sr], [4, 1.1, 1.1], [-0.25, 0.35, 0.9],
      ['steam drum', 'drum', 'top drum', 'upper drum', 'boiler', 'b-101'], { focusPadding: 1.2, isPrimaryTag: true }),
    t('separators', 'Separators', 'Steam Separators', 'internal', 'internals', [0.2, sy + 0.34 + drumY, sz + 0.1], [3, 0.3, 0.6], [-0.2, 0.4, 0.89],
      ['separator', 'separators', 'dryer', 'chevron', 'drum internals'], { focusPadding: 1.3 }),
    t('mud_drum', 'Mud drum', 'Mud Drum', 'vessel', 'vessel', [0.2, MUD_DRUM.y, MUD_DRUM.z + MUD_DRUM.r], [4, 0.8, 0.8], [-0.25, 0.25, 0.94],
      ['mud drum', 'lower drum', 'bottom drum', 'water drum'], { focusPadding: 1.2, isPrimaryTag: true }),
    t('furnace_tubes', 'Tube wall', 'Furnace Tubes', 'internal', 'internals', [0.2, (FURNACE.y0 + FURNACE.y1) / 2 + 0.6, FURNACE.z1 + tubesZ], [3.8, 2.2, 1.5], [-0.3, 0.2, 0.93],
      ['furnace tubes', 'tube wall', 'water wall', 'wall tubes', 'tubes', 'd tubes', 'scale'], { focusPadding: 1.15, isPrimaryTag: true }),
    t('generating_bank', 'Bank', 'Generating Bank', 'internal', 'internals', [0.7, 1.9, -0.45], [3.6, 1.6, 0.7], [-0.2, 0.2, 0.96],
      ['generating bank', 'bank', 'convection bank', 'boiler bank', 'risers', 'downcomers']),
    t('burner', 'BR-110', 'Gas Burner', 'vessel', 'feed', [BURNER[0] - 0.35 + burnerX, BURNER[1], BURNER[2]], [0.9, 1, 1], [-0.75, 0.25, 0.6],
      ['burner', 'br-110', 'flame', 'fire', 'windbox', 'gas'], { focusPadding: 2, isPrimaryTag: true }),
    t('fan', 'FD-110', 'Forced-draught Fan', 'vessel', 'feed', [FAN[0], FAN[1], FAN[2]], [1, 1, 0.8], [-0.5, 0.3, 0.8],
      ['fan', 'fd-110', 'air fan', 'blower', 'combustion air'], { focusPadding: 1.9 }),
    t('stack', 'Stack', 'Flue Stack', 'vessel', 'vapour', [STACK.x, 4.4, STACK.z], [0.6, 2.6, 0.6], [-0.4, 0.15, 0.9],
      ['stack', 'chimney', 'flue', 'flue gas', 'exhaust']),
    t('casing', 'Casing', 'Insulated Casing', 'vessel', 'supports', [CASING.x - 0.5, 2.3, CASING.z1 + casingZ], [4, 2.7, 0.2], [0.2, 0.25, 0.95],
      ['casing', 'insulation', 'cladding', 'panel'], { focusPadding: 1.2 }),
    t('gauge_glass', 'LG-110', 'Gauge Glass & Low-water Cutout', 'valve_instrument', 'instrumentation', [GLASS[0], GLASS[1] + drumY, GLASS[2]], [0.2, 0.8, 0.2], [-0.7, 0.15, 0.7],
      ['gauge glass', 'lg-110', 'level', 'water level', 'sight glass', 'low-water cutout', 'low water trip'], { focusPadding: 2.2, isPrimaryTag: true }),
    t('pressure_gauge', 'PI-110', 'Drum Pressure Gauge', 'valve_instrument', 'instrumentation', [GAUGE[0], GAUGE[1] + drumY, GAUGE[2]], [0.2, 0.2, 0.2], [-0.2, 0.2, 0.96],
      ['pressure gauge', 'pi-110', 'drum pressure', 'gauge'], { focusPadding: 3, isPrimaryTag: true }),
    t('relief_valve', 'PSV-110', 'Relief Valve', 'valve_instrument', 'vapour', [RELIEF[0], RELIEF[1] + 0.15 + drumY, RELIEF[2]], [0.4, 0.8, 0.4], [-0.1, 0.35, 0.93],
      ['relief valve', 'psv-110', 'safety valve', 'psv', 'pop valve'], { focusPadding: 2, isPrimaryTag: true }),
    t('steam_line', 'Steam', 'Main Steam Line', 'valve_instrument', 'vapour', [2.0, STEAM_LINE[1][1], STEAM_LINE[1][2]], [2.4, 0.6, 0.4], [0.2, 0.3, 0.93],
      ['steam line', 'steam outlet', 'main steam', 'header'], { isPrimaryTag: true }),
    t('feed_valve', 'FV-110', 'Feedwater Valve', 'valve_instrument', 'feed', [FEED_VALVE[0], FEED_VALVE[1], FEED_VALVE[2]], [0.4, 0.7, 0.4], [0.4, 0.25, 0.88],
      ['feedwater', 'feed valve', 'fv-110', 'feed water', 'feed pump'], { focusPadding: 2, isPrimaryTag: true }),
    t('blowdown_valve', 'BD-110', 'Blowdown Valve', 'valve_instrument', 'liquid', [BLOWDOWN_VALVE[0], BLOWDOWN_VALVE[1], BLOWDOWN_VALVE[2]], [0.3, 0.5, 0.3], [0.5, 0.3, 0.81],
      ['blowdown', 'blowdown valve', 'bd-110', 'drain', 'solids'], { focusPadding: 2.2, isPrimaryTag: true }),
  ];
}
