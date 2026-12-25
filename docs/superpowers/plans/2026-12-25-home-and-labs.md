# Home and Labs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Home and the machines page one clear job each, so neither repeats the other: Home says what to do now, Labs shows everywhere you can go.

**Architecture:** Two pure rule files decide what each screen shows (`nextStep.ts`, `labsView.ts`) and are checked without a browser. The `Plants` tab becomes `Labs` at `/labs`, one page for guests and signed-in students, replacing two pages that were nearly the same. Home loses its plant pictures and machine list and gains one big next step.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind, Bun validators (`scripts/validate-*.ts`, `node:assert`). No new packages.

**Agreed with Michael on 25 Dec 2026.** Not to be built before the hackathon closes (25 Dec, 22:00 GMT): the video is filmed from the live site.

## The two screens

| | Home, "What should I do now?" | Labs, "Where can I go?" |
|---|---|---|
| 1 | Greeting and the week's dots | Two whole plants, small, side by side |
| 2 | One big next step, one button | One row of filters: All, Power station, Glycol plant, Others |
| 3 | Only today: Predict, tonight's city, the shift | Every machine as a picture card, at once |
| 4 | At your plant: one line on what it did while you were away | |
| Never | A list of plants or machines | "Carry on", groups to open, a second kind of filter |

`Me` stays as it is ("How far have I got?"); only its link changes.

## Global Constraints

- Plain everyday words. Machines go by name, never by code (`validate:front-door` checks it).
- Every number on screen is computed. No typed durations or counts.
- Home must not load a solver: nothing in it may import `power/evening.ts`, `power/runner.ts`, `power/share.ts`, `plant/solver.ts` or a lab's data.
- Colours only from `src/lib/design/tokens.ts`; dark and light both work; no blur over pictures on phones.
- Phone first: check 390 × 844 and 1366 × 768. Touch targets at least 40 px high.
- Windows PowerShell 5.1: chain with `;`, never `&&`.
- Files under `src/components/home/**` and `src/components/labs/**` belong to the session "Batch 2 planning". Agree with it who builds before Task 1.
- Commits end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Files

| File | What it does |
|---|---|
| Create `src/lib/home/labsView.ts` | Which machines each filter shows, their order and their quiet line |
| Create `src/lib/home/nextStep.ts` | The one thing Home offers |
| Create `src/lib/power/best.ts`, `src/lib/plant/dayKey.ts` | Tonight's evening number, the best score and the shared day, without a solver |
| Create `src/components/labs/LabsScreen.tsx` | The Labs page |
| Create `src/components/home/NextStepCard.tsx`, `TodayStrip.tsx`, `WhileAway.tsx` | Home's three parts |
| Modify `src/components/labs/LabCard.tsx` | A small size for two cards across, and a progress line |
| Modify `src/components/home/{HomeScreen,Greeting,ProgressPanel}.tsx`, `src/components/app/AppTabBar.tsx`, `src/components/power/PowerArena.tsx` | New layout, new tab, new links |
| Modify `src/lib/home/{carryOn,totals,useMachineProgress}.ts`, `src/lib/power/{runner,share}.ts` | The next case's name; the two moved functions |
| Modify `src/app/labs/page.tsx`, `next.config.ts`, `public/sw.js`, `scripts/validate-{front-door,offline}.ts`, `AGENTS.md` | One page, one redirect, the checks |
| Delete `src/app/plants/`, `src/components/home/{PlantsScreen,CarryOn,HomePlantCard,TodayCard}.tsx`, `src/components/labs/{LabsGallery,MachinePicker}.tsx` | What the new screens replace |

Kept on purpose: `labsByJob` and `namesOf` in `equipmentRegistry.ts`. The menu inside every lab (`LabSwitcher.tsx`) uses them.

---

### Task 1: The rules for Labs

**Files:** Create `src/lib/home/labsView.ts` · Test `scripts/validate-front-door.ts`

**Interfaces:**
- Consumes: `carryLine`, `carryOn`, `carryState`, `MachineProgress` from `carryOn.ts`; `EquipmentCatalogEntry`.
- Produces: `LabFilter`, `LAB_FILTERS`, `PLANT_GROUPS`, `isLabFilter(v: string | null)`, `labTiles(filter, labs, progress | null): LabTile[]` with `LabTile = { lab, note?, done }`.

- [ ] **Step 1: Write the failing checks.** Add these imports and checks to `scripts/validate-front-door.ts`, after the check named "machines go by name, never by code".

