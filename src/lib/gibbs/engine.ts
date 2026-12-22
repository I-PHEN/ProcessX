/**
 * Shared Gibbs turn runner for every unit and the plant.
 *
 * One turn = up to three rounds of Gemini tool calls (change a setting, read the solved result,
 * then explain), followed by a number check: every number in the reply must appear in what Gibbs
 * was given (live telemetry, retrieved knowledge, tool results or the student's own words). A
 * reply that fails gets one rewrite with the offending numbers named; the result says whether the
 * final text passed.
 */

import type { LearnerProfile } from './learner';

/** One quoted number in Gibbs's reply matched back to a live solver / telemetry figure. */
export interface GroundedMatch {
  /** Number as quoted in Gibbs's reply (with adjacent unit if present, e.g. "74.6 °C"). */
  quoted: string;
  /** The matching live solver value (e.g. "74.6 °C" or "74.62"). */
  solverValue: string;
  /** Short human-readable label for where that value came from. */
  source: string;
}

/** Named live solver number supplied by a lab/plant so the Math Receipt shows clear labels. */
export interface ReceiptSource {
  label: string;
  value: number;
  display: string;
}

/** Recorded whenever draft 1 quoted unverified number(s) that the solver verifier caught and rewrote. */
export interface CaughtAndRewritten {
  caughtNumbers: string[];
  resolved: boolean;
}

/** Sent after the reply text: whether every number in it was found in what Gibbs was given. */
export interface GibbsGroundingEvent {
  type: 'grounding';
  verified: boolean;
  /** How many non-trivial numbers the reply quoted. */
  checkedNumbers: number;
  unmatched: string[];
  /** Clickable solver-truth receipts for the numbers Gibbs quoted. */
  receipt?: GroundedMatch[];
  /** Present when the deterministic verifier caught an unverified number on draft 1 and rewrote it. */
  caughtAndRewritten?: CaughtAndRewritten;
}

export type GibbsModelTier = 'free' | 'strong';

export const GIBBS_MODELS_FREE = [
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
] as const;

export const GIBBS_MODELS_STRONG = [
  'gemini-2.5-pro',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
] as const;

/** Picks Gibbs's model list: Flash first on free tier, switchable via GIBBS_MODEL_TIER or GEMINI_MODEL. */
export function selectGibbsModels(
  env: Record<string, string | undefined> = process.env,
): readonly string[] {
  const tierRaw = (env.GIBBS_MODEL_TIER ?? 'free').trim().toLowerCase();
  const base: readonly string[] = tierRaw === 'strong' ? GIBBS_MODELS_STRONG : GIBBS_MODELS_FREE;
  const override = (env.GEMINI_MODEL ?? env.GOOGLE_LLM_MODEL ?? '').trim();
  if (!override) return base;
  return [override, ...base.filter((m) => m !== override)];
}

/** Per-request extras every unit's Gibbs accepts. */
export interface GibbsExtras {
  learner?: LearnerProfile | null;
}

export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  [k: string]: unknown;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface GibbsTurnOptions {
  apiKey: string;
  models: readonly string[];
  systemPrompt: string;
  contents: GeminiContent[];
  functionDeclarations: unknown[];
  executeTool: (name: string, args: Record<string, unknown>) => Record<string, unknown>;
  onStatus?: (text: string) => void;
  /** Optional natural status line per tool call (replaces generic "Running the simulation…"). */
  statusForTool?: (name: string, args: Record<string, unknown>) => string | null;
  /** Extra text whose numbers count as grounded (e.g. the student's messages). */
  groundingText?: string;
  /** Labeled live solver figures used to populate the clickable Math Receipt. */
  receiptSources?: ReceiptSource[];
  /** Optional callback to refresh labeled solver figures after tools modify inputs. */
  getReceiptSources?: () => ReceiptSource[];
  /** Used when the model returns no text after tools ran. */
  fallbackText?: () => string;
  signal?: AbortSignal;
  maxRounds?: number;
  temperature?: number;
}

export interface GibbsTurnResult {
  text: string;
  modelUsed: string;
  verified: boolean;
  /** Numbers in the final reply that matched nothing Gibbs was given. */
  unmatched: string[];
  checkedNumbers: number;
  receipt: GroundedMatch[];
  caughtAndRewritten?: CaughtAndRewritten;
  toolsUsed: string[];
}

const API = 'https://generativelanguage.googleapis.com/v1beta/models';

