/**
 * Which three questions everyone gets today. One topic per week, in a fixed rotation; within a
 * week every (template, variant) pair is used at most once and a day never repeats a template.
 * Pure and seeded, so the server and every device agree.
 */
import { PREDICT_BANK } from './bank';
import type { PredictQuestion, Topic } from './types';

export const TOPICS: readonly Topic[] = ['heat-transfer', 'reactors', 'separations', 'fluid-flow'];
export const TOPIC_LABELS: Record<Topic, string> = {
  'heat-transfer': 'Heat transfer',
  reactors: 'Reactors',
  separations: 'Separations',
  'fluid-flow': 'Fluid flow',
};
/** A Monday. */
export const WEEK_EPOCH = '2026-01-05';

const DAY_MS = 86_400_000;
const dayNumber = (dayKey: string) => Math.floor((Date.parse(`${dayKey}T00:00:00Z`) - Date.parse(`${WEEK_EPOCH}T00:00:00Z`)) / DAY_MS);

export function weekIndex(dayKey: string): number {
  return Math.floor(dayNumber(dayKey) / 7);
}

export function weekTopic(dayKey: string): Topic {
  const w = weekIndex(dayKey);
  return TOPICS[((w % TOPICS.length) + TOPICS.length) % TOPICS.length];
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Slot p = 3·day + k (k = 0, 1, 2) uses template order[p mod 6] with variant valueOrder[⌊p / 6⌋].
 * Three consecutive slots are three different templates, and no (template, variant) pair repeats
 * in the 21 slots of a week.
 */
export function dailyQuestions(dayKey: string): PredictQuestion[] {
  const topic = weekTopic(dayKey);
  const w = weekIndex(dayKey);
  const templates = PREDICT_BANK.filter((t) => t.topic === topic);
  const rand = mulberry32(hash(`${topic}:${w}`));
  const order = shuffled(templates, rand);
  const valueOrder = shuffled([0, 1, 2, 3], rand);
  const d = ((dayNumber(dayKey) % 7) + 7) % 7;
  return ([0, 1, 2] as const).map((k) => {
    const p = 3 * d + k;
    const t = order[p % order.length];
    return { index: k, templateId: t.id, value: t.values[valueOrder[Math.floor(p / order.length)]] };
  });
}
