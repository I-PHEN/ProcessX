/**
 * Shared front door for every /api/account route: accounts switched on, same-site request,
 * signed in, and not hammering the server. Returns the user, or the Response to send instead.
 */
import type { Pool } from 'pg';
import { authBaseUrl, getAuth, sessionUser } from './auth';
import { getPool } from './db';
import { checkRateLimitDurable } from './rateLimit';

export interface AccountRequest {
  user: { id: string; name: string; email: string };
  db: Pool;
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(data, { status, headers: { ...NO_STORE, ...headers } });
}

/** True when a state-changing request comes from our own pages, not from another site. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) {
    // Browsers always send Origin on cross-site POST/PUT/PATCH/DELETE; its absence means a
    // same-origin navigation or a non-browser client, which cookies alone cannot reach us from.
    return req.headers.get('sec-fetch-site') !== 'cross-site';
  }
  const allowed = new Set([new URL(req.url).origin, new URL(authBaseUrl()).origin]);
  for (const extra of (process.env.AUTH_TRUSTED_ORIGINS ?? '').split(',')) {
    if (extra.trim()) allowed.add(extra.trim().replace(/\/$/, ''));
  }
  return allowed.has(origin);
}

export async function requireAccount(req: Request): Promise<AccountRequest | Response> {
  const db = getPool();
  if (!getAuth() || !db) return json({ error: 'Accounts are not switched on yet.' }, 503);
  if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) {
    return json({ error: 'Cross-site request refused.' }, 403);
  }
  const user = await sessionUser(req.headers);
  if (!user) return json({ error: 'Please sign in.' }, 401);
  const quota = await checkRateLimitDurable(`account:${user.id}`, 120, 60_000);
  if (!quota.allowed) {
    return json({ error: 'Too many requests. Try again in a minute.' }, 429, {
      'Retry-After': String(quota.retryAfterSeconds),
    });
  }
  return { user, db };
}