```ts
import { isLabFilter, LAB_FILTERS, labTiles, PLANT_GROUPS } from '../src/lib/home/labsView';
import { PLANT_MACHINES, plantMachineCard } from '../src/lib/plant/machineCards';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';
import { solvePlant } from '../src/lib/plant/solver';
import { powerCard } from '../src/lib/power/cards';
import { POWER_MACHINES } from '../src/lib/power/layout';
import { solveStation, STATION_BASELINE } from '../src/lib/power/station';

await check('each plant on Labs holds exactly the machines you can open from inside it', () => {
  const station = solveStation(STATION_BASELINE);
  const plant = solvePlant(BASELINE_PLANT_INPUT);
  const linked = {
    power: POWER_MACHINES.map((id) => powerCard(id, station).lab),
    glycol: PLANT_MACHINES.map((id) => plantMachineCard(id, plant, '').lab),
  };
  for (const g of PLANT_GROUPS) {
    const want = [...new Set(linked[g.id].filter((h): h is string => h !== null))].sort();
    assert.deepEqual(g.machines.map((m) => `/lab/${m.slug}`).sort(), want, g.name);
  }
});
await check('no lab is lost: All shows every one, and each is in a plant or under Others', () => {
  const labs = liveLabs();
  const slugs = (f: Parameters<typeof labTiles>[0]) => labTiles(f, labs, null).map((t) => t.lab.slug);
  assert.deepEqual(slugs('all').sort(), labs.map((l) => l.slug).sort());
  assert.deepEqual([...new Set([...slugs('power'), ...slugs('glycol'), ...slugs('others')])].sort(), labs.map((l) => l.slug).sort());
  assert.equal(slugs('others').some((s) => slugs('power').includes(s) || slugs('glycol').includes(s)), false);
  assert.ok(LAB_FILTERS.every((f) => isLabFilter(f.id) && slugs(f.id).length > 0));
  assert.equal(isLabFilter('heat'), false);
});
await check('All puts what was started first; a plant keeps its own order and its own names', () => {
  const labs = liveLabs();
  const progress = labs.map((l) => machine(l.slug, l.slug === 'decanter' ? 3 : 0, 0, l.slug === 'decanter' ? 1 : null));
  const all = labTiles('all', labs, progress);
  assert.equal(all[0].lab.slug, 'decanter');
  assert.equal(all[0].note, '3 of 6 cases solved');
  assert.equal(all[0].done, 0.25);
  assert.equal(all[1].note, 'New');
  const power = labTiles('power', labs, progress);
  assert.equal(power[0].lab.slug, 'boiler');
  assert.equal(power.find((t) => t.lab.slug === 'heat-exchanger')!.note, 'Its condenser');
});
```

The first check is the important one: a plant's filter can never drift from the labs you can open inside that plant.

- [ ] **Step 2: Run it.** `bun scripts/validate-front-door.ts` · Expected: FAIL, cannot find module `labsView`.

- [ ] **Step 3: Write `src/lib/home/labsView.ts`.**

```ts
/** The Labs screen's one filter: which machines stand in which plant. Pure rules, checked in `validate:front-door`. */
import type { EquipmentCatalogEntry } from '@/lib/arena/types';
import { carryLine, carryOn, carryState, type MachineProgress } from './carryOn';

export type LabFilter = 'all' | 'power' | 'glycol' | 'others';

interface PlantGroup {
  id: 'power' | 'glycol';
  name: string;
  line: string;
  href: string;
  poster: string;
  /** The machines in it, in the order things flow, and what this plant calls one that goes by another name there. */
  machines: ReadonlyArray<{ slug: string; as?: string }>;
}

export const PLANT_GROUPS: readonly PlantGroup[] = [
  {
    id: 'power', name: 'Power station', line: 'Run it for one evening', href: '/power', poster: 'px-poster-power',
    machines: [
      { slug: 'boiler' }, { slug: 'turbine' }, { slug: 'generator' },
      { slug: 'heat-exchanger', as: 'Its condenser' }, { slug: 'cooling-tower' }, { slug: 'pump', as: 'Its feed pump' },
    ],
  },
  {
    id: 'glycol', name: 'Glycol plant', line: 'From feed tank to product tank', href: '/plant', poster: 'px-poster-overview',
    machines: [
      { slug: 'pump', as: 'Its feed pump' }, { slug: 'cstr', as: 'Its reactor' }, { slug: 'heat-exchanger', as: 'Its cooler' },
      { slug: 'flash-drum' }, { slug: 'distillation' },
    ],
  },
];

export const LAB_FILTERS: ReadonlyArray<{ id: LabFilter; label: string }> = [
  { id: 'all', label: 'All' },
  ...PLANT_GROUPS.map((g) => ({ id: g.id, label: g.name })),
  { id: 'others', label: 'Others' },
];
export const isLabFilter = (v: string | null): v is LabFilter => LAB_FILTERS.some((f) => f.id === v);

export interface LabTile {
  lab: EquipmentCatalogEntry;
  /** The quiet line under the name; undefined until this device's memory is read. */
  note?: string;
  /** Share of its cases and questions done, 0 to 1. */
  done: number;
}

/**
 * What the grid shows. "All" and "Others" put what was started first; a plant keeps the order things flow through it.
 * `progress` is null on the server and until the page is live.
 */
export function labTiles(filter: LabFilter, labs: readonly EquipmentCatalogEntry[], progress: readonly MachineProgress[] | null): LabTile[] {
  const of = new Map(progress?.map((p) => [p.slug, p]));
  const tile = (lab: EquipmentCatalogEntry, as?: string): LabTile => {
    const p = of.get(lab.slug);
    if (!p) return { lab, note: as, done: 0 };
    const state = carryState(p);
    return {
      lab,
      note: state === 'new' ? (as ?? 'New') : carryLine(p),
      done: state === 'new' || state === 'opened' ? 0 : (p.solved + p.answered) / (p.cases + p.questions),
    };
  };
  const group = PLANT_GROUPS.find((g) => g.id === filter);
  if (group) {
    return group.machines.flatMap(({ slug, as }) => {
      const lab = labs.find((l) => l.slug === slug);
      return lab ? [tile(lab, as)] : [];
    });
  }
  const placed = new Set(PLANT_GROUPS.flatMap((g) => g.machines.map((m) => m.slug)));
  const shown = filter === 'others' ? labs.filter((l) => !placed.has(l.slug)) : labs;
  if (!progress) return shown.map((l) => tile(l));
  const rank = new Map(carryOn(progress, progress.length).map((p, i) => [p.slug, i]));
  return [...shown].sort((a, b) => (rank.get(a.slug) ?? 99) - (rank.get(b.slug) ?? 99)).map((l) => tile(l));
}
```

