/**
 * Shared Gibbs turn runner for every unit and the plant.
 *
 * One turn = up to three rounds of Gemini tool calls (change a setting, read the solved result,
 * then explain), followed by a number check: every number in the reply must appear in what Gibbs
 * was given (live telemetry, retrieved knowledge, tool results or the student's own words). A
 * reply that fails gets one rewrite with the offending numbers named; the result says whether the
 * final text passed.
 */

import { limitWords, type Refusal } from './limits';
import { SHOW_TOOLS } from './labStage';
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

export type GibbsProviderConfig =
  | { kind: 'gemini' }
  | { kind: 'ollama'; baseUrl: string; model: string; apiKey?: string };

/**
 * Resolves the active LLM backend. Defaults to Gemini cloud; switches to an
 * OpenAI-compatible local endpoint (e.g. Ollama) only when explicitly configured.
 */
export function resolveGibbsProvider(
  env: Record<string, string | undefined> = process.env,
): GibbsProviderConfig {
  const rawProvider = (env.GIBBS_LLM_PROVIDER ?? '').trim().toLowerCase();
  const baseUrl = (env.GIBBS_OLLAMA_URL ?? '').trim();
  if ((rawProvider === 'ollama' || rawProvider === 'openai-compatible') && baseUrl) {
    const model = (env.GIBBS_OLLAMA_MODEL ?? 'qwen2.5:14b').trim() || 'qwen2.5:14b';
    const apiKey = (env.GIBBS_OLLAMA_API_KEY ?? '').trim() || undefined;
    return { kind: 'ollama', baseUrl, model, ...(apiKey ? { apiKey } : {}) };
  }
  return { kind: 'gemini' };
}

/** Checks whether the active Gibbs provider has its required configuration. */
export function isGibbsConfigured(
  env: Record<string, string | undefined> = process.env,
): { ok: boolean; provider: 'gemini' | 'ollama'; error?: string } {
  const provider = resolveGibbsProvider(env);
  if (provider.kind === 'ollama') {
    return { ok: true, provider: 'ollama' };
  }
  if (!(env.GOOGLE_API_KEY ?? '').trim()) {
    return { ok: false, provider: 'gemini', error: 'GOOGLE_API_KEY is not configured' };
  }
  return { ok: true, provider: 'gemini' };
}

export const GIBBS_MODELS_FREE = [
  // First because it answers: on 2026-12-23 it took 1.3 s while gemini-3.5-flash hung past 8 s.
  // The backup is the quick one; 3.5-flash was still hanging a day later, and 2.5-flash is gone.
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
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
  /** Asked aloud in a live talk: keep it short. */
  talking?: boolean;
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
  /** Optional explicit LLM provider override (defaults to env-resolved Gemini/Ollama). */
  provider?: GibbsProviderConfig;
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

/** The part of a Google error worth keeping: which allowance ran out, and when to come back. */
export function whyRefused(body: string): string {
  const quota = [...body.matchAll(/"(?:quotaId|quotaValue|retryDelay)":\s*"([^"]+)"/g)].map((m) => m[1]);
  return quota.length > 0 ? [...new Set(quota)].join(' ') : body.replace(/\s+/g, ' ').slice(0, 200);
}

async function callGemini(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<{ ok: true; content: GeminiContent | null } | { ok: false; status: number; detail: string }> {
  const startedAt = performance.now();
  const res = await fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.warn(`[gibbs] ${model} HTTP ${res.status} ${whyRefused(detail)}`);
    return { ok: false, status: res.status, detail: whyRefused(detail) };
  }
  const payload = (await res.json()) as {
    candidates?: Array<{ content?: GeminiContent }>;
    usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number };
  };
  const used = payload.usageMetadata;
  console.info(
    `[gibbs] ${model} ${Math.round(performance.now() - startedAt)} ms, ${used?.promptTokenCount ?? '?'} tokens in (${used?.cachedContentTokenCount ?? 0} cached), ${used?.candidatesTokenCount ?? '?'} out`,
  );
  const c = payload.candidates?.[0]?.content;
  return { ok: true, content: c && Array.isArray(c.parts) ? c : null };
}

