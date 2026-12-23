/**
 * "Start with Gibbs" for a single machine: a short story (what it is for, taken apart, the working
 * part, the number that matters, how it goes wrong), then a prediction, then the fault played out.
 * A machine supplies one LabOverview; the kit supplies replay, scoring and the truth checks.
 * Pure TypeScript: no React, R3F or DOM, so the Bun validators can run it.
 */
import type { FailureEnvelopeReport } from '@/lib/machine/blockSpec';
import { MAX_STAGE_LABELS, type DirectorScript } from './directorTypes';
import { strayNumbers } from './narrationNumbers';
import { formatReadout, type ReadoutDef } from './stageReadouts';

export type OverviewScript<TInput, TResult, K extends string> = DirectorScript<
  TInput,
  TResult,
  { readout: K; part: string; stream: string }
>;

export interface OverviewClaimContext<TResult> {
  result: TResult;
  /** The machine as designed. */
  base: TResult;
}

export interface OverviewClaim<TResult> {
  /** What the narration says, in plain words. */
  says: string;
  holds: (c: OverviewClaimContext<TResult>) => boolean;
  /** The numbers behind the verdict, for the failure message. */
  shows: (c: OverviewClaimContext<TResult>) => string;
}

export interface OverviewPrediction<TResult, K extends string> {
  id: string;
  prompt: string;
  /** The live number that shows the answer, before → after. */
  readout: K;
  happened: (before: TResult, after: TResult) => boolean;
}

export interface LabOverview<TInput extends object, TResult, K extends string> {
  /** The lab's route slug; also its "already offered" key. */
  slug: string;
  /** Drawing tag, shown small on screen and never spoken. */
  tag: string;
  /** What a person calls it, e.g. "heat exchanger". */
  name: string;
  invite: { heading: string; blurb: string };
  baseline: TInput;
  solve: (input: TInput) => TResult;
  evaluateFailures: (result: TResult) => FailureEnvelopeReport;
  readouts: Record<K, ReadoutDef<TResult>>;
  story: OverviewScript<TInput, TResult, K>;
  /** Plays after the student commits; its first step applies `challenge.patch`. */
  followUp: OverviewScript<TInput, TResult, K>;
  /** Keyed by step id, for both scripts. */
  claims: Readonly<Record<string, readonly OverviewClaim<TResult>[]>>;
  challenge: {
    prompt: string;
    detail: string;
    runLabel: string;
    patch: Partial<TInput>;
    predictions: ReadonlyArray<OverviewPrediction<TResult, K>>;
    restoreLabel: string;
    restoredText: string;
  };
}

export function faultInput<TInput extends object, TResult, K extends string>(
  ov: LabOverview<TInput, TResult, K>,
): TInput {
  return { ...ov.baseline, ...ov.challenge.patch };
}

export interface YourTurnRow {
  id: string;
  prompt: string;
  guess: boolean | null;
  truth: boolean;
  right: boolean;
  before: string;
  after: string;
}

export function scoreOverview<TInput extends object, TResult, K extends string>(
  ov: LabOverview<TInput, TResult, K>,
  guesses: Readonly<Record<string, boolean>>,
): YourTurnRow[] {
  const before = ov.solve(ov.baseline);
  const after = ov.solve(faultInput(ov));
  return ov.challenge.predictions.map((p) => {
    const truth = p.happened(before, after);
    const guess = typeof guesses[p.id] === 'boolean' ? guesses[p.id] : null;
    return {
      id: p.id,
      prompt: p.prompt,
      guess,
      truth,
      right: guess === truth,
      before: formatReadout(ov.readouts, p.readout, before).text,
      after: formatReadout(ov.readouts, p.readout, after).text,
    };
  });
}

export interface OverviewStep<TInput, TResult> {
  beatId: string;
  input: TInput;
  result: TResult;
  narration: string;
}

