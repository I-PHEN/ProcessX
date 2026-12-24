'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { ArenaMode } from './types';

/** The machine as it stood when Explore, or an open case in Fix, was last left. */
export interface KeptMachines<I> {
  lab?: I;
  autopsy?: I;
}

/**
 * Every mode has its own machine: Explore gets back the student's own settings, an open case its broken
 * one, and a lesson a healthy one. Null leaves it alone, because Prove sets its own.
 */
export function machineFor<I>(to: ArenaMode, kept: KeptMachines<I>, caseOpen: boolean, baseline: I): I | null {
  if (to === 'quiz') return null;
  if (to === 'lab') return kept.lab ?? baseline;
  if (to === 'autopsy') return caseOpen ? (kept.autopsy ?? null) : baseline;
  return baseline;
}

/** The one place that sets the machine when the mode changes. */
export function useModeMachine<I>(host: {
  mode: ArenaMode;
  /** A story, a chapter or a demo is setting the machine itself. */
  busy: boolean;
  caseOpen: boolean;
  input: I;
  baseline: I;
  applyInput: (next: I) => void;
}): (mode: 'lab' | 'autopsy', input: I) => void {
  const kept = useRef<KeptMachines<I>>({});
  const last = useRef({ mode: host.mode, input: host.input });
  const hostRef = useRef(host);
  useEffect(() => {
    hostRef.current = host;
    const was = last.current;
    last.current = { mode: host.mode, input: host.input };
    if (was.mode === host.mode) return;
    if (was.mode === 'lab' || was.mode === 'autopsy') kept.current[was.mode] = was.input;
    queueMicrotask(() => {
      const h = hostRef.current;
      if (h.busy || last.current.mode !== h.mode) return;
      const next = machineFor(h.mode, kept.current, h.caseOpen, h.baseline);
      if (next) h.applyInput(next);
    });
  });
  /** What this mode's machine should be when it is next opened. */
  return useCallback((mode, input) => {
    kept.current[mode] = input;
  }, []);
}
