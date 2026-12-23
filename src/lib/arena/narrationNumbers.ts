/** Equipment tags carry digits that are names, not numbers. */
const TAG = /\b[A-Z]{1,3}-\d{3}\b/g;

/** Digits in `text` that are not one of the `allowed` live readouts: numbers somebody typed. */
export function strayNumbers(text: string, allowed: readonly string[]): string[] {
  const known = allowed.filter((t) => /\d/.test(t)).sort((a, b) => b.length - a.length);
  let rest = text.replace(TAG, ' ');
  for (const t of known) rest = rest.split(t).join(' ');
  return rest.match(/\d[\d,.]*/g) ?? [];
}
