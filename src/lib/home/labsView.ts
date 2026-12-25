/** The Labs screen's one filter: which machines stand in which plant. Pure rules, checked in `validate:front-door`. */
import type { EquipmentCatalogEntry } from '@/lib/arena/types';
import { carryLine, carryOn, carryState, type MachineProgress } from './carryOn';

export type LabFilter = 'all' | 'power' | 'glycol' | 'others';

interface PlantGroup {
  id: 'power' | 'glycol';
  name: string;
  line: string;
  href: string;
  poster: string;
  /** The machines in it, in the order things flow, and what this plant calls one that goes by another name there. */
  machines: ReadonlyArray<{ slug: string; as?: string }>;
}

export const PLANT_GROUPS: readonly PlantGroup[] = [
  {
    id: 'power', name: 'Power station', line: 'Run it for one evening', href: '/power', poster: 'px-poster-power',
    machines: [
      { slug: 'boiler' }, { slug: 'turbine' }, { slug: 'generator' },
      { slug: 'heat-exchanger', as: 'Its condenser' }, { slug: 'cooling-tower' }, { slug: 'pump', as: 'Its feed pump' },
    ],
  },
  {
    id: 'glycol', name: 'Glycol plant', line: 'From feed tank to product tank', href: '/plant', poster: 'px-poster-overview',
    machines: [
      { slug: 'pump', as: 'Its feed pump' }, { slug: 'cstr', as: 'Its reactor' }, { slug: 'heat-exchanger', as: 'Its cooler' },
      { slug: 'flash-drum' }, { slug: 'distillation' },
    ],
  },
];

export const LAB_FILTERS: ReadonlyArray<{ id: LabFilter; label: string }> = [
  { id: 'all', label: 'All' },
  ...PLANT_GROUPS.map((g) => ({ id: g.id, label: g.name })),
  { id: 'others', label: 'Others' },
];
export const isLabFilter = (v: string | null): v is LabFilter => LAB_FILTERS.some((f) => f.id === v);

export interface LabTile {
  lab: EquipmentCatalogEntry;
  /** The quiet line under the name; undefined until this device's memory is read. */
  note?: string;
  /** Share of its cases and questions done, 0 to 1. */
  done: number;
}

/**
 * What the grid shows. "All" and "Others" put what was started first; a plant keeps the order things flow through it.
 * `progress` is null on the server and until the page is live.
 */
export function labTiles(filter: LabFilter, labs: readonly EquipmentCatalogEntry[], progress: readonly MachineProgress[] | null): LabTile[] {
  const of = new Map(progress?.map((p) => [p.slug, p]));
  const tile = (lab: EquipmentCatalogEntry, as?: string): LabTile => {
    const p = of.get(lab.slug);
    if (!p) return { lab, note: as, done: 0 };
    const state = carryState(p);
    return {
      lab,
      note: state === 'new' ? (as ?? 'New') : carryLine(p),
      done: state === 'new' || state === 'opened' ? 0 : (p.solved + p.answered) / (p.cases + p.questions),
    };
  };
  const group = PLANT_GROUPS.find((g) => g.id === filter);
  if (group) {
    return group.machines.flatMap(({ slug, as }) => {
      const lab = labs.find((l) => l.slug === slug);
      return lab ? [tile(lab, as)] : [];
    });
  }
  const placed = new Set(PLANT_GROUPS.flatMap((g) => g.machines.map((m) => m.slug)));
  const shown = filter === 'others' ? labs.filter((l) => !placed.has(l.slug)) : labs;
  if (!progress) return shown.map((l) => tile(l));
  const rank = new Map(carryOn(progress, progress.length).map((p, i) => [p.slug, i]));
  return [...shown].sort((a, b) => (rank.get(a.slug) ?? 99) - (rank.get(b.slug) ?? 99)).map((l) => tile(l));
}
