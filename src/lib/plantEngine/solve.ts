/**
 * Solves a plant written as data: machines in order, loops by bounded Wegstein steps, then mass and energy
 * checked round every machine and round the whole. It never returns a half-settled plant as solved.
 * Design and tolerances: docs/superpowers/plans/2026-12-24-plant-engine.md. Pure TypeScript.
 */
import { OutOfRangeError } from '@/lib/fluids/types';
import type { PlantPackSpec } from '@/lib/machine/blockSpec';
import { buildGraph, type Machine, type PlantGraph } from './graph';
import { fromSpec, massKgH, type Stream } from './stream';
import { type AnyUnitModel, UnitRefusal, type UnitWarning } from './unit';
import { getUnitModel } from './units/registry';

/** A loop is settled when the guessed pipe comes back the same to this share of itself. */
const SETTLED = 1e-9;
const MAX_ROUNDS = 60;
/** Larger than this and a balance is broken, not rounded. */
const CLOSED = 1e-7;
/** Wegstein: below zero speeds a slow loop up, above zero damps a swinging one. */
const Q_MIN = -200;
const Q_MAX = 0.9;
/** In one round no flow may move by more than this share of the pipe's flow, and no temperature by more than this. */
const MAX_FLOW_STEP = 0.5;
const MAX_TEMP_STEP = 30;

export interface UnitSolution {
  in: Readonly<Record<string, Stream>>;
  out: Readonly<Record<string, Stream>>;
  /** Through each heat, shaft or electrical port; negative leaves. */
  energyKW: Readonly<Record<string, number>>;
  /** Net heat in through all its thermal ports, and net power in through shafts and cables. */
  heatKW: number;
  powerKW: number;
  reactionKW: number;
  warnings: readonly UnitWarning[];
  /** The machine's own full answer. */
  result: unknown;
  massErrRel: number;
  energyErrRel: number;
}

export type PlantStatus =
  /** Every loop settled and every balance closes. */
  | 'solved'
  /** The plant is drawn wrong; nothing was run. */
  | 'invalid'
  /** A machine or a fluid cannot work under these conditions. */
  | 'refused'
  | 'not-converged'
  /** Settled, but mass or energy does not add up. */
  | 'unbalanced';

export interface PlantSolution {
  status: PlantStatus;
  /** Null when solved; otherwise what went wrong, in a sentence. */
  problem: string | null;
  /** By pipe or feed name; an outlet with no pipe is "unit.port". On failure, as far as it got. */
  streams: Record<string, Stream>;
  units: Record<string, UnitSolution>;
  order: string[];
  /** Times round the loops; 0 when there are none. */
  rounds: number;
  balance: { massInKgH: number; massOutKgH: number; massErrRel: number; energyErrRel: number };
  warnings: Array<UnitWarning & { unit: string }>;
}

const isRefusal = (e: unknown): e is Error => e instanceof UnitRefusal || e instanceof OutOfRangeError;
const sum = (xs: Iterable<number>) => { let t = 0; for (const x of xs) t += x; return t; };
const flowOf = (s: Stream) => sum(Object.values(s.kmolH));

interface Run {
  graph: PlantGraph;
  streams: Record<string, Stream>;
  /** Power handed over a shaft, cable or heat link. */
  links: Record<string, number>;
  units: Record<string, UnitSolution>;
}

