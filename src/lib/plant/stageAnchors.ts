/**
 * Where things are in the connected plant, for labels, highlights and particle tracks. Part
 * anchors come from the same spatial registries the labs use, moved into plant coordinates by
 * PLANT_UNIT_PLACEMENT, which PlantBay also places its models from.
 */
import { V102_PLANT_ORIGIN } from '@/lib/flash/layout';
import { buildFlashSpatialTargets } from '@/lib/three/flashSpatial';
import {
  buildCstrSpatialTargets,
  buildDistillationSpatialTargets,
  buildHeatExchangerSpatialTargets,
  type SpatialTarget,
} from '@/lib/three/spatialRegistry';
import { E100_LIFT } from './piping';
import { BASELINE_PLANT_INPUT, type PlantFocusId } from './schema';

type V3 = [number, number, number];

export type PlantStageUnit = 'r100' | 'e100' | 't101' | 'v102';

/** A unit ("r100", anchored above its shell) or one of its parts ("r100:cooling_jacket"). */
export type PlantPartId = PlantStageUnit | `${PlantStageUnit}:${string}`;

export const PLANT_UNIT_PLACEMENT: Record<PlantStageUnit, { position: V3; yaw: number }> = {
  r100: { position: [-5.4, 0, 0], yaw: 0 },
  e100: { position: [-0.5, E100_LIFT, 0], yaw: -Math.PI / 2 },
  t101: { position: [4.8, 0, 0], yaw: 0 },
  v102: { position: [V102_PLANT_ORIGIN[0], V102_PLANT_ORIGIN[1], V102_PLANT_ORIGIN[2]], yaw: 0 },
};

/** PlantBay passes highlightedPartId only to these models (V-102 here is a neighbour drum). */
export const HIGHLIGHTABLE_UNITS = ['r100', 'e100', 't101'] as const;

const SHELL_PART: Record<PlantStageUnit, string> = {
  r100: 'vessel_shell',
  e100: 'shell',
  t101: 'tower_shell',
  v102: 'shell',
};

/** V-102's drum and internals sit the same in its lab and in the plant; its lab pipework does not. */
const V102_PLANT_PARTS = new Set(['shell', 'inlet_device', 'mesh_pad', 'vortex_breaker']);

export interface PlantPartAnchor {
  id: string;
  unit: PlantStageUnit;
  position: V3;
  size: V3;
}

/** A point in a unit's own frame, in plant coordinates (yaw about +y, as three.js rotates). */
export function toPlantFrame(unit: PlantStageUnit, local: readonly [number, number, number]): V3 {
  const { position, yaw } = PLANT_UNIT_PLACEMENT[unit];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const [x, y, z] = local;
  return [position[0] + c * x + s * z, position[1] + y, position[2] - s * x + c * z];
}

function unitTargets(): Record<PlantStageUnit, SpatialTarget[]> {
  const col = BASELINE_PLANT_INPUT.t101;
  const hx = BASELINE_PLANT_INPUT.e100;
  return {
    r100: buildCstrSpatialTargets(),
    e100: buildHeatExchangerSpatialTargets({ baffleCount: hx.baffleCount, tubePasses: hx.tubePasses }),
    t101: buildDistillationSpatialTargets({ stages: col.stages, feedStage: col.feedStage }),
    v102: buildFlashSpatialTargets().filter((t) => V102_PLANT_PARTS.has(t.id)),
  };
}

let cache: Map<string, PlantPartAnchor> | null = null;

export function plantStageParts(): ReadonlyMap<string, PlantPartAnchor> {
  if (cache) return cache;
  const map = new Map<string, PlantPartAnchor>();
  for (const [unit, targets] of Object.entries(unitTargets()) as Array<[PlantStageUnit, SpatialTarget[]]>) {
    for (const t of targets) {
      const id = `${unit}:${t.id}`;
      map.set(id, { id, unit, position: toPlantFrame(unit, t.anchor), size: [...t.boundsSize] as V3 });
    }
    const shell = targets.find((t) => t.id === SHELL_PART[unit]);
    if (!shell) throw new Error(`${unit} has no ${SHELL_PART[unit]} in its spatial registry`);
    const above: V3 = [shell.anchor[0], shell.anchor[1] + shell.boundsSize[1] / 2 + 0.2, shell.anchor[2]];
    map.set(unit, { id: unit, unit, position: toPlantFrame(unit, above), size: [...shell.boundsSize] as V3 });
  }
  cache = map;
  return map;
}

export function isPlantPartId(id: string): id is PlantPartId {
  return plantStageParts().has(id);
}

export function plantPartAnchor(id: string): PlantPartAnchor | null {
  return plantStageParts().get(id) ?? null;
}

/** The model-local part id to glow, only while its unit is the one in focus. */
export function plantHighlightFor(partId: string | null, focused: PlantFocusId): string | null {
  if (!partId) return null;
  const [unit, local] = partId.split(':');
  if (!local || unit !== focused) return null;
  return (HIGHLIGHTABLE_UNITS as readonly string[]).includes(unit) ? local : null;
}
