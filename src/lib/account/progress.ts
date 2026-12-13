/**
 * The progress a signed-in engineer carries between devices, and how two copies merge. Shared by
 * the browser (what it sends) and the server (what it stores), so both agree on the rules.
 *
 * Lists only ever grow (a mission once finished stays finished), so they merge as a union.
 * What Gibbs remembers can be erased with "Forget me", so it merges by "newest change wins".
 */
import { z } from 'zod';
import { type LearnerProfile, LearnerProfileSchema } from '@/lib/gibbs/learner';

const id = z.string().trim().min(1).max(64);

export const CloudProgressSchema = z.object({
  missions: z
    .object({
      done: z.array(id).max(300).default([]),
      seenLabs: z.array(id).max(60).default([]),
    })
    .default({ done: [], seenLabs: [] }),
  tours: z.array(id).max(60).default([]),
  /** `at` is when this device last changed it (ms since 1970); null profile means "forgotten". */
  learner: z
    .object({
      profile: LearnerProfileSchema.nullable(),
      at: z.number().int().min(0).max(8_640_000_000_000),
    })
    .nullable()
    .default(null),
});

export type CloudProgress = z.infer<typeof CloudProgressSchema>;

export const EMPTY_PROGRESS: CloudProgress = {
  missions: { done: [], seenLabs: [] },
  tours: [],
  learner: null,
};

function union(a: string[], b: string[], max: number): string[] {
  const out = [...a];
  const seen = new Set(a);
  for (const x of b) {
    if (!seen.has(x)) {
      seen.add(x);
      out.push(x);
    }
  }
  return out.slice(0, max);
}

/** Merges `incoming` into `stored`. Pure, deterministic and safe to apply any number of times. */
export function mergeProgress(stored: CloudProgress, incoming: CloudProgress): CloudProgress {
  let learner = stored.learner;
  if (incoming.learner && (!learner || incoming.learner.at > learner.at)) learner = incoming.learner;
  return {
    missions: {
      done: union(stored.missions.done, incoming.missions.done, 300),
      seenLabs: union(stored.missions.seenLabs, incoming.missions.seenLabs, 60),
    },
    tours: union(stored.tours, incoming.tours, 60),
    learner,
  };
}

/** Reads whatever is stored, dropping anything that no longer fits the schema rather than failing. */
export function parseStoredProgress(raw: unknown): CloudProgress {
  const parsed = CloudProgressSchema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = <T>(schema: z.ZodType<T>, value: unknown, fallback: T): T => {
    const r = schema.safeParse(value);
    return r.success ? r.data : fallback;
  };
  return {
    missions: pick(CloudProgressSchema.shape.missions, obj.missions, EMPTY_PROGRESS.missions),
    tours: pick(CloudProgressSchema.shape.tours, obj.tours, []),
    learner: pick(CloudProgressSchema.shape.learner, obj.learner, null),
  };
}

export function sameProgress(a: CloudProgress, b: CloudProgress): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export type { LearnerProfile };