function normalizeJsonSchemaTypes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeJsonSchemaTypes);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'type' && typeof v === 'string') {
        out[k] = v.toLowerCase();
      } else {
        out[k] = normalizeJsonSchemaTypes(v);
      }
    }
    return out;
  }
  return value;
}

interface OpenAiToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string | Record<string, unknown> };
}

/** Converts Gemini-shaped turn inputs into an OpenAI-compatible `/chat/completions` payload. */
export function buildOpenAiCompatRequest(
  model: string,
  systemPrompt: string,
  contents: GeminiContent[],
  functionDeclarations: unknown[],
  withTools: boolean,
  temperature: number,
): Record<string, unknown> {
  const messages: Array<Record<string, unknown>> = [{ role: 'system', content: systemPrompt }];
  let callCounter = 0;
  const pendingCallIds: string[] = [];

  for (const turn of contents) {
    const textParts = turn.parts.map((p) => p.text ?? '').filter(Boolean);
    const calls = turn.parts.filter((p) => p.functionCall);
    const responses = turn.parts.filter((p) => p.functionResponse);

    if (turn.role === 'model') {
      const msg: Record<string, unknown> = {
        role: 'assistant',
        content: textParts.length > 0 ? textParts.join('\n') : null,
      };
      if (calls.length > 0) {
        msg.tool_calls = calls.map((p) => {
          const fc = p.functionCall!;
          const id = `call_${++callCounter}`;
          pendingCallIds.push(id);
          return {
            id,
            type: 'function',
            function: {
              name: fc.name,
              arguments: JSON.stringify(fc.args ?? {}),
            },
          };
        });
      }
      messages.push(msg);
      continue;
    }

    if (responses.length > 0) {
      for (const p of responses) {
        const fr = p.functionResponse!;
        const id = pendingCallIds.shift() ?? `call_${++callCounter}`;
        messages.push({
          role: 'tool',
          tool_call_id: id,
          name: fr.name,
          content: JSON.stringify(fr.response ?? {}),
        });
      }
    }
    if (textParts.length > 0) {
      messages.push({ role: 'user', content: textParts.join('\n') });
    }
  }

  const tools =
    withTools && functionDeclarations.length > 0
      ? functionDeclarations.map((decl) => {
          const d = decl as { name?: string; description?: string; parameters?: unknown };
          return {
            type: 'function',
            function: {
              name: d.name ?? 'tool',
              description: d.description ?? '',
              parameters: d.parameters
                ? normalizeJsonSchemaTypes(d.parameters)
                : { type: 'object', properties: {} },
            },
          };
        })
      : undefined;

  return {
    model,
    messages,
    temperature,
    ...(tools ? { tools, tool_choice: 'auto' } : {}),
  };
}

/** Converts an OpenAI-compatible `/chat/completions` JSON response back into GeminiContent. */
export function parseOpenAiCompatResponse(payload: unknown): GeminiContent | null {
  const choices = (payload as { choices?: Array<{ message?: { content?: string | null; tool_calls?: OpenAiToolCall[] } }> })?.choices;
  const msg = choices?.[0]?.message;
  if (!msg) return null;
  const parts: GeminiPart[] = [];
  if (typeof msg.content === 'string' && msg.content.length > 0) {
    parts.push({ text: msg.content });
  }
  if (Array.isArray(msg.tool_calls)) {
    for (const tc of msg.tool_calls) {
      const name = tc.function?.name;
      if (!name) continue;
      let args: Record<string, unknown> = {};
      const rawArgs = tc.function?.arguments;
      if (typeof rawArgs === 'string') {
        try {
          const parsed = JSON.parse(rawArgs);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            args = parsed as Record<string, unknown>;
          }
        } catch {
          args = {};
        }
      } else if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
        args = rawArgs;
      }
      parts.push({ functionCall: { name, args } });
    }
  }
  return parts.length > 0 ? { role: 'model', parts } : null;
}

