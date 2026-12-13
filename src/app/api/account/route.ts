/** GET: who is signed in and what their account holds. DELETE: erase the account and everything in it. */
import { z } from 'zod';
import { getAuth, isPlaceholderEmail } from '@/lib/server/auth';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const { db, user } = ctx;
  const { rows } = await db.query<{
    created_at: Date;
    image: string | null;
    passkeys: number;
    google: boolean;
    plants: number;
    active_days: number;
  }>(
    `select u."createdAt" as created_at, u.image,
       (select count(*)::int from passkey p where p."userId" = u.id) as passkeys,
       exists(select 1 from account a where a."userId" = u.id and a."providerId" = 'google') as google,
       (select count(*)::int from px_saved_plant s where s.user_id = u.id) as plants,
       (select count(*)::int from px_active_day d where d.user_id = u.id) as active_days
     from "user" u where u.id = $1`,
    [user.id],
  );
  const row = rows[0];
  if (!row) return json({ error: 'Please sign in.' }, 401);
  return json({
    user: {
      name: user.name,
      email: isPlaceholderEmail(user.email) ? null : user.email,
      image: row.image,
      createdAt: row.created_at.toISOString(),
    },
    signIn: { passkeys: row.passkeys, google: row.google },
    counts: { savedPlants: row.plants, activeDays: row.active_days },
  });
}

const DeleteSchema = z.object({ confirm: z.literal('DELETE') });

export async function DELETE(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 200);
  if (!body.ok || !DeleteSchema.safeParse(body.data).success) {
    return json({ error: 'Type DELETE to confirm.' }, 400);
  }
  // Sign out first so the browser's cookies are cleared in the same response.
  const auth = getAuth()!;
  let cookieHeaders: string[] = [];
  try {
    const out = await auth.api.signOut({ headers: req.headers, returnHeaders: true });
    cookieHeaders = out.headers.getSetCookie();
  } catch {
    // The session may already be gone; deleting the user below still removes every session.
  }
  // Sessions, sign-in methods, passkeys, progress, saved plants and active days all cascade.
  await ctx.db.query('delete from "user" where id = $1', [ctx.user.id]);
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Content-Type': 'application/json' });
  for (const c of cookieHeaders) headers.append('Set-Cookie', c);
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}
