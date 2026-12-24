/** The compressor's cases as Fix plays them. The words and their proofs live in `faultCases.ts`. */
import type { CompressorInput, CompressorResult } from '@/lib/compressor/schema';
import type { FixSet, FixSuspect } from '@/lib/fix/types';
import { COMPRESSOR_MACHINE_BLOCK } from '@/lib/machine/blocks/compressorBlock';
import { COMPRESSOR_FAULT_CASES } from './faultCases';

export const COMPRESSOR_FIX: FixSet<CompressorInput, CompressorResult> = {
  // What a pipeline is paid for moving it, not what the gas is worth.
  hour: { tonnes: (r) => r.deliveredTph, of: 'gas moved', usdPerTonne: 9 },
  inside: ['impellers', 'diffusers', 'volute', 'seals'],
  failures: COMPRESSOR_MACHINE_BLOCK.evaluateFailures,
  cases: COMPRESSOR_FAULT_CASES.map((c) => ({
    id: c.id,
    title: c.title,
    headline: c.headline,
    story: ({ seen, well }) => c.summary(seen, well),
    fault: c.faultyInput,
    repair: c.fixInput,
    culprit: c.suspects.find((s) => s.correct)!.id,
    suspects: c.suspects.map((s): FixSuspect<CompressorInput, CompressorResult> => {
      if (s.correct) return { id: s.id, label: s.label };
      return {
        id: s.id,
        label: s.label,
        ...(s.at ? { clearedBy: { partIds: [s.at], holds: s.holds } } : { wouldBe: s.ifGuilty }),
        why: ({ seen, well }) => s.says(seen, well),
      };
    }),
    diagnosis: ({ seen, well }) => c.diagnosis(seen, well),
    todo: ({ seen, well }) => c.fix(seen, well),
    finds: Object.fromEntries(Object.entries(c.finds).map(([part, say]) => [part, ({ seen, well }: { seen: CompressorResult; well: CompressorResult }) => say(seen, well)])),
    recovery: c.recovery,
  })),
};
