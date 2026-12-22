import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DEFAULT_API_URL = 'https://processx-six.vercel.app';
const DOGET_MISSING_ERROR =
  'Google Apps Script read handler (doGet) is not deployed yet. Update Code.gs and publish a new deployment version.';

function stripOuterQuotes(value) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function loadEnvFromFiles(cwd) {
  const loaded = {};
  for (const filename of ['.env.local', '.env']) {
    let raw = '';
    try {
      raw = readFileSync(join(cwd, filename), 'utf8');
    } catch {
      continue;
    }
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const normalized = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eq = normalized.indexOf('=');
      if (eq <= 0) continue;
      const key = normalized.slice(0, eq).trim();
      const val = stripOuterQuotes(normalized.slice(eq + 1).trim());
      if (!(key in loaded)) loaded[key] = val;
    }
  }
  return loaded;
}

function parseLimit(raw, fallback = 50) {
  if (!raw) return fallback;
  const trimmed = String(raw).trim();
  if (!/^-?\d+$/.test(trimmed)) return fallback;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(500, Math.max(1, parsed));
}

function parseSince(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function parseArgs(argv) {
  const opts = {
    json: false,
    limit: 50,
    since: null,
    via: 'sheet',
    apiUrl: DEFAULT_API_URL,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      opts.json = true;
    } else if (arg.startsWith('--limit=')) {
      opts.limit = parseLimit(arg.slice('--limit='.length), 50);
    } else if (arg === '--limit' && argv[i + 1]) {
      opts.limit = parseLimit(argv[++i], 50);
    } else if (arg.startsWith('--since=')) {
      opts.since = parseSince(arg.slice('--since='.length));
    } else if (arg === '--since' && argv[i + 1]) {
      opts.since = parseSince(argv[++i]);
    } else if (arg.startsWith('--via=')) {
      opts.via = arg.slice('--via='.length).trim().toLowerCase();
    } else if (arg === '--via' && argv[i + 1]) {
      opts.via = argv[++i].trim().toLowerCase();
    } else if (arg.startsWith('--api-url=')) {
      opts.apiUrl = arg.slice('--api-url='.length).trim();
    } else if (arg === '--api-url' && argv[i + 1]) {
      opts.apiUrl = argv[++i].trim();
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: npm run feedback:read -- [--json] [--limit=50] [--since=YYYY-MM-DD] [--via=sheet|api] [--api-url=URL]',
      );
      process.exit(0);
    }
  }

  return opts;
}

function normalizeRow(raw, index) {
  const rec = raw && typeof raw === 'object' ? raw : {};
  const rowNum = Number(rec.row);
  const ratingNum =
    typeof rec.rating === 'number'
      ? rec.rating
      : typeof rec.rating === 'string' && rec.rating.trim()
        ? Number(rec.rating)
        : Number.NaN;
  return {
    row: Number.isFinite(rowNum) && rowNum >= 1 ? Math.trunc(rowNum) : index + 2,
    time: rec.time == null ? '' : String(rec.time),
    rating: Number.isFinite(ratingNum) ? ratingNum : null,
    performance: rec.performance == null ? '' : String(rec.performance),
    confused: rec.confused == null ? '' : String(rec.confused),
    wish: rec.wish == null ? '' : String(rec.wish),
    contact: rec.contact == null ? '' : String(rec.contact),
    unit: rec.unit == null ? '' : String(rec.unit),
    page: rec.page == null ? '' : String(rec.page),
    device: rec.device == null ? '' : String(rec.device),
    screen: rec.screen == null ? '' : String(rec.screen),
    userAgent: rec.userAgent == null ? '' : String(rec.userAgent),
  };
}

function summarizeRows(rows, total) {
  let ratingSum = 0;
  let ratingCount = 0;
  const byUnit = {};
  const byPerformance = {};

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

function formatBreakdown(counts) {
  const entries = Object.entries(counts);
  return entries.length > 0 ? entries.map(([k, v]) => `${k}: ${v}`).join(', ') : 'none';
}

function formatMarkdown(result) {
  const { summary, rows } = result;
  const avgLabel = summary.averageRating !== null ? `${summary.averageRating}/5` : 'n/a';
  const lines = [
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

async function readViaSheet({ sheetUrl, secret, limit, since, json }) {
  const url = new URL(sheetUrl);
  url.searchParams.set('secret', secret);
  url.searchParams.set('limit', String(limit));
  if (since) url.searchParams.set('since', since);

  const res = await fetch(url.toString(), {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    console.error(DOGET_MISSING_ERROR);
    process.exit(1);
  }

  if (!parsed || parsed.ok !== true || !Array.isArray(parsed.rows)) {
    console.error(parsed?.error ? `Sheet read failed: ${parsed.error}` : 'Sheet read failed.');
    process.exit(1);
  }

  const rows = parsed.rows.map(normalizeRow);
  const total =
    typeof parsed.total === 'number' && Number.isFinite(parsed.total)
      ? Math.trunc(parsed.total)
      : rows.length;
  const result = {
    ok: true,
    total,
    returned: rows.length,
    summary: summarizeRows(rows, total),
    rows,
  };

  console.log(json ? JSON.stringify(result, null, 2) : formatMarkdown(result));
}

async function readViaApi({ apiUrl, secret, limit, since, json }) {
  const base = apiUrl.replace(/\/$/, '');
  const url = new URL(`${base}/api/feedback`);
  url.searchParams.set('limit', String(limit));
  if (since) url.searchParams.set('since', since);
  url.searchParams.set('format', json ? 'json' : 'markdown');

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${secret}`,
      Accept: json ? 'application/json' : 'text/markdown',
    },
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();

  if (!res.ok) {
    let errorMessage = `API read failed (HTTP ${res.status})`;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error) errorMessage = `${errorMessage}: ${parsed.error}`;
    } catch {
      // Keep status message when upstream returned HTML.
    }
    console.error(errorMessage);
    process.exit(1);
  }

  console.log(text);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.via !== 'sheet' && opts.via !== 'api') {
    console.error(`Unknown --via mode "${opts.via}". Use --via=sheet or --via=api.`);
    process.exit(1);
  }

  const fileEnv = loadEnvFromFiles(process.cwd());
  const sheetUrl = (process.env.FEEDBACK_SHEET_URL ?? fileEnv.FEEDBACK_SHEET_URL ?? '').trim();
  const secret = (process.env.FEEDBACK_SHEET_SECRET ?? fileEnv.FEEDBACK_SHEET_SECRET ?? '').trim();

  if (!secret || (opts.via === 'sheet' && !sheetUrl)) {
    const missing = [!secret && 'FEEDBACK_SHEET_SECRET', opts.via === 'sheet' && !sheetUrl && 'FEEDBACK_SHEET_URL']
      .filter(Boolean)
      .join(', ');
    console.error(
      `Missing ${missing}. Pull your Vercel development env vars first:\n  bunx vercel env pull .env.local --environment=development`,
    );
    process.exit(1);
  }

  if (opts.via === 'sheet') {
    await readViaSheet({ sheetUrl, secret, limit: opts.limit, since: opts.since, json: opts.json });
  } else {
    await readViaApi({ apiUrl: opts.apiUrl, secret, limit: opts.limit, since: opts.since, json: opts.json });
  }
}

main().catch((err) => {
  console.error('Feedback read failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