/** Replays a script exactly as the director engine and the audio generator do. */
export function replayOverview<TInput extends object, TResult, K extends string>(
  ov: LabOverview<TInput, TResult, K>,
  script: OverviewScript<TInput, TResult, K>,
): OverviewStep<TInput, TResult>[] {
  let input: TInput = { ...ov.baseline };
  let prev: TResult | null = null;
  return script.beats.map((beat) => {
    input = { ...input, ...beat.inputPatch };
    const result = ov.solve(input);
    const narration = beat.buildNarration({ result, prevResult: prev });
    prev = result;
    return { beatId: beat.id, input: { ...input }, result, narration };
  });
}

/** A drawing tag such as T-101 means nothing to a new student's ear. */
const EQUIPMENT_TAG = /\b[A-Z]{1,3}-\d{3}\b/;

/** What the lab's own 3D and controls really have. */
type P3 = readonly [number, number, number];
export interface OverviewVocabulary<TInput> {
  /** Part id → where it is, for this much teardown (0 assembled, 1 fully apart). */
  partsAt: (explode: number) => ReadonlyMap<string, P3>;
  /** Camera view id → where the camera stands, what it looks at, and its vertical angle (deg). */
  views: ReadonlyMap<string, { position: P3; target: P3; fov: number }>;
  inputOk: (input: TInput) => boolean;
}

