/**
 * Who may see the owner's page: a signed-in account whose verified email is in OWNER_EMAILS. Read on
 * every request and past the session cookie's cache, so taking an address out works at once.
 */
import type { Pool } from 'pg';
import { isOwner, parseOwnerEmails } from '@/lib/owner/rules';
import { getAuth } from './auth';
import { getPool } from './db';

export const ownerEmails = (): string[] => parseOwnerEmails(process.env.OWNER_EMAILS);

/** The owner and the database, or null for everyone else. Never throws. */
export async function ownerOf(headers: Headers): Promise<{ id: string; db: Pool } | null> {
  const owners = ownerEmails();
  if (owners.length === 0) return null;
  const auth = getAuth();
  const db = getPool();
  if (!auth || !db) return null;
  try {
    const s = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
    return s?.user && isOwner(s.user, owners) ? { id: s.user.id, db } : null;
  } catch {
    return null;
  }
}
