/**
 * Pure headless contract for reusable ProcessX industrial machine blocks.
 *
 * Strictly free of React, R3F, and DOM imports so Bun CLI validators and
 * server routes can evaluate blocks, failure envelopes, and plant graphs directly.
 */

import type { z } from 'zod';
import type { UniversalAcousticChannels } from './acousticChannels';

export type PortKind = 'material' | 'thermal' | 'shaft' | 'electrical';
export type PortDirection = 'in' | 'out' | 'bidirectional';

export interface PortSpec {
  id: string;
  label: string;
  kind: PortKind;
  direction: PortDirection;
  nominalUnit: string;
  notes?: string;
}

export interface PortReading {
  portId: string;
  kind: PortKind;
  label: string;
  value: number;
  unit: string;
  display: string;
  status?: 'normal' | 'caution' | 'alarm';
}

export interface MachineControlSpec<TInput extends Record<string, unknown>> {
  key: keyof TInput & string;
  label: string;
  unit: string;
  kind: 'number' | 'boolean' | 'enum';
  min?: number;
  max?: number;
  step?: number;
  options?: ReadonlyArray<{ value: string; label: string }>;
  group: 'operating' | 'design' | 'fault';
  description: string;
}

export interface MachineReadoutSpec<TResult> {
  id: string;
  label: string;
  unit: string;
  getValue: (result: TResult) => number;
  format: (value: number) => string;
  safeRange?: readonly [number, number];
}

export type FailureCategory =
  | 'hydraulic_phase'
  | 'thermal_runaway'
  | 'mechanical_stress'
  | 'degradation_fouling'
  | 'control_operator';

export type FailureSeverity = 'normal' | 'caution' | 'trip' | 'damage';

export interface FailureConsequence {
  code: string;
  category: FailureCategory;
  severity: Exclude<FailureSeverity, 'normal'>;
  title: string;
  mechanism: string;
  damageState: string;
  interlockTripped: boolean;
  estimatedRepairUsd: number;
  estimatedDowntimeHrs: number;
  operatorAction: string;
}

export interface FailureEnvelopeReport {
  severity: FailureSeverity;
  interlockTripped: boolean;
  totalRepairUsd: number;
  totalDowntimeHrs: number;
  summary: string;
  consequences: FailureConsequence[];
}

export interface StressPresetSpec<TInput extends Record<string, unknown>> {
  id: string;
  label: string;
  tagline: string;
  category: FailureCategory;
  patch: Partial<TInput>;
}

const SEVERITY_RANK: Record<FailureSeverity, number> = {
  normal: 0,
  caution: 1,
  trip: 2,
  damage: 3,
};

const SEVERITY_LABEL: Record<Exclude<FailureSeverity, 'normal'>, string> = {
  caution: 'caution',
  trip: 'interlock trip',
  damage: 'damage risk',
};

/**
 * Aggregates individual deterministic failure findings into a single plant-economics
 * summary (highest severity, interlock state, total repair cost, and concurrent downtime).
 */
export function summarizeFailureConsequences(
  unitTag: string,
  consequences: FailureConsequence[],
): FailureEnvelopeReport {
  if (consequences.length === 0) {
    return {
      severity: 'normal',
      interlockTripped: false,
      totalRepairUsd: 0,
      totalDowntimeHrs: 0,
      summary: `${unitTag} operating inside safe envelope.`,
      consequences: [],
    };
  }

  const ordered = [...consequences].sort((a, b) => {
    const rankDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (rankDiff !== 0) return rankDiff;
    return b.estimatedRepairUsd - a.estimatedRepairUsd;
  });

  const severity = ordered[0].severity;
  const interlockTripped = ordered.some((c) => c.interlockTripped);
  const totalRepairUsd = ordered.reduce((sum, c) => sum + Math.max(0, c.estimatedRepairUsd), 0);

  const downtimes = ordered.map((c) => Math.max(0, c.estimatedDowntimeHrs));
  const maxDowntime = Math.max(...downtimes);
  const sumDowntime = downtimes.reduce((s, d) => s + d, 0);
  const totalDowntimeHrs = Math.round(maxDowntime + 0.25 * (sumDowntime - maxDowntime));

  const top = ordered[0];
  const summary = `${unitTag} ${SEVERITY_LABEL[severity]}: ${top.title} (est. $${totalRepairUsd.toLocaleString()} repair, ${totalDowntimeHrs} h downtime).`;

  return {
    severity,
    interlockTripped,
    totalRepairUsd,
    totalDowntimeHrs,
    summary,
    consequences: ordered,
  };
}

export interface MachineBlockSpec<
  TInput extends Record<string, unknown>,
  TResult,
> {
  id: string;
  slug: string;
  name: string;
  industryTags: readonly string[];
  summary: string;
  baselineInput: TInput;
  inputSchema: z.ZodType<TInput>;
  ports: readonly PortSpec[];
  controls: readonly MachineControlSpec<TInput>[];
  readouts: readonly MachineReadoutSpec<TResult>[];
  stressPresets: readonly StressPresetSpec<TInput>[];
  partIds: readonly string[];
  cameraPresets: readonly string[];
  solve: (input: TInput) => TResult;
  evaluatePorts: (result: TResult) => PortReading[];
  evaluateFailures: (result: TResult) => FailureEnvelopeReport;
  toAcousticChannels: (result: TResult) => UniversalAcousticChannels;
  gibbsDomainNotes?: readonly string[];
}