function runMachine(run: Run, id: string): void {
  const { node, model, controls, inlets, energyInlets, outlets } = run.graph.machines.get(id) as Machine;
  const into: Record<string, Stream> = {};
  for (const { port, from } of inlets) {
    const s = run.streams[from.id];
    if (model.fluids && !model.fluids.includes(s.fluid)) throw new UnitRefusal(`${id} (${node.label}) cannot take ${s.fluid} from ${from.id}; it works with ${model.fluids.join(' or ')}.`);
    into[port] = s;
  }
  const energyInKW: Record<string, number> = {};
  for (const c of energyInlets) energyInKW[c.toPort] = run.links[c.id];

  let r;
  try {
    r = model.solve({ in: into, energyInKW, controls });
  } catch (e) {
    if (isRefusal(e)) throw new UnitRefusal(`${id} (${node.label}): ${e.message}`);
    throw e;
  }

  let heatKW = 0;
  let powerKW = 0;
  for (const p of model.ports) {
    if (p.kind === 'thermal') heatKW += r.energyKW[p.id] ?? 0;
    else if (p.kind !== 'material') powerKW += r.energyKW[p.id] ?? 0;
  }
  run.units[id] = {
    in: into, out: r.out, energyKW: r.energyKW, heatKW, powerKW, reactionKW: r.reactionKW ?? 0,
    warnings: r.warnings, result: r.result, massErrRel: 0, energyErrRel: 0,
  };
  const piped = new Set<string>();
  for (const c of outlets) {
    piped.add(c.fromPort);
    if (c.kind === 'material') run.streams[c.id] = r.out[c.fromPort];
    else run.links[c.id] = -(r.energyKW[c.fromPort] ?? 0);
  }
  for (const port of Object.keys(r.out)) if (!piped.has(port)) run.streams[`${id}.${port}`] = r.out[port];
}

/* ---------------------------------------------------------------- loops */

/** A guessed pipe as plain numbers: temperature, pressure, heat, vapour share, then each species. */
function toNumbers(s: Stream, ids: readonly string[]): number[] {
  return [s.tempC, s.pressureBar, s.enthalpyKW, s.vapourFrac, ...ids.map((id) => s.kmolH[id] ?? 0)];
}

function fromNumbers(x: readonly number[], like: Stream, ids: readonly string[]): Stream {
  return {
    ...like,
    tempC: x[0], pressureBar: x[1], enthalpyKW: x[2], vapourFrac: Math.min(1, Math.max(0, x[3])),
    kmolH: Object.fromEntries(ids.map((id, i) => [id, Math.max(0, x[4 + i])])),
  };
}

/** How far a pipe came back from what was guessed, as a share of itself. */
function mismatch(guess: Stream, back: Stream): number {
  const flow = Math.max(flowOf(guess), flowOf(back), 1e-9);
  let worst = Math.max(
    Math.abs(guess.tempC - back.tempC) / 100,
    Math.abs(guess.pressureBar / back.pressureBar - 1),
    Math.abs(guess.vapourFrac - back.vapourFrac),
    Math.abs(guess.enthalpyKW - back.enthalpyKW) / Math.max(1, Math.abs(back.enthalpyKW)),
  );
  for (const id of new Set([...Object.keys(guess.kmolH), ...Object.keys(back.kmolH)])) {
    worst = Math.max(worst, Math.abs((guess.kmolH[id] ?? 0) - (back.kmolH[id] ?? 0)) / flow);
  }
  // An empty pipe has no temperature to agree on.
  return flow <= 1e-9 ? 0 : worst;
}

function nextGuess(guess: Stream, back: Stream, before: { guess: Stream; back: Stream } | null): Stream {
  if (!before) return back;
  const ids = Object.keys(back.kmolH);
  const x = toNumbers(guess, ids);
  const g = toNumbers(back, ids);
  const x0 = toNumbers(before.guess, ids);
  const g0 = toNumbers(before.back, ids);
  const flowStep = MAX_FLOW_STEP * Math.max(flowOf(guess), flowOf(back));
  const heatStep = MAX_FLOW_STEP * Math.max(1, Math.abs(guess.enthalpyKW), Math.abs(back.enthalpyKW));
  const limit = (i: number) => (i === 0 ? MAX_TEMP_STEP : i === 1 ? MAX_FLOW_STEP * back.pressureBar : i === 2 ? heatStep : i === 3 ? 1 : flowStep);
  const next = x.map((xi, i) => {
    const dx = xi - x0[i];
    let q = 0;
    // A step lost in rounding says nothing about the slope.
    if (Math.abs(dx) > 1e-11 * Math.max(1, Math.abs(xi))) {
      const slope = (g[i] - g0[i]) / dx;
      q = slope === 1 ? Q_MIN : Math.min(Q_MAX, Math.max(Q_MIN, slope / (slope - 1)));
    }
    const step = q * xi + (1 - q) * g[i] - xi;
    return xi + Math.min(limit(i), Math.max(-limit(i), step));
  });
  return fromNumbers(next, back, ids);
}