- [ ] **Step 4: Run it again.** Expected: all checks pass. (These rules and checks were run on 25 Dec against the real catalogue and passed.)

- [ ] **Step 5: Commit.** `git add src/lib/home/labsView.ts scripts/validate-front-door.ts; git commit -m "feat(labs): which machines each filter shows"`

---

### Task 2: The Labs page

**Files:** Modify `src/components/labs/LabCard.tsx`, `src/app/labs/page.tsx`, `src/components/app/AppTabBar.tsx`, `next.config.ts`, `public/sw.js`, `scripts/validate-offline.ts`, `scripts/validate-front-door.ts`, `src/components/home/ProgressPanel.tsx`, `src/components/home/CarryOn.tsx`, `src/components/power/PowerArena.tsx` · Create `src/components/labs/LabsScreen.tsx` · Delete `src/app/plants/`, `PlantsScreen.tsx`, `LabsGallery.tsx`

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces: `LabsScreen({ totals })`; `LabCard` gains `small?: boolean` and `done?: number`; the tab id `'labs'` replaces `'plants'`.

- [ ] **Step 1: Write the failing check** in `scripts/validate-front-door.ts`, and take `'/plants'` out of the list in "other pages are never redirected":

```ts
await check('the old Plants address still works, and leads to Labs', async () => {
  const { default: config } = await import('../next.config');
  assert.deepEqual(await config.redirects!(), [{ source: '/plants', destination: '/labs', permanent: true }]);
});
```

- [ ] **Step 2: Run it.** `bun scripts/validate-front-door.ts` · Expected: FAIL, `config.redirects is not a function`.

- [ ] **Step 3: Redirect the old address.** In `next.config.ts`, after `reactStrictMode: true,`:

```ts
  // "Plants" became "Labs" in December 2026; installed apps and shared links still ask for the old name.
  redirects: async () => [{ source: "/plants", destination: "/labs", permanent: true }],
```

- [ ] **Step 4: Rename the tab.** In `AppTabBar.tsx`: `{ id: 'labs', href: '/labs', label: 'Labs', Icon: LayoutGrid },` and change the comment to "Home · Labs · Me".

- [ ] **Step 5: Give `LabCard` a small size and a progress line.** Add the two props and use them:

```tsx
  /** Two across on a phone: a smaller name and no arrow there. */
  small?: boolean;
  /** Share done, 0 to 1: a thin line along the bottom. */
  done?: number;
```

```tsx
      <span className={`relative mt-auto flex items-end justify-between gap-3 ${small ? 'p-3 sm:p-5' : 'p-5'}`}>
        <span className="min-w-0">
          <span className={`font-display block font-medium leading-tight ${small ? 'text-[16px] sm:text-[1.35rem]' : 'text-[1.5rem]'}`}>{lab.shortTitle}</span>
          {note && (
            <span className={`mt-1 block ${small ? 'text-[12.5px] sm:text-[13.5px]' : 'text-[13.5px]'}`} style={{ color: C.textSecondary }}>
              {note}
            </span>
          )}
        </span>
        <span className={`px-icon-btn h-10 w-10 shrink-0 ${small ? '!hidden sm:!inline-flex' : ''}`} style={{ color: C.textPrimary }}>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </span>
      {done > 0 && (
        <span className="absolute inset-x-0 bottom-0 h-[3px] origin-left" style={{ backgroundColor: C.accentPrimary, transform: `scaleX(${done})` }} aria-hidden="true" />
      )}
```

