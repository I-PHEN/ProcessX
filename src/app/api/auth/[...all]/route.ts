import { getAuth } from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  const auth = getAuth();
  if (!auth) {
    return Response.json(
      { error: 'Accounts are not switched on yet.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return auth.handler(req);
}

export { handle as GET, handle as POST };