async function callOpenAiCompat(
  provider: Extract<GibbsProviderConfig, { kind: 'ollama' }>,
  body: Record<string, unknown>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<{ ok: true; content: GeminiContent | null } | { ok: false; status: number; detail: string }> {
  const endpoint = `${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    return { ok: false, status: res.status, detail: (await res.text().catch(() => '')).slice(0, 300) };
  }
  const payload = await res.json();
  return { ok: true, content: parseOpenAiCompatResponse(payload) };
}

/* ---------------------------------------------------------------- number check */

const TAG_PATTERN = /\b(?:[A-Z]{1,4}-\d{1,4}[A-Z]?|S-\d|CASE\s+\d+|P-\d{2})\b/g;

const WORD_VALUE: Record<string, number> = Object.fromEntries([
  ...'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
    .split(' ')
    .map((w, i) => [w, i] as const),
  ...'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').map((w, i) => [w, (i + 2) * 10] as const),
]);
const NUMBER_WORD = `(?:${[...Object.keys(WORD_VALUE), 'hundred', 'thousand', 'million'].join('|')})`;
const SPELLED_NUMBER = new RegExp(
  `\\b${NUMBER_WORD}(?:(?:[\\s-]+and)?[\\s-]+${NUMBER_WORD})*(?:\\s+point(?:[\\s-]+(?:${Object.keys(WORD_VALUE).slice(0, 10).join('|')}))+)?\\b`,
  'gi',
);

/** "three point nine" -> "3.9", so a number written in words cannot slip past the check. */
function spelledToDigits(text: string): string {
  return text.replace(SPELLED_NUMBER, (phrase) => {
    const [whole, fraction] = phrase.toLowerCase().split(/\s+point\b/);
    let total = 0;
    let part = 0;
    for (const w of whole.split(/[\s-]+/)) {
      if (w === 'and') continue;
      if (w === 'hundred') part = (part || 1) * 100;
      else if (w === 'thousand' || w === 'million') {
        total += (part || 1) * (w === 'thousand' ? 1e3 : 1e6);
        part = 0;
      } else part += WORD_VALUE[w];
    }
    const decimals = fraction?.trim().split(/[\s-]+/).map((w) => WORD_VALUE[w]).join('');
    return `${total + part}${decimals ? `.${decimals}` : ''}`;
  });
}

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

/** Where a quoted number came from: of all that are close enough, one in the same unit, then the closest. */
function bestSource(q: ReturnType<typeof parseQuotedNumbers>[number], sources: ReadonlyArray<ReceiptSource>): ReceiptSource | undefined {
  const unit = q.quoted.slice(q.raw.length).trim();
  const otherUnit = (src: ReceiptSource) => (unit !== '' && !src.display.replace(/^[^\d-]*-?[\d.,]+\s*/, '').startsWith(unit) ? 1 : 0);
  return sources
    .filter((src) => matchesValue(q, src.value))
    .sort((a, b) => otherUnit(a) - otherUnit(b) || Math.abs(a.value - q.value) - Math.abs(b.value - q.value))[0];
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

  for (const q of parseQuotedNumbers(spelledToDigits(reply))) {
    if (isTrivial(q)) continue;
    if (seenQuoted.has(q.quoted)) continue;
    const hit = bestSource(q, allSources);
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
  return parseNumbers(spelledToDigits(reply)).filter((n) => !isTrivial(n)).length;
}

export function checkReplyNumbers(reply: string, groundText: string): string[] {
  const allowed = parseNumbers(groundText).map((n) => n.value);
  const unmatched: string[] = [];
  for (const n of parseNumbers(spelledToDigits(reply))) {
    if (isTrivial(n)) continue;
    if (!matches(n, allowed)) unmatched.push(n.raw);
  }
  return [...new Set(unmatched)];
}

/* ---------------------------------------------------------------- turn runner */

/** How long to wait for a model that has another behind it. A healthy one answers in 1 to 2 s. */
const FIRST_CHOICE_WAIT_MS = 5_000;
const HANGING_MODEL_REST_MS = 5 * 60_000;
/** Models that just hung, and until when to try the others first. Per server instance. */
const restingUntil = new Map<string, number>();

/** The same models, with any that hung in the last few minutes moved to the back. */
export function healthyFirst(models: readonly string[], now = Date.now()): string[] {
  const resting = (m: string) => (restingUntil.get(m) ?? 0) > now;
  return [...models.filter((m) => !resting(m)), ...models.filter(resting)];
}

export function restModel(model: string, now = Date.now()): void {
  restingUntil.set(model, now + HANGING_MODEL_REST_MS);
}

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

  const provider = opts.provider ?? resolveGibbsProvider();
  const activeModels: readonly string[] = provider.kind === 'ollama' ? [provider.model] : healthyFirst(models);

  const baseBody = (contents: GeminiContent[], withTools = true) => ({
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    ...(withTools ? { tools: [{ functionDeclarations }] } : {}),
    generationConfig: { temperature, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
  });

  const invokeModel = (
    modelName: string,
    contents: GeminiContent[],
    withTools: boolean,
    timeoutMs: number,
  ) =>
    provider.kind === 'ollama'
      ? callOpenAiCompat(
          provider,
          buildOpenAiCompatRequest(modelName, systemPrompt, contents, functionDeclarations, withTools, temperature),
          signal,
          timeoutMs,
        )
      : callGemini(apiKey, modelName, baseBody(contents, withTools), signal, timeoutMs);

  // Round 1 with model fallback.
  let model = activeModels[0];
  let content: GeminiContent | null = null;
  const refusals: Refusal[] = [];
  /** The student hears why in plain words; the log already has the raw reason. */
  const sorry = () => ({ error: limitWords(refusals) });
  for (let i = 0; i < activeModels.length; i++) {
    if (signal?.aborted) return { error: 'aborted' };
    try {
      const r = await invokeModel(activeModels[i], opts.contents, true, i < activeModels.length - 1 ? FIRST_CHOICE_WAIT_MS : 20_000);
      if (!r.ok) {
        refusals.push(r);
        if ((r.status === 404 || r.status === 429 || r.status >= 500) && i < activeModels.length - 1) continue;
        return sorry();
      }
      if (r.content && r.content.parts.length > 0) {
        model = activeModels[i];
        content = r.content;
        break;
      }
    } catch (err) {
      refusals.push({ status: 0, detail: err instanceof Error ? err.message : String(err) });
      if (signal?.aborted) return { error: 'aborted' };
      if (i === activeModels.length - 1) {
        console.warn(`[gibbs] ${activeModels[i]} ${refusals[refusals.length - 1].detail}`);
        return sorry();
      }
      restModel(activeModels[i]);
      console.warn(`[gibbs] ${activeModels[i]} did not answer in time; trying ${activeModels[i + 1]}`);
    }
  }
  if (!content) return sorry();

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
    // He only showed something, and his answer came with it: asking again would just cost a second.
    const answered = content.parts.some((p) => p.text?.trim());
    const shownOnly = calls.every((p, i) => {
      const out = responses[i].functionResponse!.response;
      return SHOW_TOOLS.has(p.functionCall!.name) && !out.error && !out.refused;
    });
    if (answered && shownOnly) break;
    conversation.push(content, { role: 'user', parts: responses });
    const lastRound = round === maxRounds - 1;
    content = null;
    // The tools have already run, so if this model gives out here another one finishes the answer.
    for (const m of [model, ...activeModels.filter((other) => other !== model)]) {
      if (signal?.aborted) return { error: 'aborted' };
      try {
        const r = await invokeModel(m, conversation, !lastRound, m === model ? 12_000 : FIRST_CHOICE_WAIT_MS);
        if (r.ok && r.content && r.content.parts.length > 0) {
          content = r.content;
          model = m;
          break;
        }
        if (!r.ok) refusals.push(r);
      } catch {
        // Too slow: the next one.
        refusals.push({ status: 0, detail: 'too slow' });
      }
    }
    if (!content) break;
  }

  let text = (content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();
  if (!text) text = opts.fallbackText?.() ?? '';
  if (!text) return sorry();

  // Number check against everything Gibbs was given.
  const groundText = [systemPrompt, JSON.stringify(toolOutputs), opts.groundingText ?? ''].join('\n');
  const initialUnmatched = checkReplyNumbers(text, groundText);
  let unmatched = initialUnmatched;
  let caughtAndRewritten: CaughtAndRewritten | undefined;

  if (unmatched.length > 0 && !signal?.aborted) {
    onStatus?.(`Caught unverified number (${unmatched.slice(0, 2).join(', ')}) — checking live solver…`);
    try {
      const rewrite = await invokeModel(
        model,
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