Defaults: `small = false`, `done = 0`. The cover page uses `LabCard` without them and must look the same as before.

- [ ] **Step 6: Write `src/components/labs/LabsScreen.tsx`.**

```tsx
'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AccountButton } from '@/components/account/AccountButton';
import { AppHeader, AppTabBar } from '@/components/app/AppTabBar';
import { ACCOUNTS_ENABLED, accountHint, accountHintServer, subscribeAccountHint } from '@/lib/account/state';
import { liveLabs } from '@/lib/arena/equipmentRegistry';
import { C } from '@/lib/design/tokens';
import type { MachineTotals } from '@/lib/home/carryOn';
import { isLabFilter, LAB_FILTERS, labTiles, PLANT_GROUPS, type LabFilter } from '@/lib/home/labsView';
import { useMachineProgress } from '@/lib/home/useMachineProgress';
import { LabCard } from './LabCard';

/** The filter in use, kept for this visit: coming back from a lab finds the page as it was. */
const KEY = 'processx.labs.filter';
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const read = (): LabFilter => {
  try {
    const saved = sessionStorage.getItem(KEY);
    return isLabFilter(saved) ? saved : 'all';
  } catch {
    return 'all';
  }
};
function choose(next: LabFilter) {
  try {
    sessionStorage.setItem(KEY, next);
  } catch {
    // Without storage the page simply opens on All.
  }
  listeners.forEach((l) => l());
}

/** Everywhere you can go: two whole plants, then every machine as a picture, with one row of filters. */
export function LabsScreen({ totals }: { totals: readonly MachineTotals[] }) {
  const filter = useSyncExternalStore(subscribe, read, () => 'all' as const);
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  const tiles = labTiles(filter, liveLabs(), useMachineProgress(totals));

  return (
    <div className="min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-12" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <AppHeader active="labs" />
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 pb-2 pt-4 lg:max-w-[1240px] lg:px-8 lg:pt-7">
        <h1 className="text-[24px] font-bold tracking-tight lg:text-[30px] lg:leading-none">Labs</h1>
        <span className="lg:hidden">
          <AccountButton />
        </span>
      </header>
      <main className="mx-auto max-w-3xl px-5 lg:max-w-[1240px] lg:px-8">
        <div className="mt-2 grid grid-cols-2 gap-2.5 sm:gap-3">
          {PLANT_GROUPS.map((p) => (
            <Link
              key={p.id}
              href={p.href}
              className="px-lab-card focus-ring group relative flex h-[104px] flex-col justify-end overflow-hidden rounded-[20px] p-3 sm:h-[132px] sm:p-4"
            >
              <span className={`px-card-art absolute inset-0 ${p.poster}`} aria-hidden="true" />
              <span className="px-card-shade absolute inset-0" aria-hidden="true" />
              <span className="relative flex items-end justify-between gap-2">
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold leading-tight sm:text-[18px]">{p.name}</span>
                  <span className="mt-0.5 hidden truncate text-[13px] sm:block" style={{ color: C.textSecondary }}>{p.line}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" style={{ color: C.accentPrimary }} aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>

        <div role="group" aria-label="Show machines from" className="no-scrollbar -mx-5 mt-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:px-0">
          {LAB_FILTERS.map((f) => {
            const on = f.id === filter;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => choose(f.id)}
                aria-pressed={on}
                className="focus-ring h-10 shrink-0 rounded-full border px-4 text-[14px] font-semibold transition-colors"
                style={{ borderColor: on ? C.accentPrimary : C.glassBorder, backgroundColor: on ? C.accentPrimary : 'transparent', color: on ? C.onAccentPrimary : C.textPrimary }}
              >
                {f.label}
              </button>
            );
          })}
        </div>
        <p className="sr-only" aria-live="polite">{tiles.length} machines</p>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          {tiles.map(({ lab, note, done }) => (
            <LabCard key={lab.slug} lab={lab} note={note} done={done} small arrives={false} locked={ACCOUNTS_ENABLED && !hint && lab.access === 'account'} />
          ))}
        </div>
      </main>
      <AppTabBar active="labs" />
    </div>
  );
}
```

Guests get the same tabs. For them `Home` leads to the front page, because the proxy already sends a guest there, so nobody meets a dead end and nothing on the page changes once the account is known.

- [ ] **Step 7: Use it.** `src/app/labs/page.tsx`: import and return `<LabsScreen totals={machineTotals()} />`; description: "Two whole plants and every machine in them, as 3D labs you can take apart, run and break." Delete `src/app/plants/`, `PlantsScreen.tsx` and `LabsGallery.tsx`.

- [ ] **Step 8: Point the links at it.** Change `/plants` to `/labs` in `ProgressPanel.tsx:71`, `CarryOn.tsx:22` and `:51` (that file goes in Task 4), and in `PowerArena.tsx` (`aria-label="Back to the labs"`). Remove `'/plants',` from `WARM_ROUTES` in `public/sw.js` and in `scripts/validate-offline.ts`. Do not touch `/api/account/plants`: those are a student's saved plants.

