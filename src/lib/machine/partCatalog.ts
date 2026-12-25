/**
 * One list describes every part of a machine: its plain note, its inspector record, its live values and where it sits.
 * The parts bar, the cards, the inspector, the camera and Gibbs all read it, so they cannot disagree. No React.
 */
import { definePartNotes, type PartNotes } from '@/lib/arena/partNotes';
import { computeTeardownFactors, type SpatialTarget } from '@/lib/three/spatialRegistry';

type P3 = [number, number, number];

export interface PartDef<R> {
  id: string;
  tag: string;
  title: string;
  tier: 'core' | 'hydraulic' | 'instrumentation';
  /** Follows "the", and one sentence starting with It or They, without numbers. */
  name: string;
  line: string;
  /** What the card shows live: a plain label; the value is the first of `live`. */
  reads: string;
  live: ReadonlyArray<readonly [label: string, value: (r: R) => string]>;
  summary: string;
  detail: string;
  equation: string;
  view: string;
  sources: readonly string[];
  at: P3;
  size: P3;
  /** Direction the camera looks at it from. */
  from?: P3;
  pad?: number;
  aliases: readonly string[];
  /** Where it goes when the machine is taken apart, and at which of the three stages. */
  apart?: readonly [stage: 1 | 2 | 3, move: P3];
  primary?: boolean;
}

export interface PartRecord {
  id: string;
  tag: string;
  title: string;
  tier: PartDef<unknown>['tier'];
  summary: string;
  detail: string;
  equation: string;
  cameraPreset: string;
  provenanceIds: readonly string[];
  live: ReadonlyArray<{ label: string; value: string }>;
}

export interface PartCatalog<R> {
  ids: readonly string[];
  notes: PartNotes<R>;
  record: (id: string | null, r: R) => PartRecord | null;
  targets: (explode?: number) => SpatialTarget[];
}

export function definePartCatalog<R>(defs: ReadonlyArray<PartDef<R>>): PartCatalog<R> {
  const byId = new Map(defs.map((d) => [d.id, d]));
  return {
    ids: defs.map((d) => d.id),
    notes: definePartNotes<R>(
      (id) => {
        const d = byId.get(id);
        return d && { name: d.name, line: d.line, reads: [d.reads, d.live[0][0]] };
      },
      (id, r) => {
        const d = byId.get(id);
        return d && { [d.live[0][0]]: d.live[0][1](r) };
      },
    ),
    record: (id, r) => {
      const d = id ? byId.get(id) : undefined;
      return d
        ? { id: d.id, tag: d.tag, title: d.title, tier: d.tier, summary: d.summary, detail: d.detail, equation: d.equation, cameraPreset: d.view, provenanceIds: d.sources, live: d.live.map(([label, value]) => ({ label, value: value(r) })) }
        : null;
    },
    targets: (explode = 0) => {
      const { u1, u2, u3 } = computeTeardownFactors(explode);
      const u = [0, u1, u2, u3];
      return defs.map((d) => ({
        id: d.id, tag: d.tag, title: d.title,
        category: d.tier === 'core' ? 'internal' : d.tier === 'hydraulic' ? 'vessel' : 'valve_instrument',
        subsystem: d.tier === 'core' ? 'internals' : d.tier === 'hydraulic' ? 'vessel' : 'instrumentation',
        anchor: d.apart ? (d.at.map((v, i) => v + d.apart![1][i] * u[d.apart![0]]) as P3) : d.at,
        boundsSize: d.size, viewNormal: d.from ?? [-0.2, 0.3, 0.93], focusPadding: d.pad ?? 1.8, fov: 38, calloutOffset: [0.3, 0.35, 0.2],
        aliases: [...d.aliases], ...(d.primary ? { isPrimaryTag: true } : {}),
      }));
    },
  };
}
