/**
 * "You and Gibbs": every question and answer, kept by machine so a student can find it again and
 * have it shown again. Lives on this device only and is erased by "Forget".
 */

const STORAGE_KEY = 'processx.gibbs.notebook.v1';
const MAX_NOTES = 80;
const MAX_ANSWER = 1200;

export interface NotebookNote {
  id: string;
  /** The lab it was asked in, by route name. */
  machine: string;
  question: string;
  answer: string;
  /** What he showed while answering, without anything that would change the machine. */
  shown: Array<{ kind: string; narration: string; [key: string]: unknown }>;
}

export interface NotebookPage {
  machine: string;
  notes: NotebookNote[];
}

/** Things he only points at or turns the camera to. Showing these again is always safe. */
const LOOK_KINDS = new Set(['lab_stage', 'viewport', 'focus_plant_unit', 'machine_view', 'pump_view', 'flash_view']);
/** Parts of a look that would move the student somewhere else rather than show them something. */
const NOT_PART_OF_THE_LOOK = ['mode', 'workbenchTab', 'drawerOpen', 'inspectorOpen', 'cinemaMode', 'viewingBaseline', 'physicsAudioEnabled'];

export function onlyLooks(actions: ReadonlyArray<{ kind: string; narration: string }>): NotebookNote['shown'] {
  return actions
    .filter((a) => LOOK_KINDS.has(a.kind))
    .map((a) => Object.fromEntries(Object.entries(a).filter(([k]) => !NOT_PART_OF_THE_LOOK.includes(k))) as NotebookNote['shown'][number]);
}

/** Newest first; the same question about the same machine keeps only its latest answer. */
export function withNote(notes: readonly NotebookNote[], note: NotebookNote): NotebookNote[] {
  const same = (n: NotebookNote) => n.machine === note.machine && n.question.trim().toLowerCase() === note.question.trim().toLowerCase();
  return [{ ...note, answer: note.answer.slice(0, MAX_ANSWER) }, ...notes.filter((n) => !same(n))].slice(0, MAX_NOTES);
}

/** One page per machine, the one in front of the student first, then the most recently asked about. */
export function pagesFor(notes: readonly NotebookNote[], here: string): NotebookPage[] {
  const pages = new Map<string, NotebookNote[]>([[here, []]]);
  for (const n of notes) pages.set(n.machine, [...(pages.get(n.machine) ?? []), n]);
  return [...pages].map(([machine, list]) => ({ machine, notes: list })).filter((p) => p.notes.length > 0);
}

const listeners = new Set<() => void>();
const EMPTY: NotebookNote[] = [];
let cache: NotebookNote[] | null = null;

export function readNotebook(): NotebookNote[] {
  if (typeof window === 'undefined') return EMPTY;
  if (cache) return cache;
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    cache = Array.isArray(saved)
      ? saved.filter((n): n is NotebookNote => typeof n?.id === 'string' && typeof n.machine === 'string' && typeof n.question === 'string' && typeof n.answer === 'string' && Array.isArray(n.shown))
      : EMPTY;
  } catch {
    cache = EMPTY;
  }
  return cache;
}

export const readServerNotebook = () => EMPTY;

function save(next: NotebookNote[]): void {
  cache = next;
  try {
    if (next.length > 0) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage full or blocked: the notebook lasts for this page.
  }
  listeners.forEach((fn) => fn());
}

export const writeNote = (note: NotebookNote) => save(withNote(readNotebook(), note));
export const clearNotebook = () => save(EMPTY);

export function subscribeNotebook(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