- [ ] **Step 9: Check.** `bun scripts/validate-front-door.ts; bun scripts/validate-offline.ts; npx tsc --noEmit` · Expected: all pass. Then search for `'/plants'` and `"/plants"` in `src`: only `/api/account/plants` may be left.

- [ ] **Step 10: Look at it** at 390 × 844 and 1366 × 768, dark and light. It is right when: four machine pictures show on a phone without scrolling; each filter shows 11, 6, 5 and 2 machines; coming back from a lab keeps the filter; `/plants` lands on `/labs`; the cover's lab cards have not changed.

- [ ] **Step 11: Commit.** `git add -A; git commit -m "feat(labs): one Labs page, every machine as a picture, one row of filters"`

---

### Task 3: The rules for Home

**Files:** Create `src/lib/home/nextStep.ts`, `src/lib/power/best.ts`, `src/lib/plant/dayKey.ts` · Modify `src/lib/home/{carryOn,totals,useMachineProgress}.ts`, `src/lib/power/{runner,share}.ts`, `src/lib/plant/shift.ts` · Test `scripts/validate-front-door.ts`

**Interfaces:**
- Produces: `CaseName { id, title, headline }`; `MachineTotals.caseList?`; `MachineProgress.nextCase?`; `nextStep(facts: NextStepFacts): NextStep` with `NextStep = { over, title, line, action, href, art }`; `eveningForDay`, `readBest`, `saveBest` from `power/best.ts`.

- [ ] **Step 1: Write the failing checks.** Import `nextStep` from `../src/lib/home/nextStep`, `getEquipmentBySlug` from the registry and `readFileSync` from `node:fs`, then add:

```ts
await check('Home names one next step for every kind of visitor', () => {
  const at = (progress: ReturnType<typeof machine>[], metPlant = true) => nextStep({ progress, metPlant, machine: (s) => ({ name: getEquipmentBySlug(s)!.shortTitle, href: `/lab/${s}` }) });
  assert.equal(at([machine('pump', 0, 0, null)], false).href, '/plant');
  assert.equal(at([]).href, '/plant');
  assert.equal(at([machine('pump', 0, 0, null)]).href, '/lab/pump');
  const nextCase = { id: 'x', title: 'Gravel in the casing', headline: 'It sounds as if it is pumping stones.' };
  const going = at([{ ...machine('pump', 5, 0, 1), nextCase }, machine('boiler', 0, 0, null)]);
  assert.deepEqual([going.over, going.title, going.href], ['Centrifugal Pump · 1 case left', 'Gravel in the casing', '/lab/pump?mode=autopsy']);
  assert.equal(at([{ ...machine('pump', 0, 0, 5), nextCase }]).title, 'Gravel in the casing');
  const proving = at([machine('pump', 6, 4, 1)]);
  assert.deepEqual([proving.href, proving.line.slice(0, 16)], ['/lab/pump?mode=quiz', '2 questions left']);
  assert.equal(at([machine('pump', 6, 6, 1)]).action, 'Try for less');
});

await check('every lab hands Home its cases by name', () => {
  for (const t of machineTotals()) {
    assert.equal(t.caseList?.length, t.cases, t.slug);
    for (const c of t.caseList!) assert.ok(c.id && c.title && c.headline, `${t.slug}/${c.id}`);
  }
});
await check('Home never loads a solver to say what today holds', () => {
  for (const f of ['src/lib/power/best.ts', 'src/lib/plant/dayKey.ts']) assert.doesNotMatch(readFileSync(f, 'utf8'), /^import/m, f);
});
```

Delete the four `nextLine` assertions; Step 6 removes that function. Keep the `progressSum` ones.

- [ ] **Step 2: Run it.** Expected: FAIL, cannot find module `nextStep`.

- [ ] **Step 3: Extend the types** in `carryOn.ts`:

```ts
export interface CaseName {
  id: string;
  title: string;
  headline: string;
}
```

Add `caseList?: ReadonlyArray<CaseName>;` ("Its cases in order, so Home can name the next one.") to `MachineTotals`, and `nextCase?: CaseName;` ("The first case not solved yet.") to `MachineProgress`.

- [ ] **Step 4: Fill them.** In `totals.ts`:

```ts
import type { CaseName, MachineTotals } from './carryOn';

const LABS: ReadonlyArray<[slug: string, fix: { cases: ReadonlyArray<CaseName> }, prove: readonly unknown[]]> = [
```

```ts
export const machineTotals = (): MachineTotals[] =>
  LABS.map(([slug, fix, prove]) => ({
    slug,
    cases: fix.cases.length,
    questions: prove.length,
    caseList: fix.cases.map(({ id, title, headline }) => ({ id, title, headline })),
  }));
```

In `useMachineProgress.ts`, inside `totals.map`:

