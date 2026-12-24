/** The boiler's cases as Fix plays them. The words and their proofs live in `faultCases.ts`. */
import type { BoilerInput, BoilerResult } from '@/lib/boiler/schema';
import type { FixSet } from '@/lib/fix/types';
import { BOILER_MACHINE_BLOCK } from '@/lib/machine/blocks/boilerBlock';
import { BOILER_FAULT_CASES } from './faultCases';

/** Suspects the solver cannot act out, and the part that clears each of them. */
const CLEARED_AT: Record<string, readonly string[]> = {
  'b101-banging-pipes/overfull': ['gauge_glass', 'steam_drum'],
  'b101-nervous-switch/switch': ['gauge_glass', 'steam_drum'],
  'b101-quiet-night/switch': ['pressure_gauge'],
  'b101-quiet-night/relief': ['pressure_gauge', 'relief_valve'],
};

export const BOILER_FIX: FixSet<BoilerInput, BoilerResult> = {
  hour: { tonnes: (r) => r.steamKgH / 1000, of: 'steam for the plant', usdPerTonne: 80 },
  inside: ['mud_drum', 'separators', 'relief_valve'],
  failures: BOILER_MACHINE_BLOCK.evaluateFailures,
  cases: BOILER_FAULT_CASES.map((c) => ({
    id: c.id,
    title: c.title,
    headline: c.headline,
    story: ({ seen, well }) => c.summary(seen, well),
    fault: c.faultyInput,
    repair: c.fixInput,
    culprit: c.suspects.find((s) => s.correct)!.id,
    suspects: c.suspects.map((s) => {
      if (s.correct) return { id: s.id, label: s.label };
      const at = CLEARED_AT[`${c.id}/${s.id}`];
      return {
        id: s.id,
        label: s.label,
        wouldBe: s.ruledOut.ifGuilty,
        clearedBy: at && { partIds: at, holds: s.ruledOut.holds },
        why: ({ seen, well }) => s.ruledOut.says(seen, well),
      };
    }),
    diagnosis: ({ seen, well }) => c.diagnosis(seen, well),
    todo: ({ seen, well }) => c.fix(seen, well),
    finds: Object.fromEntries(c.clues.map((k) => [k.targetPartId, ({ seen, well }: { seen: BoilerResult; well: BoilerResult }) => k.detail(seen, well)])),
    recovery: c.recovery,
  })),
};