function settle(run: Run, starts: Readonly<Record<string, Stream>>): { rounds: number; problem: string | null } {
  const { tears, loop } = run.graph;
  let guesses: Record<string, Stream> = { ...starts };
  const last = new Map<string, { guess: Stream; back: Stream }>();
  for (let round = 1; ; round++) {
    for (const c of tears) run.streams[c.id] = guesses[c.id];
    for (const id of loop) runMachine(run, id);
    let worst = { id: '', gap: 0 };
    for (const c of tears) {
      const gap = mismatch(guesses[c.id], run.streams[c.id]);
      if (!(gap <= worst.gap)) worst = { id: c.id, gap };
    }
    if (worst.gap <= SETTLED) return { rounds: round, problem: null };
    if (round === MAX_ROUNDS || !Number.isFinite(worst.gap)) {
      const back = run.streams[worst.id];
      const kgH = Math.abs(massKgH(back) - massKgH(guesses[worst.id]));
      return {
        rounds: round,
        problem: `The loop through ${worst.id} did not settle after ${round} rounds: it still changes by ${(100 * worst.gap).toPrecision(2)} % a round (${kgH.toPrecision(3)} kg/h, ${Math.abs(back.tempC - guesses[worst.id].tempC).toPrecision(2)} °C). There may be no steady state.`,
      };
    }
    const next: Record<string, Stream> = {};
    for (const c of tears) {
      const back = run.streams[c.id];
      next[c.id] = nextGuess(guesses[c.id], back, last.get(c.id) ?? null);
      last.set(c.id, { guess: guesses[c.id], back });
    }
    guesses = next;
  }
}

/* ---------------------------------------------------------------- balances */