```ts
        totals.map(({ caseList, ...t }): MachineProgress => {
          const solved = solvedCases(t.slug);
          return {
            ...t,
            solved: Object.keys(solved).length,
            answered: Object.keys(proveAnswers(t.slug)).length,
            openedAt: walkthroughOfferedAt(t.slug),
            nextCase: caseList?.find((c) => !(c.id in solved)),
          };
        }),
```

- [ ] **Step 5: Write `src/lib/home/nextStep.ts`.**

```ts
/** Home's one big card: the most useful thing to do now. Pure rules, checked in `validate:front-door`. */
import { carryOn, carryState, type MachineProgress } from './carryOn';

export interface NextStep {
  /** Small line above: which machine, and how far. */
  over: string;
  title: string;
  line: string;
  action: string;
  href: string;
  /** The picture's class in globals.css. */
  art: string;
}

export interface NextStepFacts {
  progress: readonly MachineProgress[];
  /** Has this device been offered the plant's story? */
  metPlant: boolean;
  machine: (slug: string) => { name: string; href: string };
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function nextStep({ progress, metPlant, machine }: NextStepFacts): NextStep {
  const next = carryOn(progress, 1)[0];
  const state = next ? carryState(next) : 'new';
  if (!next || (state === 'new' && !metPlant)) {
    return { over: 'Start here', title: 'Meet your plant with Gibbs', line: 'He walks you through every machine in it.', action: 'Start', href: '/plant', art: 'px-poster-overview' };
  }
  const { name, href } = machine(next.slug);
  const art = `px-lab-art px-lab-art-${next.slug}`;
  if (state === 'new') {
    return { over: 'New to you', title: `Open the ${name.toLowerCase()}`, line: 'Take it apart, run it, then break it on purpose.', action: 'Open it', href, art };
  }
  if (state === 'finished') {
    return { over: 'Every machine is solved', title: `Mend the ${name.toLowerCase()} for less`, line: 'Solve one of its cases again, with fewer checks.', action: 'Try for less', href: `${href}?mode=autopsy`, art };
  }
  const cases = next.cases - next.solved;
  if (cases > 0) {
    return {
      over: `${name} · ${count(cases, 'case')} left`,
      title: next.nextCase?.title ?? 'A case is waiting',
      line: next.nextCase?.headline ?? 'Find what is wrong, and mend it.',
      action: 'Open the case', href: `${href}?mode=autopsy`, art,
    };
  }
  return { over: `${name} · every case solved`, title: `Prove you know the ${name.toLowerCase()}`, line: `${count(next.questions - next.answered, 'question')} left. Say what it will do before it does it.`, action: 'Answer', href: `${href}?mode=quiz`, art };
}
```

`?mode=autopsy` opens Fix and `?mode=quiz` opens Prove; all four lab screens already read it.

- [ ] **Step 6: Remove `nextLine`** from `carryOn.ts`. The card says it better. In `Greeting.tsx` drop the `<p>`, the `totals` prop and the unused imports, leaving the greeting and the name.

- [ ] **Step 7: Make `src/lib/power/best.ts`.** Move `EPOCH_DAY` and `eveningForDay` out of `share.ts`, and `BEST_KEY`, `readBest` and `saveBest` out of `runner.ts`, unchanged. Start the file with:

```ts
/** Which evening is tonight's, and the best minutes of light on this device. Apart from the game, so Home can ask without loading it. */
```

Move `utcDayKey` the same way, out of `src/lib/plant/shift.ts` into a new `src/lib/plant/dayKey.ts` (`/** The day everybody shares. Apart from the shift, which brings a solver with it. */`), with `export { utcDayKey } from './dayKey';` left in `shift.ts` (import it there too if the file uses it). `TodayCard` loads that solver on Home today; this ends it.

Then re-export so nothing else changes: in `share.ts` `export { EPOCH_DAY, eveningForDay } from './best';` and in `runner.ts` `export { readBest, saveBest } from './best';`.

- [ ] **Step 8: Check.** `bun scripts/validate-front-door.ts; bun scripts/validate-power.ts; npx tsc --noEmit` · Expected: all pass.

- [ ] **Step 9: Commit.** `git add -A; git commit -m "feat(home): the rule for one next step"`

---

### Task 4: The Home page

**Files:** Create `src/components/home/{NextStepCard,TodayStrip,WhileAway}.tsx` · Modify `src/components/home/HomeScreen.tsx`, `src/app/globals.css`, `AGENTS.md` · Delete `CarryOn.tsx`, `HomePlantCard.tsx`, `TodayCard.tsx`, `src/components/labs/MachinePicker.tsx`

**Interfaces:** Consumes Task 3's `nextStep`, `eveningForDay`, `readBest`.

- [ ] **Step 1: Write `NextStepCard.tsx`.** It keeps its size while the device's memory is read, so nothing below it moves.

