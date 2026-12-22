import { createHash, timingSafeEqual } from 'node:crypto';

export interface FeedbackRow {
  row: number;
  time: string;
  rating: number | null;
  performance: string;
  confused: string;
  wish: string;
  contact: string;
  unit: string;
  page: string;
  device: string;
  screen: string;
  userAgent: string;
}

export interface FeedbackSummary {
  total: number;
  returned: number;
  averageRating: number | null;
  byUnit: Record<string, number>;
  byPerformance: Record<string, number>;
}

export interface FeedbackReadResult {
  ok: true;
  total: number;
  returned: number;
  summary: FeedbackSummary;
  rows: FeedbackRow[];
}

const DOGET_MISSING_ERROR =
  'Google Apps Script read handler (doGet) is not deployed yet. Update Code.gs and publish a new deployment version.';

/** Compares two secrets in constant time using SHA-256 digests so lengths never leak. */
export function verifyFeedbackSecret(provided: string | null, expected: string): boolean {
  if (!provided || !expected) return false;
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

/** Parses and clamps the row limit query parameter to 1..500. */
export function parseFeedbackLimit(raw: string | null, fallback = 50): number {
  const safeFallback = Math.min(500, Math.max(1, Math.trunc(fallback)));
  if (!raw) return safeFallback;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return safeFallback;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) return safeFallback;
  return Math.min(500, Math.max(1, parsed));
}

/** Parses an optional timestamp filter and normalizes it to an ISO string. */
export function parseFeedbackSince(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return String(value);
}

function asNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function normalizeFeedbackRow(raw: unknown, index: number): FeedbackRow {
  const record =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : ({} as Record<string, unknown>);
  const rowNum = asNumberOrNull(record.row);
  return {
    row: rowNum !== null && rowNum >= 1 ? Math.trunc(rowNum) : index + 2,
    time: asString(record.time),
    rating: asNumberOrNull(record.rating),
    performance: asString(record.performance),
    confused: asString(record.confused),
    wish: asString(record.wish),
    contact: asString(record.contact),
    unit: asString(record.unit),
    page: asString(record.page),
    device: asString(record.device),
    screen: asString(record.screen),
    userAgent: asString(record.userAgent),
  };
}

/** Computes aggregate counts and mean rating over a set of feedback rows. */
export function summarizeFeedbackRows(
  rows: FeedbackRow[],
  total = rows.length,
): FeedbackSummary {
  let ratingSum = 0;
  let ratingCount = 0;
  const byUnit: Record<string, number> = {};
  const byPerformance: Record<string, number> = {};

  for (const row of rows) {
    if (row.rating !== null && Number.isFinite(row.rating)) {
      ratingSum += row.rating;
      ratingCount += 1;
    }
    const unitKey = row.unit.trim() || 'unknown';
    byUnit[unitKey] = (byUnit[unitKey] ?? 0) + 1;

    const perfKey = row.performance.trim() || 'unknown';
    byPerformance[perfKey] = (byPerformance[perfKey] ?? 0) + 1;
  }

  return {
    total,
    returned: rows.length,
    averageRating: ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 10) / 10 : null,
    byUnit,
    byPerformance,
  };
}

/** Fetches feedback rows from the deployed Google Apps Script web app doGet endpoint. */
export async function fetchFeedbackRows(opts: {
  sheetUrl: string;
  secret: string;
  limit?: number;
  since?: string | null;
}): Promise<{ ok: true; data: FeedbackReadResult } | { ok: false; status: number; error: string }> {
  let url: URL;
  try {
    url = new URL(opts.sheetUrl);
  } catch {
    return { ok: false, status: 500, error: 'FEEDBACK_SHEET_URL is not a valid URL.' };
  }

  const limit = parseFeedbackLimit(
    opts.limit !== undefined ? String(opts.limit) : null,
    50,
  );
  url.searchParams.set('secret', opts.secret);
  url.searchParams.set('limit', String(limit));
  if (opts.since) url.searchParams.set('since', opts.since);

  let text = '';
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    text = await res.text();
  } catch (err) {
    console.error('[feedback] sheet read request failed', err);
    return { ok: false, status: 502, error: 'Could not read feedback sheet right now.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, status: 502, error: DOGET_MISSING_ERROR };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, status: 502, error: 'Sheet read failed.' };
  }

  const record = parsed as Record<string, unknown>;
  if (record.ok !== true || !Array.isArray(record.rows)) {
    const errorMsg =
      typeof record.error === 'string' && record.error.trim()
        ? record.error
        : 'Sheet read failed.';
    return { ok: false, status: 502, error: errorMsg };
  }

  const rows = record.rows.map(normalizeFeedbackRow);
  const totalRaw = asNumberOrNull(record.total);
  const total = totalRaw !== null && totalRaw >= 0 ? Math.trunc(totalRaw) : rows.length;
  const summary = summarizeFeedbackRows(rows, total);

  return {
    ok: true,
    data: {
      ok: true,
      total,
      returned: rows.length,
      summary,
      rows,
    },
  };
}

function formatBreakdown(counts: Record<string, number>): string {
  const entries = Object.entries(counts);
  if (entries.length === 0) return 'none';
  return entries.map(([key, count]) => `${key}: ${count}`).join(', ');
}

/** Formats feedback summary and entries into concise Markdown for AI assistants. */
export function formatFeedbackMarkdown(result: FeedbackReadResult): string {
  const { summary, rows } = result;
  const avgLabel = summary.averageRating !== null ? `${summary.averageRating}/5` : 'n/a';
  const lines: string[] = [
    '# ProcessX Feedback',
    '',
    `- Total responses: ${summary.total}`,
    `- Showing: ${summary.returned}`,
    `- Average rating: ${avgLabel}`,
    `- By unit: ${formatBreakdown(summary.byUnit)}`,
    `- By performance: ${formatBreakdown(summary.byPerformance)}`,
  ];

  if (rows.length === 0) {
    lines.push('', '_No feedback responses matched._');
    return lines.join('\n');
  }

  for (const row of rows) {
    const ratingLabel = row.rating !== null ? `${row.rating}/5` : '?/5';
    const timeLabel = row.time || 'unknown time';
    const unitLabel = row.unit || 'unknown';
    const perfLabel = row.performance || 'unspecified';

    lines.push('', `## #${row.row} — ${timeLabel} | Rating ${ratingLabel} | ${unitLabel} (${perfLabel})`);
    if (row.page) lines.push(`- **Page:** ${row.page}`);
    const deviceDetails = [row.device, row.screen].filter(Boolean).join(' · ');
    if (deviceDetails) lines.push(`- **Device:** ${deviceDetails}`);
    if (row.confused) lines.push(`- **Confusing / stuck:** ${row.confused}`);
    if (row.wish) lines.push(`- **Add next:** ${row.wish}`);
    if (row.contact) lines.push(`- **Contact:** ${row.contact}`);
  }

  return lines.join('\n');
}