export type AnyMachineBlockSpec = MachineBlockSpec<any, any>;

export interface PlantPackUnitNode {
  id: string;
  /** A lab's block, a plant engine unit (src/lib/plantEngine/units), or both under one slug. */
  blockSlug: string;
  label: string;
  position?: readonly [number, number, number];
  /** Settings that differ from the machine's own baseline. */
  initialPatch?: Record<string, unknown>;
}

/** What flows in a pipe, as an author writes it. The plant engine works out the rest. */
export interface PlantStreamSpec {
  /** An entry of the fluid registry (src/lib/fluids). */
  fluid: string;
  kmolH: Readonly<Record<string, number>>;
  tempC: number;
  pressureBar: number;
  /** Only for a plant that keeps its own account of heat; normally the fluid gives it. */
  enthalpyKW?: number;
}

/** Something that enters the plant from outside. */
export interface PlantPackFeed {
  id: string;
  toUnit: string;
  toPort: string;
  stream: PlantStreamSpec;
  streamLabel?: string;
}

export interface PlantPackConnection {
  id: string;
  fromUnit: string;
  fromPort: string;
  toUnit: string;
  toPort: string;
  kind: PortKind;
  streamLabel?: string;
}

export interface PlantPackSpec {
  id: string;
  name: string;
  industry: string;
  description: string;
  units: readonly PlantPackUnitNode[];
  connections: readonly PlantPackConnection[];
  feeds?: readonly PlantPackFeed[];
  /**
   * A first guess for one pipe in every loop, by connection id. In a closed loop, where nothing enters
   * or leaves, the guess also sets how much goes round.
   */
  loopStarts?: Readonly<Record<string, PlantStreamSpec>>;
  utilities?: readonly string[];
}

/**
 * Pure graph validator ensuring a declarative PlantPack wires valid block slugs,
 * unique unit IDs, existing port names, matching PortKinds, and compatible directions.
 */
export function validatePlantPackGraph(
  pack: PlantPackSpec,
  resolveBlock: (slug: string) => Pick<AnyMachineBlockSpec, 'slug' | 'ports'> | null,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const unitMap = new Map<string, { node: PlantPackUnitNode; spec: Pick<AnyMachineBlockSpec, 'slug' | 'ports'> }>();

  for (const unit of pack.units) {
    if (unitMap.has(unit.id)) {
      errors.push(`Duplicate unit id "${unit.id}" in plant pack "${pack.id}".`);
      continue;
    }
    const spec = resolveBlock(unit.blockSlug);
    if (!spec) {
      errors.push(`Unit "${unit.id}" references unknown machine block slug "${unit.blockSlug}".`);
      continue;
    }
    unitMap.set(unit.id, { node: unit, spec });
  }

  const seenConnIds = new Set<string>();
  for (const conn of pack.connections) {
    if (seenConnIds.has(conn.id)) {
      errors.push(`Duplicate connection id "${conn.id}" in plant pack "${pack.id}".`);
    }
    seenConnIds.add(conn.id);

    const fromEntry = unitMap.get(conn.fromUnit);
    const toEntry = unitMap.get(conn.toUnit);
    if (!fromEntry) {
      errors.push(`Connection "${conn.id}" source unit "${conn.fromUnit}" not found.`);
      continue;
    }
    if (!toEntry) {
      errors.push(`Connection "${conn.id}" target unit "${conn.toUnit}" not found.`);
      continue;
    }

    const fromPort = fromEntry.spec.ports.find((p) => p.id === conn.fromPort);
    const toPort = toEntry.spec.ports.find((p) => p.id === conn.toPort);
    if (!fromPort) {
      errors.push(
        `Connection "${conn.id}" references missing port "${conn.fromPort}" on unit "${conn.fromUnit}" (${fromEntry.spec.slug}).`,
      );
      continue;
    }
    if (!toPort) {
      errors.push(
        `Connection "${conn.id}" references missing port "${conn.toPort}" on unit "${conn.toUnit}" (${toEntry.spec.slug}).`,
      );
      continue;
    }

    if (fromPort.kind !== conn.kind || toPort.kind !== conn.kind) {
      errors.push(
        `Connection "${conn.id}" port kind mismatch: declared "${conn.kind}", from "${fromPort.id}" is "${fromPort.kind}", to "${toPort.id}" is "${toPort.kind}".`,
      );
    }
    if (fromPort.direction === 'in') {
      errors.push(
        `Connection "${conn.id}" cannot originate from input-only port "${conn.fromUnit}.${conn.fromPort}".`,
      );
    }
    if (toPort.direction === 'out') {
      errors.push(
        `Connection "${conn.id}" cannot terminate at output-only port "${conn.toUnit}.${conn.toPort}".`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}
