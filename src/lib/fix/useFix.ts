'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { theName, type PartNotes } from '@/lib/arena/partNotes';
import type { ArenaMode } from '@/lib/arena/types';
import { track } from '@/lib/analytics/track';
import { justFinished } from '@/lib/feedback/moment';
import { isLabId } from '@/lib/feedback/rules';
import { recordMissedCheck } from '@/lib/gibbs/learnerMemory';
import { plainNumber } from '@/lib/prove/score';
import { bill, cheapestProof, clearingParts, expert, innocents, nextHint, NOTHING_SPENT, seenOf, type Bill, type Lab, type Spent } from './cost';
import { recordSolved, solvedCases, solvedCasesServer, subscribeFix } from './progress';
import type { FixCase, FixSet } from './types';

export interface FixHost<I, R> {
  /** The lab's slug: solved cases are kept per lab. */
  lab: string;
  set: FixSet<I, R>;
  notes: PartNotes<R>;
  partIds: readonly string[];
  baseline: I;
  solve: (input: I) => R;
  mode: ArenaMode;
  result: R;
  applyInput: (next: I) => void;
  /** So the machine comes back broken after a visit to another mode. */
  keepMachine: (input: I) => void;
  showWhole: () => void;
  setWorkbenchOpen: (open: boolean) => void;
  say: (question: string, words: string) => void;
  /** Extra set-up a lab wants when a case opens. */
  onOpenCase?: (caseId: string | null) => void;
}

