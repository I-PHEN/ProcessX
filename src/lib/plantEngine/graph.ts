/** Checks that a plant is drawn right, and puts its machines in order. Pure TypeScript. */
import { type PlantPackConnection, type PlantPackFeed, type PlantPackSpec, type PlantPackUnitNode, validatePlantPackGraph } from '@/lib/machine/blockSpec';
import type { AnyUnitModel } from './unit';

export interface Machine {
  node: PlantPackUnitNode;
  model: AnyUnitModel;
  controls: object;
  /** What feeds each material inlet. */
  inlets: ReadonlyArray<{ port: string; from: PlantPackFeed | PlantPackConnection }>;
  energyInlets: readonly PlantPackConnection[];
  outlets: readonly PlantPackConnection[];
}

export interface PlantGraph {
  machines: ReadonlyMap<string, Machine>;
  before: readonly string[];
  /** Solved again and again until the loops settle. Empty when there are none. */
  loop: readonly string[];
  after: readonly string[];
  /** The pipes that are guessed. */
  tears: readonly PlantPackConnection[];
}

/** Everything reachable from these machines, following the pipes one way. */
function reach(start: Iterable<string>, next: ReadonlyMap<string, readonly string[]>): Set<string> {
  const seen = new Set(start);
  const queue = [...seen];
  while (queue.length > 0) {
    for (const n of next.get(queue.pop()!) ?? []) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  }
  return seen;
}

export function buildGraph(pack: PlantPackSpec, resolve: (slug: string) => AnyUnitModel | null): { graph: PlantGraph } | { errors: string[] } {
  const { errors } = validatePlantPackGraph(pack, resolve);
  const feeds = pack.feeds ?? [];
  const starts = pack.loopStarts ?? {};
  const models = new Map(pack.units.map((u) => [u.id, resolve(u.blockSlug)]));

  const names = new Set(pack.connections.map((c) => c.id));
  for (const f of feeds) {
    if (names.has(f.id)) errors.push(`Two pipes are called "${f.id}".`);
    names.add(f.id);
    const port = models.get(f.toUnit)?.ports.find((p) => p.id === f.toPort);
    if (!port || port.kind !== 'material' || port.direction === 'out') errors.push(`Feed "${f.id}" goes to "${f.toUnit}.${f.toPort}", which is not a pipe inlet.`);
  }
  for (const id of Object.keys(starts)) {
    if (pack.connections.find((c) => c.id === id)?.kind !== 'material') errors.push(`loopStarts names "${id}", and no pipe has that name.`);
  }

  const machines = new Map<string, Machine>();
  for (const node of pack.units) {
    const model = models.get(node.id);
    if (!model) continue;
    for (const key of Object.keys(node.initialPatch ?? {})) {
      if (!(key in model.baseline)) errors.push(`${node.id} has no setting called "${key}".`);
    }
    const into = [...feeds, ...pack.connections].filter((c) => c.toUnit === node.id);
    const outlets = pack.connections.filter((c) => c.fromUnit === node.id);
    const inlets: Array<Machine['inlets'][number]> = [];
    for (const port of model.ports) {
      const here = into.filter((c) => c.toPort === port.id);
      if (here.length > 1) errors.push(`${node.id}.${port.id} is fed by more than one pipe (${here.map((c) => c.id).join(', ')}). Join them in a mixer.`);
      if (outlets.filter((c) => c.fromPort === port.id).length > 1) errors.push(`${node.id}.${port.id} feeds more than one pipe. Share it with a splitter.`);
      if (port.kind !== 'material' || port.direction === 'out') continue;
      if (here.length === 0) errors.push(`${node.id}.${port.id} (${port.label}) has nothing feeding it.`);
      else inlets.push({ port: port.id, from: here[0] });
    }
    machines.set(node.id, {
      node, model, inlets, outlets,
      controls: { ...model.baseline, ...node.initialPatch },
      energyInlets: pack.connections.filter((c) => c.toUnit === node.id && c.kind !== 'material'),
    });
  }
  if (errors.length > 0) return { errors };

  // With the guessed pipes cut, what is left must have a beginning and an end.
  const uncut = pack.connections.filter((c) => !(c.id in starts));
  const order: string[] = [];
  const waiting = new Map(pack.units.map((u) => [u.id, uncut.filter((c) => c.toUnit === u.id).length]));
  while (waiting.size > 0) {
    const ready = [...waiting].find(([, n]) => n === 0);
    if (!ready) break;
    order.push(ready[0]);
    waiting.delete(ready[0]);
    for (const c of uncut) if (c.fromUnit === ready[0]) waiting.set(c.toUnit, waiting.get(c.toUnit)! - 1);
  }
  if (waiting.size > 0) {
    // Leave out machines that only stand downstream of the loop.
    const stuck = new Set(waiting.keys());
    for (let trimmed = true; trimmed; ) {
      trimmed = false;
      for (const id of stuck) if (!uncut.some((c) => c.fromUnit === id && stuck.has(c.toUnit))) { stuck.delete(id); trimmed = true; }
    }
    return { errors: [`${[...stuck].join(', ')} feed each other in a loop. Give one pipe between them a first guess in loopStarts.`] };
  }

  const tears = pack.connections.filter((c) => c.id in starts);
  const everyPipe = new Map(pack.units.map((u) => [u.id, pack.connections.filter((c) => c.fromUnit === u.id).map((c) => c.toUnit)]));
  const idle = tears.filter((c) => !reach([c.toUnit], everyPipe).has(c.fromUnit));
  if (idle.length > 0) return { errors: idle.map((c) => `${c.id} is not part of a loop, so it needs no entry in loopStarts.`) };
  const forward = new Map(pack.units.map((u) => [u.id, uncut.filter((c) => c.fromUnit === u.id).map((c) => c.toUnit)]));
  const back = new Map(pack.units.map((u) => [u.id, uncut.filter((c) => c.toUnit === u.id).map((c) => c.fromUnit)]));
  const fed = reach(tears.map((c) => c.toUnit), forward);
  const feeding = reach(tears.map((c) => c.fromUnit), back);
  return {
    graph: {
      machines, tears,
      before: order.filter((id) => !fed.has(id)),
      loop: order.filter((id) => fed.has(id) && feeding.has(id)),
      after: order.filter((id) => fed.has(id) && !feeding.has(id)),
    },
  };
}
