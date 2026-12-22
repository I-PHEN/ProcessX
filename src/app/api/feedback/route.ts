import { z } from 'zod';
import {
  fetchFeedbackRows,
  formatFeedbackMarkdown,
  parseFeedbackLimit,
  parseFeedbackSince,
  verifyFeedbackSecret,
} from '@/lib/server/feedbackSheet';
import { checkRateLimitDurable, requestClientKey } from '@/lib/server/rateLimit';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DAILY_SUBMISSIONS = 10;

const FeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  performance: z.string().trim().max(60),
  confused: z.string().trim().max(1500).optional().default(''),
  wish: z.string().trim().max(1500).optional().default(''),
  contact: z.string().trim().max(120).optional().default(''),
  unit: z.string().trim().max(40),
  page: z.string().trim().max(200),
  device: z.string().trim().max(40),
  screen: z.string().trim().max(40),
  // Honeypot: real people never see or fill this field.
  website: z.string().max(200).optional().default(''),
});

/** Strips the leading characters a spreadsheet would treat as a formula. */
function cell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export async function POST(req: Request) {
  const sheetUrl = process.env.FEEDBACK_SHEET_URL;
  if (!sheetUrl) {
    return Response.json({ error: 'Feedback is not set up yet.' }, { status: 503 });
  }

  const body = await readJsonWithLimit(req, 8_000);
  if (!body.ok) return Response.json({ error: body.error }, { status: body.status });

  const parsed = FeedbackSchema.safeParse(body.data);
  if (!parsed.success) {
    return Response.json({ error: 'That feedback looks incomplete.' }, { status: 400 });
  }
  const fb = parsed.data;

  // Bots fill every field. Pretend it worked and drop it.
  if (fb.website) return Response.json({ ok: true });

  const quota = await checkRateLimitDurable(
    `feedback:daily:${requestClientKey(req)}`,
    DAILY_SUBMISSIONS,
    86_400_000,
  );
  if (!quota.allowed) {
    return Response.json({ error: 'Thanks! We already have plenty from you today.' }, { status: 429 });
  }

  const row = {
    secret: process.env.FEEDBACK_SHEET_SECRET ?? '',
    time: new Date().toISOString(),
    rating: fb.rating,
    performance: cell(fb.performance),
    confused: cell(fb.confused),
    wish: cell(fb.wish),
    contact: cell(fb.contact),
    unit: cell(fb.unit),
    page: cell(fb.page),
    device: cell(fb.device),
    screen: cell(fb.screen),
    userAgent: cell((req.headers.get('user-agent') ?? '').slice(0, 300)),
  };

  try {
    const res = await fetch(sheetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(row),
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    if (!res.ok || !text.includes('"ok":true')) {
      console.error('[feedback] sheet rejected the row', res.status, text.slice(0, 200));
      return Response.json({ error: 'Could not save feedback right now.' }, { status: 502 });
    }
  } catch (err) {
    console.error('[feedback] sheet request failed', err);
    return Response.json({ error: 'Could not save feedback right now.' }, { status: 502 });
  }

  return Response.json({ ok: true });
}

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

function extractFeedbackSecret(req: Request): string | null {
  const auth = req.headers.get('authorization');
  if (auth) {
    const match = /^bearer\s+(.+)$/i.exec(auth.trim());
    if (match?.[1]) return match[1].trim();
  }
  const headerSecret = req.headers.get('x-feedback-secret')?.trim();
  return headerSecret || null;
}

export async function GET(req: Request) {
  const sheetUrl = process.env.FEEDBACK_SHEET_URL?.trim();
  const expectedSecret = process.env.FEEDBACK_SHEET_SECRET?.trim();
  if (!sheetUrl || !expectedSecret) {
    return Response.json(
      { error: 'Feedback reader is not set up yet.' },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const quota = await checkRateLimitDurable(
    `feedback:read:${requestClientKey(req)}`,
    60,
    3_600_000,
  );
  if (!quota.allowed) {
    return Response.json(
      { error: 'Rate limit exceeded. Try again later.' },
      { status: 429, headers: NO_STORE_HEADERS },
    );
  }

  if (!verifyFeedbackSecret(extractFeedbackSecret(req), expectedSecret)) {
    return Response.json({ error: 'Unauthorized.' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const url = new URL(req.url);
  const limit = parseFeedbackLimit(url.searchParams.get('limit'), 50);
  const since = parseFeedbackSince(url.searchParams.get('since'));
  const format = url.searchParams.get('format')?.trim().toLowerCase();

  const res = await fetchFeedbackRows({ sheetUrl, secret: expectedSecret, limit, since });
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: res.status, headers: NO_STORE_HEADERS });
  }

  if (format === 'markdown') {
    return new Response(formatFeedbackMarkdown(res.data), {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  return Response.json(res.data, { status: 200, headers: NO_STORE_HEADERS });
}
