/**
 * What Gibbs says when the AI behind him will not answer. Everyone shares one free allowance from
 * Google, counted per day and per minute; a student should hear which one ran out and when he is
 * back, never the raw error. Pure: shared by the server, the browser and the checks.
 */

export type LimitCode = 'DAY_LIMIT' | 'BUSY';

/** One failed call to a model. Status 0: it never answered. */
export interface Refusal {
  status: number;
  detail: string;
}

export const LIMIT_WORDS = {
  day: 'That is all of my questions for today. Everyone here shares one free daily limit, and it has run out.',
  busy: 'Many people are asking me at once. Give me a minute, then ask again.',
  failed: 'I could not answer that one. Please try once more.',
  hearDay: 'I cannot listen to more questions today: everyone here shares one free daily limit. You can still write to me.',
  hearBusy: 'Many people are talking to me at once. Give me a minute, or write to me.',
} as const;

/** Google names the allowance in the refusal: GenerateRequestsPerDayPerProjectPerModel-FreeTier. */
export const isDayRefusal = (r: Refusal) => r.status === 429 && /per\s?day/i.test(r.detail);

/** The day is only over when every model says so; one that was merely slow may answer next time. */
export function limitFrom(refusals: readonly Refusal[]): LimitCode | null {
  if (refusals.length === 0 || refusals.some((r) => r.status !== 429)) return null;
  return refusals.every(isDayRefusal) ? 'DAY_LIMIT' : 'BUSY';
}

export function limitWords(refusals: readonly Refusal[]): string {
  const code = limitFrom(refusals);
  return code === 'DAY_LIMIT' ? LIMIT_WORDS.day : code === 'BUSY' ? LIMIT_WORDS.busy : LIMIT_WORDS.failed;
}

export function limitCodeOf(words: unknown): LimitCode | null {
  return words === LIMIT_WORDS.day ? 'DAY_LIMIT' : words === LIMIT_WORDS.busy ? 'BUSY' : null;
}

const pacificClock = (at: number) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
      .formatToParts(at)
      .map((x) => [x.type, Number(x.value)]),
  );
  return { h: p.hour, s: p.hour * 3600 + p.minute * 60 + p.second };
};

/** Google's daily allowance starts again at midnight in California. */
export function nextAllowanceAt(now = Date.now()): number {
  let at = Math.floor(now / 1000) * 1000 + (86_400 - pacificClock(now).s) * 1000;
  // Twice a year that day is an hour longer or shorter.
  const { h } = pacificClock(at);
  if (h === 23) at += 3_600_000;
  else if (h === 1) at -= 3_600_000;
  return at;
}