async function callGemini(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<{ ok: true; content: GeminiContent | null } | { ok: false; status: number; detail: string }> {
  const res = await fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    return { ok: false, status: res.status, detail: (await res.text().catch(() => '')).slice(0, 300) };
  }
  const payload = (await res.json()) as { candidates?: Array<{ content?: GeminiContent }> };
  const c = payload.candidates?.[0]?.content;
  return { ok: true, content: c && Array.isArray(c.parts) ? c : null };
}

/* ---------------------------------------------------------------- number check */

const TAG_PATTERN = /\b(?:[A-Z]{1,4}-\d{1,4}[A-Z]?|S-\d|CASE\s+\d+|P-\d{2})\b/g;

function parseNumbers(text: string): Array<{ raw: string; value: number; decimals: number }> {
  const cleaned = text
    .replace(TAG_PATTERN, ' ')
    .replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
    .replace(/[−–]/g, '-');
  const out: Array<{ raw: string; value: number; decimals: number }> = [];
  const re = /(?<![\w.^])-?\d+(?:\.\d+)?(?![\w])/g;
  for (const m of cleaned.matchAll(re)) {
    const raw = m[0];
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    out.push({ raw, value, decimals: raw.includes('.') ? raw.split('.')[1].length : 0 });
  }
  return out;
}

function isTrivial(n: { value: number; decimals: number }): boolean {
  // Small whole numbers ("2 trays", "step 3"), round percentages people say casually, and years.
  if (n.decimals === 0 && Math.abs(n.value) <= 12) return true;
  if (n.decimals === 0 && n.value >= 1900 && n.value <= 2100) return true;
  return false;
}

function matchesValue(n: { value: number; decimals: number }, allowedVal: number): boolean {
  const tol = 0.5 * 10 ** -n.decimals + 1e-9;
  for (const cand of [
    allowedVal,
    allowedVal * 100,
    allowedVal / 100,
    allowedVal * 1000,
    allowedVal / 1000,
    allowedVal - 273.15,
    allowedVal + 273.15,
    Math.abs(allowedVal),
  ]) {
    if (Math.abs(cand - n.value) <= tol) return true;
    if (Math.abs(n.value) >= 10 && Math.abs(cand - n.value) / Math.abs(n.value) <= 0.006) return true;
  }
  return false;
}

function matches(n: { value: number; decimals: number }, allowed: number[]): boolean {
  for (const a of allowed) {
    if (matchesValue(n, a)) return true;
  }
  return false;
}

const UNIT_AFTER_NUM = /^\s*(°C|°F|K|kW|MW|W|bar\s*g|barg|bar\s*a|bar|kPa|MPa|kg\/h|kg\/s|kmol\/h|m³\/h|m3\/h|L\/s|RPM|rpm|mm\/s|mm|cm|m|%|s|min|W\/m²·K|W\/m2K)\b/;

function parseQuotedNumbers(text: string): Array<{ raw: string; quoted: string; value: number; decimals: number }> {
  const cleaned = text
    .replace(TAG_PATTERN, (m) => ' '.repeat(m.length))
    .replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
    .replace(/[−–]/g, '-');
  const out: Array<{ raw: string; quoted: string; value: number; decimals: number }> = [];
  const re = /(?<![\w.^])-?\d+(?:\.\d+)?(?![\w])/g;
  for (const m of cleaned.matchAll(re)) {
    const raw = m[0];
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    const after = cleaned.slice((m.index ?? 0) + raw.length, (m.index ?? 0) + raw.length + 16);
    const unitMatch = UNIT_AFTER_NUM.exec(after);
    const unit = unitMatch ? unitMatch[1].trim() : '';
    const quoted = unit ? (unit === '%' ? `${raw}%` : `${raw} ${unit}`) : raw;
    out.push({ raw, quoted, value, decimals: raw.includes('.') ? raw.split('.')[1].length : 0 });
  }
  return out;
}

