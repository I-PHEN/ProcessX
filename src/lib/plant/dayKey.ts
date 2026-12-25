/** UTC day key, e.g. 2026-12-13: the day everybody shares. Apart from the shift, which brings a solver with it. */
export const utcDayKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
