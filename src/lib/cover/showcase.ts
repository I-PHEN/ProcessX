/**
 * What the cover shows below the plant story, solved at build time with the labs' own solvers: a real
 * Fix case, what scale does to a boiler tube, and a pump at every speed. `validate:cover` checks the
 * words on the cover against these numbers.
 */
import { BOILER_OVERVIEW } from '@/data/boiler/overview';
import { B101 } from '@/lib/boiler/solver';
import { COMPRESSOR_FIX } from '@/data/compressor/fix';
import { COMPRESSOR_OVERVIEW } from '@/data/compressor/overview';
import { COMPRESSOR_PARTS } from '@/data/compressor/partNotes';
import { seenOf, usd, wrongFix, type Lab } from '@/lib/fix/cost';
import type { CompressorInput, CompressorResult } from '@/lib/compressor/schema';
import { plainNumber } from '@/lib/prove/score';
import { BASELINE_PUMP_INPUT } from '@/lib/pump/schema';
import { solvePump } from '@/lib/pump/solver';

/** Pictures of the lab with one part lit: public/hero/case-<shot>-<dark|light>.webp. */
export type CaseShot = 'compressor-whole' | 'compressor-strainer' | 'compressor-shaft' | 'compressor-valve' | 'boiler-whole' | 'boiler-tubes';

export interface ShowcaseSuspect {
  id: string;
  label: string;
  shot: CaseShot;
  guilty: boolean;
  /** What the machine says about it. */
  answer: string;
  /** What changing it for nothing would cost. */
  cost: string | null;
}

export interface PumpPoint {
  speedPct: number;
  flow: number;
  head: number;
  kW: number;
  /** Flow and head along the pump's own curve at this speed. */
  curve: Array<[number, number]>;
}

export interface Showcase {
  fix: { headline: string; bangsPerMin: number; suspects: ShowcaseSuspect[] };
  boiler: { bar: number; barClean: number; steelC: number; steelCleanC: number; limitC: number };
  pump: { points: PumpPoint[]; pipe: Array<[number, number]> };
}

const SHOT_OF: Record<string, CaseShot> = { strainer: 'compressor-strainer', speed: 'compressor-shaft', held: 'compressor-valve' };
export const PUMP_SPEEDS = Array.from({ length: 31 }, (_, i) => 70 + i);
const round = (v: number, d: number) => Number(v.toFixed(d));

export function buildShowcase(): Showcase {
  const lab: Lab<CompressorInput, CompressorResult> = {
    set: COMPRESSOR_FIX, notes: COMPRESSOR_PARTS, partIds: [], baseline: COMPRESSOR_OVERVIEW.baseline, solve: COMPRESSOR_OVERVIEW.solve,
  };
  const c = COMPRESSOR_FIX.cases[0];
  const seen = seenOf(lab, c);
  const say = { seen, well: lab.solve(lab.baseline), n: plainNumber };
  const suspects = c.suspects.map((s): ShowcaseSuspect => {
    const guilty = s.id === c.culprit;
    return {
      id: s.id, label: guilty ? 'The recycle valve was left shut' : s.label, shot: SHOT_OF[s.id], guilty,
      answer: guilty ? 'When the wheels run short of gas, this valve should open and feed them. Someone had shut it by hand for a test, and forgotten.' : (s.why?.(say) ?? ''),
      cost: guilty ? null : usd(wrongFix(lab, s).usd),
    };
  });

  const B = BOILER_OVERVIEW;
  const clean = B.solve(B.baseline);
  const scaled = B.solve({ ...B.baseline, ...B.challenge.patch });

  const pumpAt = (speedPct: number) => solvePump({ ...BASELINE_PUMP_INPUT, valveOpeningPct: 100, speedRpm: (BASELINE_PUMP_INPUT.speedRpm * speedPct) / 100 });
  const every = <T,>(list: T[], n: number) => list.filter((_, i) => i % n === 0);
  return {
    fix: { headline: c.headline, bangsPerMin: Number(/(\d+) times a minute/.exec(c.story(say))?.[1] ?? 0), suspects },
    boiler: {
      bar: round(scaled.pressureBarG, 1), barClean: round(clean.pressureBarG, 1),
      steelC: Math.round(scaled.tubeMetalC), steelCleanC: Math.round(clean.tubeMetalC), limitC: B101.metalLimitC,
    },
    pump: {
      points: PUMP_SPEEDS.map((speedPct) => {
        const r = pumpAt(speedPct);
        return { speedPct, flow: round(r.flowM3h, 1), head: round(r.headM, 1), kW: round(r.shaftPowerKW, 2), curve: every(r.curves, 5).flatMap((p): Array<[number, number]> => (p.head === null ? [] : [[round(p.q, 1), round(p.head, 1)]])) };
      }),
      pipe: every(pumpAt(100).curves, 5).map((p): [number, number] => [round(p.q, 1), round(p.system, 1)]),
    },
  };
}
