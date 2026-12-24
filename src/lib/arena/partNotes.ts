/**
 * What each part of a machine is, in words a person would use: the card over the parts bar shows it
 * and Gibbs says it, with one live reading and no AI. Each lab keeps its own in `src/data/<lab>/partNotes.ts`.
 */
import type { LiveValues } from './types';

export interface PartNote {
  /** Follows "the": "plate pack". Never a drawing tag. */
  name: string;
  /** One sentence starting with It or They. No numbers: those are read live. */
  line: string;
  /** What is shown live: its plain label, the key in the part's live values, and the unit if it has none. */
  reads: readonly [label: string, key: string, unit?: string];
}

export interface PartCardInfo {
  id: string;
  name: string;
  line: string;
  reading: { label: string; value: string };
}

export interface PartNotes<R> {
  card: (partId: string | null, result: R) => PartCardInfo | null;
}

export function definePartNotes<R>(
  noteOf: (partId: string) => PartNote | undefined,
  liveOf: (partId: string, result: R) => LiveValues | undefined,
): PartNotes<R> {
  return {
    card: (partId, result) => {
      const note = partId ? noteOf(partId) : undefined;
      if (!partId || !note) return null;
      const [label, key, unit] = note.reads;
      const value = liveOf(partId, result)?.[key];
      const shown = typeof value === 'number' ? value.toLocaleString('en-US') : String(value);
      return { id: partId, name: note.name, line: note.line, reading: { label, value: unit ? `${shown} ${unit}` : shown } };
    },
  };
}

/** Views of the whole machine: they light no part. */
export const WHOLE_MACHINE_VIEWS: ReadonlySet<string> = new Set(['overview', 'teardown']);

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "the plate pack", but "tray 7". */
export const theName = (name: string) => (/\d$/.test(name) ? name : `the ${name}`);

/** Why a person would not say this, or null when they would. */
export function plainNameProblem(text: string): string | null {
  if (/\b[A-Z]{1,4}-?\d/.test(text)) return 'has a drawing tag';
  if (/\b[A-Z]{2,}\b/.test(text)) return 'has an abbreviation';
  return null;
}

/** Units the voice would spell out, as words. */
const SAID: ReadonlyArray<[RegExp, string]> = [
  [/ rpm$/, ' turns a minute'],
  [/ L\/s$/, ' litres a second'],
  [/ mm\/s$/, ' millimetres a second'],
];

/** What Gibbs says about a part, word for word. */
export function spokenNote({ name, line, reading }: PartCardInfo): string {
  const value = SAID.reduce((v, [unit, words]) => v.replace(unit, words), reading.value);
  return `${line.startsWith('They') ? 'Those are' : 'That is'} ${theName(name)}. ${line} ${reading.label} right now: ${value}.`;
}