```tsx
'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getEquipmentBySlug } from '@/lib/arena/equipmentRegistry';
import { walkthroughOffered } from '@/lib/arena/walkthroughSeen';
import { C } from '@/lib/design/tokens';
import type { MachineTotals } from '@/lib/home/carryOn';
import { nextStep } from '@/lib/home/nextStep';
import { useMachineProgress } from '@/lib/home/useMachineProgress';

const noopSubscribe = () => () => undefined;
const SIZE = 'relative flex h-[300px] flex-col justify-end overflow-hidden rounded-3xl p-5 lg:h-[clamp(300px,calc(100dvh-400px),460px)] lg:p-8';

/** The one thing to do now: a picture, a line and a button. */
export function NextStepCard({ totals }: { totals: readonly MachineTotals[] }) {
  const progress = useMachineProgress(totals);
  const metPlant = useSyncExternalStore(noopSubscribe, () => walkthroughOffered('pg'), () => true);
  if (!progress) return <div className={SIZE} style={{ backgroundColor: C.bgElevated }} aria-hidden="true" />;
  const step = nextStep({
    progress,
    metPlant,
    machine: (slug) => {
      const lab = getEquipmentBySlug(slug);
      return { name: lab?.shortTitle ?? 'Machine', href: lab?.href ?? '/labs' };
    },
  });
  return (
    <Link href={step.href} aria-labelledby="next-title" className={`px-lab-card focus-ring group ${SIZE}`}>
      <span className={`px-card-art absolute inset-0 ${step.art}`} aria-hidden="true" />
      <span className="px-card-shade absolute inset-0" aria-hidden="true" />
      <span className="relative block text-[13px] font-semibold lg:text-[14px]" style={{ color: C.accentPrimary }}>{step.over}</span>
      <span id="next-title" className="font-display relative mt-1 block text-[26px] font-medium leading-tight lg:text-[38px]">{step.title}</span>
      <span className="relative mt-1.5 block text-[14.5px] lg:text-[16px]" style={{ color: C.textSecondary }}>{step.line}</span>
      <span className="relative mt-4 inline-flex h-12 items-center gap-2 self-start rounded-full px-6 text-[15px] font-extrabold" style={{ backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}>
        {step.action}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </span>
    </Link>
  );
}
```

- [ ] **Step 2: Write `TodayStrip.tsx`.** Predict keeps its real question, which is what makes people tap.

```tsx
'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';
import { utcDayKey } from '@/lib/plant/dayKey';
import { localShiftBest } from '@/lib/plant/shiftStore';
import { eveningForDay, readBest } from '@/lib/power/best';
import { PREDICT_BANK } from '@/lib/predict/bank';
import { dailyQuestions } from '@/lib/predict/schedule';
import { squares } from '@/lib/predict/scoring';
import { readRecord } from '@/lib/predict/store';

const noopSubscribe = () => () => undefined;

/** What today holds, as one string so an unchanged answer is the same value each time React asks. */
function today(): string {
  const now = Date.now();
  const day = utcDayKey(now);
  const record = readRecord(day);
  const first = dailyQuestions(day)[0];
  return JSON.stringify({
    question: PREDICT_BANK.find((t) => t.id === first.templateId)!.change(first.value),
    bands: record?.completedAt != null ? record.bands : null,
    light: readBest(eveningForDay(now)),
    shift: localShiftBest(day)?.score ?? null,
  });
}
interface Today {
  question: string;
  bands: Parameters<typeof squares>[0] | null;
  light: number | null;
  shift: number | null;
}

function Tile({ href, name, line, className = '' }: { href: string; name: string; line: string; className?: string }) {
  return (
    <Link href={href} className={`px-lab-card focus-ring flex min-h-[92px] flex-col justify-between gap-2 rounded-[20px] p-4 ${className}`}>
      <span className="text-[15px] font-bold">{name}</span>
      <span className="text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>{line}</span>
    </Link>
  );
}

/** Three things that are new every day, the same for everyone. */
export function TodayStrip() {
  const raw = useSyncExternalStore(noopSubscribe, today, () => null);
  const t = raw ? (JSON.parse(raw) as Today) : null;
  return (
    <section aria-labelledby="today-title" className="mt-6">
      <h2 id="today-title" className="text-[16px] font-bold">Only today</h2>
      <div className="mt-2 grid grid-cols-2 gap-2.5 lg:grid-cols-[1.4fr_1fr_1fr] lg:gap-4">
        <Tile href="/predict" name="Predict" line={!t ? '' : t.bands ? `Done ${squares(t.bands)}` : t.question} className="col-span-2 lg:col-span-1" />
        <Tile href="/power" name="Tonight’s city" line={!t ? '' : t.light === null ? 'Keep it lit' : `Your best: ${Math.round(t.light)} minutes of light`} />
        <Tile href="/plant?open=shift" name="The shift" line={!t ? '' : t.shift === null ? 'One upset at your plant' : `Your score: ${Math.round(t.shift)}`} />
      </div>
    </section>
  );
}
```

