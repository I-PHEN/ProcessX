/**
 * One-click unsubscribe from the Monday email. Mail apps POST here (RFC 8058) and the unsubscribe
 * page's button does too. No session needed: the signed token proves the link came from us.
 */
import { getPool } from '@/lib/server/db';
import { checkRateLimitDurable, requestClientKey } from '@/lib/server/rateLimit';
import { authBaseUrl } from '@/lib/server/auth';
import { verifyUnsubscribe } from '@/lib/week/unsubscribe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Redirect to the configured address, never one built from the request's own headers.
const back = (query: string) => Response.redirect(new URL(`/unsubscribe?${query}`, authBaseUrl()), 303);

/**
 * The List-Unsubscribe https address also gets opened by link checkers and people: answer a GET with a
 * redirect to the page that asks first. It changes nothing.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = new URLSearchParams();
  q.set('u', url.searchParams.get('u') ?? '');
  q.set('t', url.searchParams.get('t') ?? '');
  return back(q.toString());
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const userId = url.searchParams.get('u') ?? '';
  const token = url.searchParams.get('t') ?? '';
  const db = getPool();
  // Verify first, and limit per verified student: mail providers send many students' clicks from
  // shared addresses. Only links that fail verification are limited per address.
  const valid = Boolean(db) && verifyUnsubscribe(userId, token, process.env.BETTER_AUTH_SECRET ?? '');
  const quota = valid
    ? await checkRateLimitDurable(`unsubscribe:user:${userId}`, 10, 60_000)
    : await checkRateLimitDurable(`unsubscribe:bad:${requestClientKey(req)}`, 30, 60_000);
  if (!valid || !db || !quota.allowed) return back('bad=1');
  await db.query(
    `insert into px_week_settings (user_id, email_report)
     select id, false from "user" where id = $1
     on conflict (user_id) do update set email_report = false, updated_at = now()`,
    [userId],
  );
  return back('done=1');
}
