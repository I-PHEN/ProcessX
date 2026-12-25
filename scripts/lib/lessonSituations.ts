/**
 * Every situation a lab already shows the student: its opening story, episodes, missions and Fix cases.
 * Prove must ask about something else, or it tests memory.
 */
import cstrChapters from '../../src/data/cstr/guide-chapters.json';
import hxChapters from '../../src/data/heat-exchanger/guide-chapters.json';
import columnChapters from '../../src/data/distillation/guide-chapters.json';
import { BOILER_GUIDE } from '../../src/data/boiler/guide';
import { COMPRESSOR_GUIDE } from '../../src/data/compressor/guide';
import { CSTR_DIRECTOR_SCRIPTS } from '../../src/data/cstr/director-scripts';
import { DECANTER_GUIDE } from '../../src/data/decanter/guide';
import { DISTILLATION_DIRECTOR_SCRIPTS } from '../../src/data/distillation/director-scripts';
import { FLASH_GUIDE } from '../../src/data/flash/guide';
import { HX_DIRECTOR_SCRIPTS } from '../../src/data/heat-exchanger/director-scripts';
import type { LabOverviewEntry } from '../../src/data/labOverviews';
import { PUMP_GUIDE } from '../../src/data/pump/guide';
import { BOILER_MISSIONS } from '../../src/lib/missions/boiler';
import { CSTR_MISSIONS, DISTILLATION_MISSIONS, FLASH_MISSIONS, HX_MISSIONS, PUMP_MISSIONS } from '../../src/lib/missions/catalog';
import { COMPRESSOR_MISSIONS } from '../../src/lib/missions/compressor';
import { COOLING_TOWER_GUIDE } from '../../src/data/cooling-tower/guide';
import { COOLING_TOWER_MISSIONS } from '../../src/lib/missions/coolingTower';
import { GENERATOR_GUIDE } from '../../src/data/generator/guide';
import { GENERATOR_MISSIONS } from '../../src/lib/missions/generator';
import { TURBINE_GUIDE } from '../../src/data/turbine/guide';
import { TURBINE_MISSIONS } from '../../src/lib/missions/turbine';
import { DECANTER_MISSIONS } from '../../src/lib/missions/decanter';

type Input = Record<string, unknown>;
export interface Situation {
  where: string;
  input: Input;
}

interface Script {
  title: string;
  beats: ReadonlyArray<{ title: string; inputPatch?: object }>;
}
interface Taught {
  scripts: readonly Script[];
  chapters: ReadonlyArray<{ title: string; suggestedInput?: object; specOverride?: object | null }>;
  missions: ReadonlyArray<{ title: string; setup?: object; run: { target: object } }>;
}

const TAUGHT: Record<string, Taught> = {
  cstr: { scripts: CSTR_DIRECTOR_SCRIPTS, chapters: cstrChapters.chapters, missions: CSTR_MISSIONS },
  'heat-exchanger': { scripts: HX_DIRECTOR_SCRIPTS, chapters: hxChapters.chapters, missions: HX_MISSIONS },
  distillation: { scripts: DISTILLATION_DIRECTOR_SCRIPTS, chapters: columnChapters.chapters, missions: DISTILLATION_MISSIONS },
  pump: { scripts: PUMP_GUIDE.scripts, chapters: PUMP_GUIDE.chapters, missions: PUMP_MISSIONS },
  flash: { scripts: FLASH_GUIDE.scripts, chapters: FLASH_GUIDE.chapters, missions: FLASH_MISSIONS },
  decanter: { scripts: DECANTER_GUIDE.scripts, chapters: DECANTER_GUIDE.chapters, missions: DECANTER_MISSIONS },
  boiler: { scripts: BOILER_GUIDE.scripts, chapters: BOILER_GUIDE.chapters, missions: BOILER_MISSIONS },
  compressor: { scripts: COMPRESSOR_GUIDE.scripts, chapters: COMPRESSOR_GUIDE.chapters, missions: COMPRESSOR_MISSIONS },
  turbine: { scripts: TURBINE_GUIDE.scripts, chapters: TURBINE_GUIDE.chapters, missions: TURBINE_MISSIONS },
  generator: { scripts: GENERATOR_GUIDE.scripts, chapters: GENERATOR_GUIDE.chapters, missions: GENERATOR_MISSIONS },
  'cooling-tower': { scripts: COOLING_TOWER_GUIDE.scripts, chapters: COOLING_TOWER_GUIDE.chapters, missions: COOLING_TOWER_MISSIONS },
};

export function situationsShown(lab: LabOverviewEntry): Situation[] {
  const base = lab.overview.baseline;
  const { scripts, chapters, missions } = TAUGHT[lab.dataDir];
  const out: Situation[] = [{ where: 'the opening story', input: { ...base, ...lab.overview.challenge.patch } }];
  for (const c of chapters) out.push({ where: `episode "${c.title}"`, input: { ...base, ...c.suggestedInput, ...c.specOverride } });
  for (const s of scripts) {
    let input: Input = { ...base };
    for (const b of s.beats) {
      input = { ...input, ...b.inputPatch };
      out.push({ where: `episode "${s.title}", ${b.title}`, input });
    }
  }
  for (const m of missions) out.push({ where: `mission "${m.title}"`, input: { ...base, ...m.setup } }, { where: `mission "${m.title}"`, input: { ...base, ...m.setup, ...m.run.target } });
  for (const c of lab.fix.cases) out.push({ where: `case "${c.title}"`, input: { ...base, ...c.fault } }, { where: `case "${c.title}", mended`, input: { ...base, ...c.fault, ...c.repair } });
  return out;
}

const moved = (base: Input, x: Input) => Object.keys(base).filter((k) => (typeof base[k] === 'number' && typeof x[k] === 'number' ? Math.abs((x[k] as number) - (base[k] as number)) > 0.03 * Math.max(1e-9, Math.abs(base[k] as number)) : x[k] !== undefined && x[k] !== base[k]));

/** The same controls moved the same way, by roughly as much: between half and twice as far. */
export function sameSituation(base: Input, a: Input, b: Input): boolean {
  const [ka, kb] = [moved(base, a), moved(base, b)];
  if (ka.length === 0 || ka.length !== kb.length || ka.some((k) => !kb.includes(k))) return false;
  return ka.every((k) => {
    if (typeof base[k] !== 'number') return a[k] === b[k];
    const [da, db] = [(a[k] as number) - (base[k] as number), (b[k] as number) - (base[k] as number)];
    return da * db > 0 && Math.abs(da) <= 2 * Math.abs(db) + 1e-9 && Math.abs(db) <= 2 * Math.abs(da) + 1e-9;
  });
}
