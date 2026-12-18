/**
 * The plant's chemical tracks: its pipes (S-1, S-2, S-3 with its riser, S-6, S-7) and paths
 * inside R-100, V-102 and T-101. Each track takes its mix from the solved streams, so the
 * particles change when the plant does: PO turns into PG along R-100, and PO-rich vapour leaves
 * the top of V-102.
 */
import {
  allocateParticles,
  normaliseMix,
  polylineLength,
  type ChemicalMix,
  type ChemicalTrack,
} from '@/lib/three/chemicalParticles';
import { S1_POINTS, S2_POINTS, S3_POINTS, S3_RISER_POINTS, S6_PLANT_SPEC, S7_POINTS } from './piping';
import { PLANT_MW, type PlantResult, type PlantStream } from './schema';
import { plantPartAnchor } from './stageAnchors';

export const PLANT_CHEMICAL_TRACKS = [
  's1',
  's2',
  's3',
  's6',
  's7',
  'r100',
  'v102_vapour',
  'v102_liquid',
  't101_top',
  't101_bottom',
] as const;
export type PlantChemicalTrackId = (typeof PLANT_CHEMICAL_TRACKS)[number];

export function isPlantChemicalTrack(id: string): id is PlantChemicalTrackId {
  return (PLANT_CHEMICAL_TRACKS as readonly string[]).includes(id);
}

type V3 = [number, number, number];
type StreamKey = keyof PlantResult['streams'];

interface TrackGeometry {
  points: V3[];
  spread: number;
  speed: number;
  from: StreamKey;
  to: StreamKey;
}

function anchorOf(id: string): { position: V3; size: V3 } {
  const a = plantPartAnchor(id);
  if (!a) throw new Error(`no plant anchor ${id}`);
  return a;
}

/** A downward helix inside R-100: the feed comes in at the top and leaves reacted at the bottom. */
function r100Helix(): V3[] {
  const { position: [cx, cy, cz], size } = anchorOf('r100:vessel_shell');
  const radius = size[0] * 0.28;
  const top = cy + size[1] * 0.32;
  const bottom = cy - size[1] * 0.32;
  const steps = 48;
  const pts: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const a = f * Math.PI * 2 * 3;
    pts.push([cx + Math.cos(a) * radius, top + (bottom - top) * f, cz + Math.sin(a) * radius]);
  }
  return pts;
}

function geometry(id: PlantChemicalTrackId): TrackGeometry {
  switch (id) {
    case 's1':
      return { points: S1_POINTS.map((p) => [...p] as V3), spread: 0.02, speed: 0.12, from: 's1', to: 's1' };
    case 's2':
      return { points: S2_POINTS.map((p) => [...p] as V3), spread: 0.02, speed: 0.12, from: 's2', to: 's2' };
    case 's3':
      return {
        points: [...S3_POINTS, ...S3_RISER_POINTS.slice(1)].map((p) => [...p] as V3),
        spread: 0.02,
        speed: 0.12,
        from: 's3',
        to: 's3',
      };
    case 's6':
      return { points: S6_PLANT_SPEC.points.map((p) => [...p] as V3), spread: 0.05, speed: 0.25, from: 's6', to: 's6' };
    case 's7':
      return { points: S7_POINTS.map((p) => [...p] as V3), spread: 0.02, speed: 0.1, from: 's7', to: 's7' };
    case 'r100':
      return { points: r100Helix(), spread: 0.08, speed: 0.06, from: 's1', to: 's2' };
    case 'v102_vapour': {
      const inlet = anchorOf('v102:inlet_device').position;
      const shell = anchorOf('v102:shell');
      const topY = shell.position[1] + shell.size[1] / 2 - 0.15;
      return { points: [inlet, [shell.position[0], topY, shell.position[2]]], spread: 0.3, speed: 0.3, from: 's3', to: 's6' };
    }
    case 'v102_liquid': {
      const inlet = anchorOf('v102:inlet_device').position;
      const shell = anchorOf('v102:shell');
      const bottomY = shell.position[1] - shell.size[1] / 2 + 0.2;
      return { points: [inlet, [shell.position[0], bottomY, shell.position[2]]], spread: 0.3, speed: 0.08, from: 's3', to: 's7' };
    }
    case 't101_top':
    case 't101_bottom': {
      const tower = anchorOf('t101:tower_shell');
      const feedY = anchorOf('t101:feed_nozzle').position[1];
      const [x, , z] = tower.position;
      const endY =
        id === 't101_top'
          ? tower.position[1] + tower.size[1] / 2 - 0.25
          : tower.position[1] - tower.size[1] / 2 + 0.25;
      return {
        points: [[x, feedY, z], [x, endY, z]],
        spread: 0.28,
        speed: id === 't101_top' ? 0.14 : 0.08,
        from: 's7',
        to: id === 't101_top' ? 's4' : 's5',
      };
    }
  }
}

const geometryCache = new Map<PlantChemicalTrackId, TrackGeometry>();
function cachedGeometry(id: PlantChemicalTrackId): TrackGeometry {
  let g = geometryCache.get(id);
  if (!g) {
    g = geometry(id);
    geometryCache.set(id, g);
  }
  return g;
}

function streamMix(s: PlantStream, basis: 'mass' | 'mole'): ChemicalMix {
  const f = s.moleFrac;
  const w = basis === 'mass' ? PLANT_MW : { po: 1, meoh: 1, h2o: 1, pg: 1 };
  return normaliseMix({ po: f.po * w.po, meoh: f.meoh * w.meoh, h2o: f.h2o * w.h2o, pg: f.pg * w.pg });
}

export function buildPlantChemicalTracks(
  result: PlantResult,
  spec: { streams: ReadonlyArray<PlantChemicalTrackId>; basis?: 'mass' | 'mole' },
  budget: number,
): ChemicalTrack[] {
  const basis = spec.basis ?? 'mass';
  const geos = spec.streams.map((id) => ({ id, g: cachedGeometry(id) }));
  const counts = allocateParticles(geos.map(({ g }) => polylineLength(g.points)), budget);
  return geos.map(({ id, g }, i) => {
    const flowing = result.streams[g.to].molarFlowKmolH > 1e-6 && result.streams[g.from].molarFlowKmolH > 1e-6;
    return {
      id,
      points: g.points,
      from: streamMix(result.streams[g.from], basis),
      to: streamMix(result.streams[g.to], basis),
      spread: g.spread,
      speed: g.speed,
      count: flowing ? counts[i] : 0,
    };
  });
}