/** Is a point inside the middle of a camera view? The narrowest screens crop more than this. */
function inView(point: P3, view: { position: P3; target: P3; fov: number }): boolean {
  const minus = (a: P3, b: P3) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const forward = minus(view.target, view.position);
  const to = minus(point, view.position);
  const angle = Math.acos(dot(forward, to) / (Math.hypot(...forward) * Math.hypot(...to)));
  return angle < ((view.fov / 2) * Math.PI) / 180;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Every way an overview can lie or break. Empty means it is sound. */
export function checkLabOverview<TInput extends object, TResult, K extends string>(
  ov: LabOverview<TInput, TResult, K>,
  vocab: OverviewVocabulary<TInput>,
): string[] {
  const problems: string[] = [];
  const base = ov.solve(ov.baseline);
  const keys = Object.keys(ov.readouts) as K[];
  const claimIds = new Set(Object.keys(ov.claims));

  for (const script of [ov.story, ov.followUp]) {
    const steps = replayOverview(ov, script);
    script.beats.forEach((beat, i) => {
      const at = `${script.id}/${beat.id}`;
      const parts = vocab.partsAt(beat.overlays?.explode ?? 0);
      const view = vocab.views.get(beat.cameraPreset ?? '');
      const step = steps[i];
      claimIds.delete(beat.id);
      if (beat.audioKey !== at) problems.push(`${at}: audioKey must be "${at}"`);
      if (!beat.cameraPreset || !vocab.views.has(beat.cameraPreset)) problems.push(`${at}: no camera view "${beat.cameraPreset}"`);
      if (beat.targetPartId && !parts.has(beat.targetPartId)) problems.push(`${at}: no part "${beat.targetPartId}"`);
      if ((beat.viewMode === 'ghost' || beat.viewMode === 'isolate') && !beat.targetPartId && !beat.spotlights) {
        problems.push(`${at}: ${beat.viewMode} needs a part`);
      }
      // Every step sets the whole picture, so a teardown never leaks into the next step.
      if (beat.overlays?.explode === undefined || !beat.shellMode || !beat.colorMode) {
        problems.push(`${at}: set explode, shellMode and colorMode on every step`);
      }
      const labels = beat.labels ?? [];
      if (labels.length > MAX_STAGE_LABELS) problems.push(`${at}: ${labels.length} labels (max ${MAX_STAGE_LABELS})`);
      for (const l of labels) {
        const point = parts.get(l.at);
        if (!point) problems.push(`${at}: label on unknown part "${l.at}"`);
        else if (view && !inView(point, view)) problems.push(`${at}: the label on "${l.at}" is outside the "${beat.cameraPreset}" view`);
        if (!keys.includes(l.readout)) problems.push(`${at}: unknown readout "${l.readout}"`);
      }
      // Naming parts while the machine is apart means nothing unless each one lights up as it is named.
      const spots = beat.spotlights ?? [];
      if ((beat.overlays?.explode ?? 0) >= 0.5 && (spots.length < 2 || beat.viewMode !== 'ghost')) {
        problems.push(`${at}: a teardown must light up each part it names (spotlights, viewMode ghost)`);
      }
      let heard = -1;
      for (const s of spots) {
        const where = step.narration.indexOf(s.phrase);
        if (where <= heard) problems.push(`${at}: spotlight phrase "${s.phrase}" is not spoken in this order`);
        heard = where;
        const point = parts.get(s.part);
        if (!point) problems.push(`${at}: spotlight on unknown part "${s.part}"`);
        else if (view && !inView(point, view)) problems.push(`${at}: "${s.name}" is outside the "${beat.cameraPreset}" view when it is named`);
      }
      if (!vocab.inputOk(step.input)) problems.push(`${at}: control out of range`);

      const claims = ov.claims[beat.id] ?? [];
      if (claims.length === 0) problems.push(`${at}: no claims listed`);
      for (const c of claims) {
        const ctx = { result: step.result, base };
        if (!c.holds(ctx)) problems.push(`${at}: "${c.says}" is false (${c.shows(ctx)})`);
      }
      const spoken = keys.flatMap((k) => [
        formatReadout(ov.readouts, k, step.result).text,
        formatReadout(ov.readouts, k, base).text,
      ]);
      const stray = strayNumbers(step.narration, spoken);
      if (stray.length > 0) problems.push(`${at}: typed number(s) ${stray.join(', ')}; speak live readouts only`);
      if (step.narration.length > 320) problems.push(`${at}: narration is ${step.narration.length} characters (max 320)`);
      if (EQUIPMENT_TAG.test(step.narration)) problems.push(`${at}: say the machine's name, not its tag`);
      if (/NaN|undefined|Infinity|—/.test(step.narration)) problems.push(`${at}: broken narration`);
    });
  }
  for (const id of claimIds) problems.push(`${ov.slug}: claims listed for a step that does not exist (${id})`);

  const story = ov.story.beats;
  if (story.length < 4 || story.length > 5) problems.push(`${ov.story.id}: ${story.length} stops (want 4 or 5)`);
  if (!same({ ...ov.baseline, ...story[0]?.inputPatch }, ov.baseline) || !same(Object.keys(story[0]?.inputPatch ?? {}).sort(), Object.keys(ov.baseline).sort())) {
    problems.push(`${ov.story.id}: the first stop must reset every control to the baseline`);
  }
  if (story.slice(1).some((b) => b.inputPatch)) problems.push(`${ov.story.id}: the story changes no control`);
  if ([...story, ...ov.followUp.beats].some((b) => b.workbenchTab)) problems.push(`${ov.slug}: a story never opens the workbench`);
  if (!story.some((b) => (b.overlays?.explode ?? 0) >= 0.5)) problems.push(`${ov.story.id}: no stop takes the machine apart`);
  if (!story.some((b) => b.viewMode === 'ghost')) problems.push(`${ov.story.id}: no stop ghosts the rest around a working part`);

  const [first, ...rest] = ov.followUp.beats;
  if (!same({ ...ov.baseline, ...first?.inputPatch }, faultInput(ov))) {
    problems.push(`${ov.followUp.id}: the first step must apply the challenge`);
  }
  if (rest.some((b) => b.inputPatch)) problems.push(`${ov.followUp.id}: only the first step changes a control`);

  const truths = scoreOverview(ov, {}).map((r) => r.truth);
  if (!truths.includes(true) || !truths.includes(false)) problems.push(`${ov.slug}: predictions need at least one yes and one no`);
  if (ov.evaluateFailures(base).severity !== 'normal') problems.push(`${ov.slug}: the baseline is not healthy`);
  const cost = ov.evaluateFailures(ov.solve(faultInput(ov)));
  if (!(cost.totalRepairUsd > 0 && cost.totalDowntimeHrs > 0)) problems.push(`${ov.slug}: the fault costs nothing, so it is not a Break-It`);
  return problems;
}
