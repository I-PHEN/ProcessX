/**
 * Until when the AI has nothing left to give, remembered on this device: nobody should speak a
 * whole question only to hear that he cannot answer until the morning.
 */
const KEY = 'processx.gibbs-rest.v1';

export interface AiRest {
  /** No answers at all before this time. */
  answersAt: number;
  /** He cannot listen before this time; writing still works. */
  hearingAt: number;
}

const NONE: AiRest = { answersAt: 0, hearingAt: 0 };
let current: AiRest = NONE;
let read = false;
const listeners = new Set<() => void>();
/** Never longer than a day, whatever the clock or the storage says. */
const sane = (at: unknown) => (typeof at === 'number' && at > Date.now() && at < Date.now() + 90_000_000 ? at : 0);

export function getAiRest(): AiRest {
  if (typeof window === 'undefined') return NONE;
  if (!read) {
    read = true;
    try {
      const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<AiRest> | null;
      if (saved) current = { answersAt: sane(saved.answersAt), hearingAt: sane(saved.hearingAt) };
    } catch {
      // Storage is closed: this visit remembers it anyway.
    }
  }
  const now = Date.now();
  if ((current.answersAt && current.answersAt <= now) || (current.hearingAt && current.hearingAt <= now)) {
    current = { answersAt: sane(current.answersAt), hearingAt: sane(current.hearingAt) };
  }
  return current;
}

export const getServerAiRest = () => NONE;

export function restAi(what: Partial<AiRest>): void {
  current = { ...getAiRest(), ...what };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Same as above.
  }
  listeners.forEach((l) => l());
}

export function subscribeAiRest(l: () => void): () => void {
  listeners.add(l);
  // The button must wake up by itself when he is back.
  const t = window.setInterval(l, 60_000);
  return () => {
    listeners.delete(l);
    window.clearInterval(t);
  };
}

/** "at 8:00 am" or "tomorrow at 8:00 am", on the student's own clock. */
export function backWords(at: number, now = Date.now(), locale?: string): string {
  const time = new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  return sameDay ? `at ${time}` : `tomorrow at ${time}`;
}