/** Sets each machine's own errors and returns the plant's. */
function audit(run: Run, pack: PlantPackSpec): PlantSolution['balance'] & { problem: string | null } {
  let problem: string | null = null;
  const complain = (what: string) => { problem ??= what; };
  for (const [id, u] of Object.entries(run.units)) {
    const { model } = run.graph.machines.get(id) as Machine;
    const ins = Object.values(u.in);
    const outs = Object.values(u.out);
    const massIn = sum(ins.map(massKgH));
    u.massErrRel = Math.abs(massIn - sum(outs.map(massKgH))) / Math.max(1e-6, massIn);
    if (!model.reacts) {
      const molIn = sum(ins.map(flowOf));
      for (const sp of new Set(ins.flatMap((s) => Object.keys(s.kmolH)))) {
        const gap = sum(ins.map((s) => s.kmolH[sp] ?? 0)) - sum(outs.map((s) => s.kmolH[sp] ?? 0));
        u.massErrRel = Math.max(u.massErrRel, Math.abs(gap) / Math.max(1e-6, molIn));
      }
    }
    const ways = [...ins.map((s) => s.enthalpyKW), ...Object.values(u.energyKW), u.reactionKW, ...outs.map((s) => -s.enthalpyKW)];
    u.energyErrRel = Math.abs(sum(ways)) / Math.max(1, sum(ways.map(Math.abs)));
    if (!(u.massErrRel < CLOSED)) complain(`${id} loses or makes mass: ${(100 * u.massErrRel).toPrecision(2)} % of what enters.`);
    if (!(u.energyErrRel < CLOSED)) complain(`${id} loses or makes energy: ${(100 * u.energyErrRel).toPrecision(2)} % of what passes through.`);
  }
  // A power link must be taken as it was sent.
  for (const c of pack.connections) {
    if (c.kind === 'material') continue;
    const sent = run.links[c.id];
    const taken = run.units[c.toUnit].energyKW[c.toPort] ?? 0;
    if (!(Math.abs(sent - taken) <= CLOSED * Math.max(1, Math.abs(sent)))) complain(`${c.fromUnit} sends ${sent.toFixed(1)} kW through ${c.id}, but ${c.toUnit} takes ${taken.toFixed(1)} kW.`);
  }

  // The whole plant, counting only what crosses its fence.
  const feeds = (pack.feeds ?? []).map((f) => run.streams[f.id]);
  const products: Stream[] = [];
  const massInKgH = sum(feeds.map(massKgH));
  const ways = feeds.map((s) => s.enthalpyKW);
  for (const [id, u] of Object.entries(run.units)) {
    const { outlets, energyInlets } = run.graph.machines.get(id) as Machine;
    const piped = new Set([...outlets.map((c) => c.fromPort), ...energyInlets.map((c) => c.toPort)]);
    for (const [port, s] of Object.entries(u.out)) if (!piped.has(port)) products.push(s);
    for (const [port, kw] of Object.entries(u.energyKW)) if (!piped.has(port)) ways.push(kw);
    ways.push(u.reactionKW);
  }
  const massOutKgH = sum(products.map(massKgH));
  for (const s of products) ways.push(-s.enthalpyKW);
  const massErrRel = Math.abs(massInKgH - massOutKgH) / Math.max(1, massInKgH);
  const energyErrRel = Math.abs(sum(ways)) / Math.max(1, sum(ways.map(Math.abs)));
  if (!(massErrRel < CLOSED)) complain(`The plant takes in ${massInKgH.toFixed(1)} kg/h and gives out ${massOutKgH.toFixed(1)} kg/h.`);
  if (!(energyErrRel < CLOSED)) complain(`Energy does not add up round the whole plant: ${(100 * energyErrRel).toPrecision(2)} % is missing.`);
  return { massInKgH, massOutKgH, massErrRel, energyErrRel, problem };
}

/* ---------------------------------------------------------------- the solver */

export function solvePack(pack: PlantPackSpec, resolve: (slug: string) => AnyUnitModel | null = getUnitModel): PlantSolution {
  const solution: PlantSolution = {
    status: 'solved', problem: null, streams: {}, units: {}, order: [], rounds: 0,
    balance: { massInKgH: 0, massOutKgH: 0, massErrRel: 0, energyErrRel: 0 }, warnings: [],
  };
  const fail = (status: PlantStatus, problem: string): PlantSolution => ({ ...solution, status, problem });

  const built = buildGraph(pack, resolve);
  if ('errors' in built) return fail('invalid', built.errors.join(' '));
  const { graph } = built;
  solution.order = [...graph.before, ...graph.loop, ...graph.after];
  const run: Run = { graph, streams: solution.streams, links: {}, units: solution.units };

  const read = (what: string, spec: Parameters<typeof fromSpec>[0]) => {
    try {
      return fromSpec(spec);
    } catch (e) {
      if (isRefusal(e)) throw new UnitRefusal(`${what}: ${e.message}`);
      throw e;
    }
  };
  let problem: string | null = null;
  try {
    for (const f of pack.feeds ?? []) run.streams[f.id] = read(`Feed ${f.id}`, f.stream);
    for (const id of graph.before) runMachine(run, id);
    if (graph.loop.length > 0) {
      const starts = Object.fromEntries(graph.tears.map((c) => [c.id, read(`Start of ${c.id}`, pack.loopStarts![c.id])]));
      ({ rounds: solution.rounds, problem } = settle(run, starts));
      if (problem) return fail('not-converged', problem);
    }
    for (const id of graph.after) runMachine(run, id);
  } catch (e) {
    if (isRefusal(e)) return fail('refused', e.message);
    throw e;
  }

  for (const id of solution.order) for (const w of run.units[id].warnings) solution.warnings.push({ ...w, unit: id });
  ({ problem, ...solution.balance } = audit(run, pack));
  return problem ? fail('unbalanced', problem) : solution;
}