- [ ] **Step 3: Write `WhileAway.tsx`.** It is last on the page because it arrives late, once the simulation has caught up.

```tsx
'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { fmtAway, useLivingPeek } from '@/lib/plant/useLivingPeek';

/** One line of news from their own plant. Nothing at all until there is some. */
export function WhileAway() {
  const { savedAtMs, headline } = useLivingPeek();
  if (savedAtMs === null || !headline) return null;
  return (
    <section aria-labelledby="away-title" className="mt-6">
      <h2 id="away-title" className="text-[16px] font-bold">At your plant</h2>
      <Link href="/plant" className="px-lab-card focus-ring mt-2 flex items-center gap-3 rounded-[20px] p-4">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold">It ran for {fmtAway(Date.now() - savedAtMs)}</span>
          <span className="mt-0.5 block text-[13.5px]" style={{ color: C.textSecondary }}>{headline}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0" style={{ color: C.textMuted }} aria-hidden="true" />
      </Link>
    </section>
  );
}
```

- [ ] **Step 4: Put them on `HomeScreen.tsx`.** Replace the whole `<main>`; delete the imports it no longer uses; change the comment to "Home for someone signed in: the one thing to do now, and what today holds."

```tsx
      <main className="mx-auto max-w-md px-5 lg:max-w-[1240px] lg:px-8">
        <div className="lg:mt-6 lg:flex lg:items-end lg:justify-between">
          <Greeting name={firstName} />
          <HomeWeek />
        </div>
        <NextStepCard totals={totals} />
        <TodayStrip />
        <WhileAway />
      </main>
```

- [ ] **Step 5: Delete** `CarryOn.tsx`, `HomePlantCard.tsx`, `TodayCard.tsx` and `MachinePicker.tsx`, and change the check "every machine is in exactly one group, and twenty-four take no more room than eight" to say it guards the menu inside a lab, which is now its only user.

- [ ] **Step 6: Check.** `bun scripts/validate-front-door.ts; bun scripts/validate-predict.ts; npx tsc --noEmit; npx eslint src/components/home src/components/labs src/lib/home` · Expected: all pass.

- [ ] **Step 7: Look at it** as four people, at both sizes, dark and light: brand new (Meet your plant with Gibbs); one case into the compressor (its next case by name, and the button opens Fix); every case solved but not proved (Prove); everything finished (Mend for less). Also after playing the evening, Predict and the shift, when all three tiles say how it went. Nothing may jump while the page loads.

- [ ] **Step 8: Update `AGENTS.md`** (the routes line: `/labs` instead of `/plants`; add `nextStep.ts` and `labsView.ts` under `src/lib/`). Commit: `git add -A; git commit -m "feat(home): one next step, today, and news from your plant"`

---

### Task 5: Real pictures for the three new machines

**Files:** Create `public/hero/lab-{turbine,generator,cooling-tower}-{light,dark}.webp` · Modify `src/app/globals.css`

The Labs page is all pictures, and these three have drawn stand-ins. **Ask Michael first:** a capture run makes the laptop slow. Close other browsers, and check that no capture process is left behind.

- [ ] **Step 1: Capture.** Read the header of `scripts/capture-lab-cards.mjs`, start one server, then run it with `LABS=turbine,generator,cooling-tower` and `BASE_URL` set. Expected: six files in `public/hero`.
- [ ] **Step 2: Look at all six** beside the pump's: the same distance, the machine whole, no label or button in the shot.
- [ ] **Step 3: Replace the drawn classes** at "Drawn stand-ins until the cards have captured pictures" in `globals.css`:

```css
.px-lab-art-turbine { background-image: url(/hero/lab-turbine-light.webp); }
.dark .px-lab-art-turbine { background-image: url(/hero/lab-turbine-dark.webp); }
.px-lab-art-generator { background-image: url(/hero/lab-generator-light.webp); }
.dark .px-lab-art-generator { background-image: url(/hero/lab-generator-dark.webp); }
.px-lab-art-cooling-tower { background-image: url(/hero/lab-cooling-tower-light.webp); }
.dark .px-lab-art-cooling-tower { background-image: url(/hero/lab-cooling-tower-dark.webp); }
```

- [ ] **Step 4: Check and commit.** `bun scripts/validate-offline.ts`, then `git add -A; git commit -m "feat(labs): real pictures of the turbine, generator and cooling tower"`

---

## Left out on purpose

- **A search box.** Eleven machines fit on two screens of a phone. Add one at about twenty.
- **Filtering by what machines do.** Two ways to sort make people stop and think. The menu inside a lab still groups that way.
- **A bigger change to Me.** It repeats nothing once Home has no machine list.

## Known limits

- Someone who opens `/labs` straight from a link sees the catalogue order for a moment, then what they started moves to the front. Moving between tabs does not show this. Today's page does the same.
- Tasks 1 to 3 change nothing a visitor sees on Home. Task 2 can go live on its own; Task 4 needs Task 3.
