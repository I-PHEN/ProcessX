'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ArenaMode } from '@/lib/arena/types';
import { recordMissedCheck } from '@/lib/gibbs/learnerMemory';
import { proveAnswers, proveAnswersServer, recordProve, subscribeProve } from './progress';
import { machineAfterProve, type FoundMachine } from './restore';
import { counts, goalMet, markCall, onlyMoved, plainNumber, solveCall, withUnit } from './score';
import type { ProveSet } from './types';

/** How long the needle runs. The machine itself has settled a little before it. */
export const RUN_MS = 1700;

export interface ProveHost<I, R> {
  /** The lab's slug: answers are kept per lab. */
  lab: string;
  items: ProveSet<I, R>;
  mode: ArenaMode;
  stageReady: boolean;
  /** A story or the welcome is over the machine. */
  storyOn: boolean;
  /** The fault case open in Fix. */
  caseId: string | null;
  closeCase: () => void;
  baseline: I;
  input: I;
  result: R;
  solve: (input: I) => R;
  applyInput: (next: I) => void;
  showView: (viewId: string) => void;
  setWorkbenchOpen: (open: boolean) => void;
}

/** One lab's Prove: which item is open, the mark, the run, and the first answer kept. */
export function useProve<I extends object, R>(host: ProveHost<I, R>) {
  const { lab, items, mode, baseline, input, result, solve } = host;
  const active = mode === 'quiz' && host.stageReady && !host.storyOn;
  const answers = useSyncExternalStore(subscribeProve, useCallback(() => proveAnswers(lab), [lab]), proveAnswersServer);
  /** Past the end is the summary. */
  const [index, setIndex] = useState(0);
  const [guess, setGuess] = useState<number | null>(null);
  /** Counts runs of the needle; 0 while none is wanted. */
  const [run, setRun] = useState(0);
  const [running, setRunning] = useState(false);
  /** What the student's own way of doing the job gave, so the closing line quotes their numbers. */
  const [jobResult, setJobResult] = useState<R | null>(null);

  const hostRef = useRef(host);
  const answersRef = useRef(answers);
  useEffect(() => {
    hostRef.current = host;
    answersRef.current = answers;
  });
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const stopTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);
  useEffect(() => stopTimers, [stopTimers]);

  const item = items[index] ?? null;
  const answer = item ? answers[item.id] : undefined;
  const call = useMemo(() => (item?.kind === 'call' ? solveCall(item, baseline, solve) : null), [baseline, item, solve]);

  const open = useCallback(
    (next: number) => {
      stopTimers();
      setIndex(next);
      setGuess(null);
      setRun(0);
      setRunning(false);
      setJobResult(null);
      const h = hostRef.current;
      const it = h.items[next];
      h.setWorkbenchOpen(false);
      h.showView(it?.view ?? 'overview');
      const answered = it && answersRef.current[it.id];
      const start = { ...h.baseline, ...it?.start };
      h.applyInput(!answered || !it ? start : { ...start, ...(it.kind === 'call' ? it.change : it.solution) });
    },
    [stopTimers],
  );

  // Coming in opens the first item without an answer; going out leaves the machine as it was.
  const found = useRef<FoundMachine<I> | null>(null);
  /** The last mode that was not Prove; a direct link to Prove finds a healthy machine, as Explore does. */
  const cameFrom = useRef<ArenaMode>('lab');
  useEffect(() => {
    if (mode !== 'quiz') cameFrom.current = mode;
  }, [mode]);
  useEffect(() => {
    const h = hostRef.current;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (active) {
        found.current ??= { input: h.input, mode: cameFrom.current, caseId: h.caseId };
        const next = h.items.findIndex((i) => !answersRef.current[i.id]);
        open(next < 0 ? h.items.length : next);
      } else {
        stopTimers();
        // A story over Prove comes back to it, so what was found is kept until the mode changes.
        if (!found.current || h.mode === 'quiz') return;
        const back = machineAfterProve(found.current, h, h.baseline);
        found.current = null;
        if (!back) return;
        h.applyInput(back);
        // A healthy machine has no case open on it; the clues found so far are kept.
        if (h.mode === 'lab' && h.caseId && back === h.baseline) h.closeCase();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [active, open, stopTimers]);

  const startRun = useCallback(() => {
    setRun((n) => n + 1);
    setRunning(true);
    timers.current.push(setTimeout(() => setRunning(false), RUN_MS));
  }, []);

  /** One go: the mark is kept, and the machine is changed. */
  const lock = useCallback(() => {
    if (item?.kind !== 'call' || !call || guess === null || answer) return;
    const mark = markCall(item.gauge.close, guess, call.after);
    hostRef.current.applyInput(call.to);
    startRun();
    recordProve(lab, item.id, { mark, guess });
    if (mark === 'off') recordMissedCheck(`${item.title}: ${item.ask}`);
  }, [answer, call, guess, item, lab, startRun]);

  const watchAgain = useCallback(() => {
    if (!call) return;
    stopTimers();
    setRunning(false);
    setRun(0);
    hostRef.current.applyInput(call.from);
    timers.current.push(
      setTimeout(() => {
        hostRef.current.applyInput(call.to);
        startRun();
      }, 1100),
    );
  }, [call, startRun, stopTimers]);

  const jobStart = useMemo(() => (item?.kind === 'job' ? ({ ...baseline, ...item.start } as I) : null), [baseline, item]);
  const strayed = item?.kind === 'job' && jobStart && !answer ? !onlyMoved(item as never, jobStart, input) : false;
  const jobDone = item?.kind === 'job' && !strayed && item.goals.every((g) => goalMet(g, result));

  const finishJob = useCallback(() => {
    if (item?.kind !== 'job' || !jobDone) return;
    setJobResult(result);
    recordProve(lab, item.id, { mark: 'hit' });
    hostRef.current.setWorkbenchOpen(false);
  }, [item, jobDone, lab, result]);
  const showJob = useCallback(() => {
    if (item?.kind !== 'job') return;
    const h = hostRef.current;
    h.setWorkbenchOpen(false);
    h.applyInput({ ...h.baseline, ...item.start, ...item.solution });
    recordProve(lab, item.id, { mark: 'off' });
    recordMissedCheck(`${item.title}: ${item.scene}`);
  }, [item, lab]);
  const restartJob = useCallback(() => jobStart && hostRef.current.applyInput(jobStart), [jobStart]);

  const scene = item ? (item.kind === 'call' && call ? item.scene({ from: call.from, to: call.to, n: plainNumber }) : item.kind === 'job' ? item.scene : '') : '';
  const why = useMemo(() => {
    if (item?.kind === 'call' && call) {
      const { was, now, before, after } = call;
      return item.why({ was, now, before: withUnit(before, item.gauge), after: withUnit(after, item.gauge), n: plainNumber });
    }
    if (item?.kind === 'job' && jobStart) return item.why({ was: solve(jobStart), now: jobResult ?? solve({ ...jobStart, ...item.solution }), n: plainNumber });
    return '';
  }, [call, item, jobResult, jobStart, solve]);

  const ask = item?.ask ?? '';
  const settled = Boolean(answer) && !running;
  const forGibbs = useMemo(() => (active && ask ? { question: `${scene} ${ask}`, open: !settled } : null), [active, ask, scene, settled]);

  return {
    active,
    items,
    answers,
    index,
    item,
    answer,
    call,
    guess,
    setGuess,
    run,
    running,
    scene,
    why,
    jobDone,
    strayed,
    onJob: active && item?.kind === 'job' && !answer,
    called: items.filter((i) => counts(answers[i.id])).length,
    open,
    lock,
    watchAgain,
    finishJob,
    showJob,
    restartJob,
    openControls: useCallback(() => hostRef.current.setWorkbenchOpen(true), []),
    forGibbs,
  };
}

export type ProveController<I extends object, R> = ReturnType<typeof useProve<I, R>>;