function humanizeKey(rawKey: string): string {
  return rawKey
    .replace(/^["']|["']$/g, '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\bPct\b/gi, '%')
    .replace(/\bKW\b/g, 'kW')
    .replace(/\bKg H\b/gi, 'kg/h')
    .replace(/\bKg S\b/gi, 'kg/s')
    .replace(/\bBar\b/g, 'bar')
    .replace(/\bTemp C\b/gi, 'temp (°C)')
    .replace(/\bT C\b/g, 'temp (°C)')
    .trim();
}

function extractFallbackSources(groundText: string): ReceiptSource[] {
  const out: ReceiptSource[] = [];
  // Matches JSON pairs ("tempC": 74.62) and prose pairs (Reactor: 75 °C, conversion = 88 %)
  const kvRe = /(?:"([A-Za-z][A-Za-z0-9_.-]{1,32})"\s*:\s*|([A-Za-z][A-Za-z0-9 /-]{2,32}?)\s*[:=]\s*)(-?\d+(?:,\d{3})*(?:\.\d+)?)(?:\s*(°C|K|kW|bar|barg|kPa|kg\/h|kg\/s|kmol\/h|m³\/h|L\/s|RPM|mm|m|%|s))?/g;
  for (const m of groundText.matchAll(kvRe)) {
    const key = (m[1] ?? m[2] ?? '').trim();
    const rawNum = m[3].replace(/,/g, '');
    const value = Number(rawNum);
    if (!key || !Number.isFinite(value)) continue;
    if (/^(?:step|case|stage|round|limit|max|min)$/i.test(key)) continue;
    const unit = m[4] ? (m[4] === '%' ? '%' : ` ${m[4]}`) : '';
    out.push({ label: humanizeKey(key), value, display: `${m[3]}${unit}` });
  }
  return out;
}

/** Builds a deduplicated solver-truth Math Receipt for verified numbers in Gibbs's final reply. */
export function buildMathReceipt(
  reply: string,
  groundText: string,
  labeledSources: ReadonlyArray<ReceiptSource> = [],
): GroundedMatch[] {
  const fallback = extractFallbackSources(groundText);
  const allSources: ReadonlyArray<ReceiptSource> = [...labeledSources, ...fallback];
  const seenQuoted = new Set<string>();
  const receipt: GroundedMatch[] = [];

  for (const q of parseQuotedNumbers(reply)) {
    if (isTrivial(q)) continue;
    if (seenQuoted.has(q.quoted)) continue;
    const hit = allSources.find((src) => matchesValue(q, src.value));
    if (hit) {
      seenQuoted.add(q.quoted);
      receipt.push({
        quoted: q.quoted,
        solverValue: hit.display,
        source: hit.label,
      });
    } else if (matches(q, parseNumbers(groundText).map((n) => n.value))) {
      seenQuoted.add(q.quoted);
      receipt.push({
        quoted: q.quoted,
        solverValue: q.raw,
        source: 'Live simulation telemetry',
      });
    }
    if (receipt.length >= 10) break;
  }
  return receipt;
}

export function countCheckableNumbers(reply: string): number {
  return parseNumbers(reply).filter((n) => !isTrivial(n)).length;
}

export function checkReplyNumbers(reply: string, groundText: string): string[] {
  const allowed = parseNumbers(groundText).map((n) => n.value);
  const unmatched: string[] = [];
  for (const n of parseNumbers(reply)) {
    if (isTrivial(n)) continue;
    if (!matches(n, allowed)) unmatched.push(n.raw);
  }
  return [...new Set(unmatched)];
}

/* ---------------------------------------------------------------- turn runner */

export async function runGibbsTurn(
  opts: GibbsTurnOptions,
): Promise<GibbsTurnResult | { error: string }> {
  const {
    apiKey,
    models,
    systemPrompt,
    functionDeclarations,
    executeTool,
    onStatus,
    signal,
    maxRounds = 3,
    temperature = 0.25,
  } = opts;

  const baseBody = (contents: GeminiContent[], withTools = true) => ({
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    ...(withTools ? { tools: [{ functionDeclarations }] } : {}),
    generationConfig: { temperature, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
  });

  // Round 1 with model fallback.
  let model = models[0];
  let content: GeminiContent | null = null;
  let lastError = 'No response from Gemini';
  for (let i = 0; i < models.length; i++) {
    if (signal?.aborted) return { error: 'aborted' };
    try {
      const r = await callGemini(apiKey, models[i], baseBody(opts.contents), signal, 20_000);
      if (!r.ok) {
        lastError = `Gemini (${models[i]}) HTTP ${r.status}: ${r.detail}`;
        if ((r.status === 404 || r.status === 429 || r.status >= 500) && i < models.length - 1) continue;
        return { error: lastError };
      }
      if (r.content && r.content.parts.length > 0) {
        model = models[i];
        content = r.content;
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (i === models.length - 1 || signal?.aborted) return { error: lastError };
    }
  }
  if (!content) return { error: lastError };

  const conversation: GeminiContent[] = [...opts.contents];
  const toolsUsed: string[] = [];
  const toolOutputs: unknown[] = [];

  // Up to maxRounds of tool calls.
  for (let round = 0; round < maxRounds; round++) {
    const calls = content.parts.filter((p) => p.functionCall);
    if (calls.length === 0) break;
    const responses: GeminiPart[] = [];
    for (const p of calls) {
      const fc = p.functionCall!;
      const toolArgs = fc.args ?? {};
      const customStatus = opts.statusForTool?.(fc.name, toolArgs);
      if (customStatus) onStatus?.(customStatus);
      else if (opts.statusForTool === undefined) {
        onStatus?.(round === 0 ? 'Running the simulation…' : 'Reading the result…');
      }
      const out = executeTool(fc.name, toolArgs);
      toolsUsed.push(fc.name);
      toolOutputs.push(out);
      responses.push({ functionResponse: { name: fc.name, response: out } });
    }
    conversation.push(content, { role: 'user', parts: responses });
    const lastRound = round === maxRounds - 1;
    try {
      const r = await callGemini(apiKey, model, baseBody(conversation, !lastRound), signal, 25_000);
      if (!r.ok || !r.content) {
        content = null;
        break;
      }
      content = r.content;
    } catch {
      content = null;
      break;
    }
  }

  let text = (content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();
  if (!text) text = opts.fallbackText?.() ?? '';
  if (!text) return { error: lastError };

  // Number check against everything Gibbs was given.
  const groundText = [systemPrompt, JSON.stringify(toolOutputs), opts.groundingText ?? ''].join('\n');
  const initialUnmatched = checkReplyNumbers(text, groundText);
  let unmatched = initialUnmatched;
  let caughtAndRewritten: CaughtAndRewritten | undefined;

  if (unmatched.length > 0 && !signal?.aborted) {
    onStatus?.(`Caught unverified number (${unmatched.slice(0, 2).join(', ')}) — checking live solver…`);
    try {
      const rewrite = await callGemini(
        apiKey,
        model,
        baseBody(
          [
            ...conversation,
            ...(content ? [content] : [{ role: 'model' as const, parts: [{ text }] }]),
            {
              role: 'user',
              parts: [
                {
                  text: `System check: your reply used these numbers that are not in the live telemetry, tool results or knowledge you were given: ${unmatched.join(', ')}. Rewrite the same answer in the same length using only values that appear there, or describe the trend in words. Reply with the rewritten answer only.`,
                },
              ],
            },
          ],
          false,
        ),
        signal,
        15_000,
      );
      const rewritten = rewrite.ok
        ? (rewrite.content?.parts ?? []).map((p) => p.text ?? '').join('').trim()
        : '';
      if (rewritten) {
        const again = checkReplyNumbers(rewritten, groundText);
        if (again.length < unmatched.length) {
          text = rewritten;
          unmatched = again;
          caughtAndRewritten = {
            caughtNumbers: initialUnmatched.slice(0, 6),
            resolved: unmatched.length === 0,
          };
        }
      }
    } catch {
      // keep the first draft; it is reported as unverified
    }
  }

  const sources = opts.getReceiptSources?.() ?? opts.receiptSources ?? [];
  const receipt = buildMathReceipt(text, groundText, sources);

  return {
    text,
    modelUsed: model,
    verified: unmatched.length === 0,
    unmatched,
    checkedNumbers: countCheckableNumbers(text),
    receipt,
    ...(caughtAndRewritten ? { caughtAndRewritten } : {}),
    toolsUsed,
  };
}

/** Streams finished text to the client in small word-aligned pieces so captions and voice feel live. */
export function emitTextProgressively(text: string, emitDelta: (piece: string) => void): void {
  const words = text.split(/(\s+)/);
  let buf = '';
  for (const w of words) {
    buf += w;
    if (buf.length >= 24) {
      emitDelta(buf);
      buf = '';
    }
  }
  if (buf) emitDelta(buf);
}

export function groundingEvent(turn: GibbsTurnResult): GibbsGroundingEvent {
  return {
    type: 'grounding',
    verified: turn.verified,
    checkedNumbers: turn.checkedNumbers,
    unmatched: turn.unmatched.slice(0, 6),
    ...(turn.receipt.length > 0 ? { receipt: turn.receipt } : {}),
    ...(turn.caughtAndRewritten ? { caughtAndRewritten: turn.caughtAndRewritten } : {}),
  };
}
