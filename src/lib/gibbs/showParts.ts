/**
 * "Show me the suction and the discharge on this pump": which parts did they name? The app lights them
 * the moment the words are known, so a student who asks to see something always does, whatever the AI
 * decides to do. Pure words in, part ids out.
 */
import type { PartNotes } from '@/lib/arena/partNotes';

export interface NamedPart {
  id: string;
  /** Every way people say it, from the lab's own spatial targets. */
  aliases: readonly string[];
  /** In a whole plant "the turbine" is one machine, not a loose word for the thing they stand in. */
  sure?: boolean;
}

/** A part they can ask to see, with the name a person would give it. */
export type AskablePart = NamedPart & { name: string };

/** A lab's parts for `partsAskedFor`: the names its 3D targets answer to, and the plain one on its card. */
export function askableParts<R>(targets: ReadonlyArray<{ id: string; aliases: readonly string[] }>, notes: PartNotes<R>, result: R): AskablePart[] {
  return targets.flatMap((t) => {
    const name = notes.card(t.id, result)?.name;
    return name ? [{ id: t.id, name, aliases: [...t.aliases, name] }] : [];
  });
}

export interface AskedPart {
  id: string;
  /** The word they used for it. */
  said: string;
}

const ASKS_TO_SEE = /\b(?:show|point|highlight|light up|where|see|find|locate|identify|look at|which (?:one|part|side|pipe|valve))\b/i;
/** Names of the whole machine, or too loose to mean one part when a better match is there. */
const LOOSE = new Set([
  'pump', 'reactor', 'column', 'tower', 'vessel', 'shell', 'exchanger', 'heat exchanger', 'cooler', 'drum', 'flash drum', 'decanter', 'separator', 'boiler', 'compressor', 'turbine', 'steam turbine', 'cooling tower',
  'machine', 'valve', 'gauge', 'pipe', 'flow', 'speed', 'level', 'pressure', 'temperature', 'drive', 'current', 'vibration', 'rotation', 'clearance', 'leakage', 'alignment', 'inlet', 'outlet',
]);
const MOST = 3;

const plain = (s: string) => ` ${s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** Empty when they did not ask to see anything, or named no part. */
export function partsAskedFor(said: string, parts: readonly NamedPart[]): AskedPart[] {
  if (!ASKS_TO_SEE.test(said)) return [];
  const ways = parts
    .flatMap((p) => p.aliases.map((a) => ({ id: p.id, said: a, words: plain(a).trim(), sure: p.sure })))
    .filter((w) => w.words.length > 1)
    // The longest name first, so "discharge valve" is the valve and not the discharge pipe.
    .sort((a, b) => b.words.length - a.words.length);
  let left = plain(said);
  const found: Array<AskedPart & { at: number; loose: boolean }> = [];
  for (const w of ways) {
    const at = [w.words, `${w.words}s`, `${w.words}es`].map((x) => left.indexOf(` ${x} `)).find((i) => i >= 0);
    if (at === undefined) continue;
    left = `${left.slice(0, at + 1)}${'#'.repeat(w.words.length)}${left.slice(at + 1 + w.words.length)}`;
    if (!found.some((f) => f.id === w.id)) found.push({ id: w.id, said: w.said, at, loose: !w.sure && LOOSE.has(w.words) });
  }
  const sure = found.filter((f) => !f.loose);
  return sure
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST)
    .map(({ id, said: word }) => ({ id, said: word }));
}

/** What the label on a lit part says: their word, and the plain name beside it when that is different. */
export function shownName(said: string, name: string): string {
  const cap = said.charAt(0).toUpperCase() + said.slice(1);
  const tag = /\d/.test(said);
  if (tag) return name.charAt(0).toUpperCase() + name.slice(1);
  return name.includes(said.toLowerCase()) || said.toLowerCase().includes(name) ? cap : `${cap}: the ${name}`;
}
