/**
 * Feedback from our own pages: the small question after a story or a Fix case, and the "Send
 * feedback" form. Kept in our database; a form also goes to the Google Sheet while that is set up,
 * and either one is enough for the message to count as received.
 */
import { after } from 'next/server';
import { FeedbackSchema, type FormFeedback } from '@/lib/feedback/rules';
import { sameOrigin } from '@/lib/server/accountRoute';
import { sessionUser } from '@/lib/server/auth';
import { getPool } from '@/lib/server/db';
import {
  fetchFeedbackRows,
  formatFeedbackMarkdown,
  parseFeedbackLimit,
  parseFeedbackSince,
  verifyFeedbackSecret,
} from '@/lib/server/feedbackSheet';
import { saveForm, saveMoment } from '@/lib/server/feedbackStore';
import { checkRateLimitDurable, requestClientKey } from '@/lib/server/rateLimit';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DAY_MS = 86_400_000;
const FORMS_PER_VISITOR = 10;
/** An answer and the line after it are two requests, twice a day; the rest is room for a retry. */
const ANSWERS_PER_VISITOR = 20;
/** A whole class can share one campus address. */
const PER_ADDRESS = 200;

/** Strips the leading characters a spreadsheet would treat as a formula. */
function cell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** True once the sheet has the row. Never throws. */
async function sendToSheet(sheetUrl: string, fb: FormFeedback): Promise<boolean> {
  // The sheet's columns are older than this form: the message goes under "Confusing / stuck".
  const row = {
    secret: process.env.FEEDBACK_SHEET_SECRET ?? '',
    time: new Date().toISOString(),
    rating: fb.rating ?? '',
    performance: '',
    confused: cell(fb.message),
    wish: '',
    contact: cell(fb.contact ?? ''),
    unit: cell(fb.unit),
    page: cell(fb.page),
    device: fb.device,
    screen: '',
    userAgent: '',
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
    if (res.ok && text.includes('"ok":true')) return true;
    console.error('[feedback] sheet rejected the row', res.status, text.slice(0, 200));
  } catch (err) {
    console.error('[feedback] sheet request failed', (err as Error).name);
  }
  return false;
}

/** Finishes after the answer has gone out, so nobody waits for the sheet. */
function inBackground(work: Promise<unknown>): void {
  try {
    after(() => work);
  } catch {
    // Called outside a request (the checks do): the promise simply runs on.
  }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-site request refused.' }, { status: 403 });
  const body = await readJsonWithLimit(req, 12_000);
  if (!body.ok) return Response.json({ error: body.error }, { status: body.status });
  const parsed = FeedbackSchema.safeParse(body.data);
  if (!parsed.success) return Response.json({ error: 'That feedback looks incomplete.' }, { status: 400 });
  const fb = parsed.data;

  // Bots fill every field. Pretend it worked and drop it.
  if (fb.kind === 'form' && fb.website) return Response.json({ ok: true });

  const perVisitor = await checkRateLimitDurable(`feedback:${fb.kind}:${fb.vid}`, fb.kind === 'form' ? FORMS_PER_VISITOR : ANSWERS_PER_VISITOR, DAY_MS);
  const perAddress = await checkRateLimitDurable(`feedback:daily:${requestClientKey(req)}`, PER_ADDRESS, DAY_MS);
  if (!perVisitor.allowed || !perAddress.allowed) {
    return Response.json({ error: 'Thanks! We already have plenty from you today.' }, { status: 429 });
  }

  const db = getPool();
  const sheetUrl = fb.kind === 'form' ? process.env.FEEDBACK_SHEET_URL?.trim() : undefined;
  if (!db && !sheetUrl) return Response.json({ error: 'Feedback is not set up yet.' }, { status: 503 });

  let saved = false;
  let seenBefore = false;
  if (db) {
    const user = await sessionUser(req.headers);
    try {
      if (fb.kind === 'form') seenBefore = !(await saveForm(db, fb, user?.id ?? null));
      else await saveMoment(db, fb, user?.id ?? null);
      saved = true;
    } catch (err) {
      console.error('[feedback] saving failed', (err as { code?: unknown } | null)?.code ?? 'error');
    }
  }
  if (sheetUrl && fb.kind === 'form' && !seenBefore) {
    const sheet = sendToSheet(sheetUrl, fb);
    if (saved) inBackground(sheet);
    else saved = await sheet;
  }
  if (!saved) return Response.json({ error: 'Could not save feedback right now.' }, { status: 502 });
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