export type FixPhase = 'list' | 'looking' | 'mending' | 'done';

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** One lab's fault cases: what has been checked, what it has cost, and who did it. */
export function useFix<I extends object, R>(host: FixHost<I, R>) {
  const { set, notes, partIds, baseline, solve, mode, result } = host;
  const lab = useMemo<Lab<I, R>>(() => ({ set, notes, partIds, baseline, solve }), [baseline, notes, partIds, set, solve]);
  const best = useSyncExternalStore(subscribeFix, useCallback(() => solvedCases(host.lab), [host.lab]), solvedCasesServer);
  const [openId, setOpenId] = useState<string | null>(null);
  const [spentBy, setSpentBy] = useState<Record<string, Spent>>({});
  /** The innocent part just changed for nothing. */
  const [lastWrong, setLastWrong] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  const hostRef = useRef(host);
  useEffect(() => {
    hostRef.current = host;
  });

  const index = set.cases.findIndex((c) => c.id === openId);
  const open = set.cases[index] ?? null;
  const spent = (open && spentBy[open.id]) || NOTHING_SPENT;
  /** The first case in a lab teaches the game, so nothing in it costs money. */
  const free = index === 0;
  const phase: FixPhase = !open ? 'list' : finished ? 'done' : spent.named ? 'mending' : 'looking';
  const seen = useMemo(() => (open ? seenOf(lab, open) : null), [lab, open]);
  const well = useMemo(() => solve(baseline), [baseline, solve]);
  const cost: Bill | null = useMemo(() => (open ? bill(lab, open, spent) : null), [lab, open, spent]);
  const best1 = useMemo(() => (open && phase === 'done' ? expert(lab, open) : null), [lab, open, phase]);
  const texts = useMemo(() => {
    if (!open || !seen) return null;
    const c = { seen, well, n: plainNumber };
    return { story: open.story(c), diagnosis: open.diagnosis(c), todo: open.todo(c), wrong: open.suspects.find((s) => s.id === lastWrong)?.why?.(c) ?? null };
  }, [lastWrong, open, seen, well]);

  const spend = useCallback((id: string, change: (s: Spent) => Spent) => setSpentBy((p) => ({ ...p, [id]: change(p[id] ?? NOTHING_SPENT) })), []);

  const openCase = useCallback(
    (id: string) => {
      const h = hostRef.current;
      const c = h.set.cases.find((x) => x.id === id);
      if (!c) return;
      // A case already found starts over; one still open keeps what it has cost.
      setSpentBy((p) => (p[id]?.named ? { ...p, [id]: NOTHING_SPENT } : p));
      setOpenId(id);
      setLastWrong(null);
      setHint(null);
      setFinished(false);
      const broken = { ...h.baseline, ...c.fault };
      h.keepMachine(broken);
      h.applyInput(broken);
      h.onOpenCase?.(id);
      h.showWhole();
    },
    [],
  );

  const closeCase = useCallback(() => {
    const h = hostRef.current;
    setOpenId(null);
    setFinished(false);
    h.keepMachine(h.baseline);
    h.applyInput(h.baseline);
    h.onOpenCase?.(null);
    h.showWhole();
  }, []);

  const checkPart = useCallback((partId: string) => open && spend(open.id, (s) => (s.checks.includes(partId) ? s : { ...s, checks: [...s.checks, partId] })), [open, spend]);

  const askHint = useCallback(() => {
    if (!open) return;
    const part = nextHint(lab, open, spent);
    const left = innocents(open).filter((s) => !spent.wrong.includes(s.id) && !clearingParts(lab, open, s).some((p) => spent.checks.includes(p)));
    let words = 'You have cleared the others already. So who is left?';
    if (part) {
      const name = notes.card(part, well)?.name ?? part;
      const about = left.find((s) => clearingParts(lab, open, s).includes(part));
      words = `Go and check ${theName(name)}. ${about ? `Suppose ${lower(about.label)}. What would you expect it to show, against a good day?` : ''}`.trim();
      spend(open.id, (s) => ({ ...s, hints: [...s.hints, part] }));
    } else if (left.length > 0) {
      words = 'You already have your hint. Go and check that part, and compare it with a good day.';
    }
    setHint(words);
    hostRef.current.say('Give me a hint.', words);
  }, [lab, notes, open, spend, spent, well]);

  const nameCulprit = useCallback(
    (suspectId: string) => {
      if (!open || spent.named || spent.wrong.includes(suspectId)) return;
      if (suspectId === open.culprit) {
        setLastWrong(null);
        hostRef.current.showWhole();
        spend(open.id, (s) => ({ ...s, named: true }));
        return;
      }
      setLastWrong(suspectId);
      recordMissedCheck(`${open.title}: it was not that ${lower(open.suspects.find((s) => s.id === suspectId)!.label)}`);
      spend(open.id, (s) => ({ ...s, wrong: [...s.wrong, suspectId] }));
    },
    [open, spend, spent],
  );

  const mended = Boolean(open) && open!.recovery.every((r) => r.ok(result));
  const doItForMe = useCallback(() => {
    const h = hostRef.current;
    if (open) h.applyInput({ ...h.baseline, ...open.fault, ...open.repair });
  }, [open]);
  const finish = useCallback(() => {
    if (!open || !mended || !cost) return;
    const { lab: slug } = hostRef.current;
    recordSolved(slug, open.id, free ? 0 : cost.totalUsd);
    setFinished(true);
    track('fix_solved', { lab: slug, case: open.id.slice(0, 60) });
    if (isLabId(slug)) justFinished({ lab: slug, after: 'fix', item: open.id.slice(0, 60) });
  }, [cost, free, mended, open]);

  const active = mode === 'autopsy';
  const title = open?.title;
  const story = texts?.story;
  const forGibbs = useMemo(
    () => (active && title && phase !== 'done' ? { kind: 'case' as const, question: `${title}. ${story}`.slice(0, 420), open: phase === 'looking' } : null),
    [active, phase, story, title],
  );

  return {
    lab,
    cases: set.cases,
    best,
    active,
    open,
    phase,
    /** Until the culprit is named nothing on the screen may name it. */
    mystery: active && phase === 'looking',
    free,
    seen,
    well,
    spent,
    cost,
    expert: best1,
    texts,
    lastWrong,
    hint,
    /** Nothing left to clear: the student could name it and be sure. */
    sure: open ? cheapestProof(lab, open, spent)?.length === 0 : false,
    mended,
    openCase,
    closeCase,
    nextCase: useCallback(() => {
      const next = set.cases[index + 1];
      if (next) openCase(next.id);
      else closeCase();
    }, [closeCase, index, openCase, set.cases]),
    hasNext: index + 1 < set.cases.length,
    checkPart,
    askHint,
    nameCulprit,
    doItForMe,
    finish,
    look: useCallback(() => hostRef.current.setWorkbenchOpen(false), []),
    openPanel: useCallback(() => {
      // On a phone the card of the part just checked would stand over the case.
      hostRef.current.showWhole();
      hostRef.current.setWorkbenchOpen(true);
    }, []),
    forGibbs,
  };
}

export type FixController<I extends object, R> = ReturnType<typeof useFix<I, R>>;
export type AnyFixCase = FixCase<never, never>;
