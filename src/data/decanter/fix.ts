/** The decanter's cases as Fix plays them. The words and their proofs live in `autopsyCases.ts`. */
import type { DecanterInput, DecanterResult } from '@/lib/decanter/schema';
import type { FixSet, FixSuspect } from '@/lib/fix/types';
import { DECANTER_MACHINE_BLOCK } from '@/lib/machine/blocks/decanterBlock';
import { checkDecanterRecovery, DECANTER_CASES } from './autopsyCases';
import { decanterAt } from './say';

const SOAP = { soapPpm: 5000 };
const BASE = decanterAt();
/** The tank as it would be had each innocent suspect done it, or the parts that clear them. */
const IF_GUILTY: Record<string, Pick<FixSuspect<DecanterInput, DecanterResult>, 'wouldBe' | 'clearedBy'>> = {
  'd101-soap/s1': { wouldBe: { feedFlowM3h: 9.5 } },
  'd101-soap/s3': { wouldBe: { interfaceSetPct: 60 } },
  'd101-plates/s2': { wouldBe: { dropletMicron: 95 } },
  'd101-plates/s3': { wouldBe: { tempC: 22 } },
  'd101-drops/s1': { wouldBe: { plateFoulingPct: 100 } },
  'd101-drops/s2': { wouldBe: { interfaceSetPct: 72 } },
  'd101-cold/s1': { clearedBy: { partIds: ['ti101'], holds: (seen, well) => seen.inputs.tempC < well.inputs.tempC - 20 } },
  'd101-cold/s3': { wouldBe: { plateFoulingPct: 70, feedFlowM3h: 6 } },
  'd101-flood/s1': { wouldBe: { levelValve: 'stuck_shut' } },
  'd101-flood/s2': { wouldBe: { interfaceSetPct: 75 } },
  'd101-overcorrected/s1': { wouldBe: { ...SOAP, levelValve: 'stuck_open' } },
  'd101-overcorrected/s3': { wouldBe: { ...SOAP, plateFoulingPct: 100 } },
};

export const DECANTER_FIX: FixSet<DecanterInput, DecanterResult> = {
  hour: { tonnes: (r) => (r.lightFeedM3h * r.props.rhoLightKgM3) / 1000, of: 'fuel', usdPerTonne: 250 },
  inside: ['plate_pack'],
  failures: DECANTER_MACHINE_BLOCK.evaluateFailures,
  cases: DECANTER_CASES.map((c) => ({
    id: c.id,
    title: c.title,
    headline: c.symptomHeadline,
    story: () => c.symptomSummary,
    fault: c.faultyInput,
    repair: c.fixInput,
    culprit: c.suspects.find((s) => s.correct)!.id,
    suspects: c.suspects.map((s) => (s.correct ? { id: s.id, label: s.label } : { id: s.id, label: s.label, ...IF_GUILTY[`${c.id}/${s.id}`], why: () => s.why })),
    diagnosis: () => c.faultDiagnosis,
    todo: () => c.recommendedFix,
    finds: Object.fromEntries(c.clues.map((k) => [k.targetPartId, () => k.detail])),
    recovery: [0, 1, 2].map((i) => ({
      label: checkDecanterRecovery(c, BASE).checks[i].label,
      value: (r: DecanterResult) => checkDecanterRecovery(c, r).checks[i].value,
      ok: (r: DecanterResult) => checkDecanterRecovery(c, r).checks[i].ok,
    })),
  })),
};
