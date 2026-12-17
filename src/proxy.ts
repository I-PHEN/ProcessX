/**
 * The front door. Someone who has signed in on this browser goes straight to Home instead of the
 * cover; Home without that cookie goes back to the cover. The cookie is only a hint: Home still
 * checks the real session. With accounts off, the cookie is ignored (NEXT_PUBLIC_ACCOUNTS is inlined at
 * build), so a leftover one never strands anyone on Home.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { frontDoorRedirect, HOME_COOKIE, homeCookieCounts } from '@/lib/frontDoor/rules';

export function proxy(request: NextRequest) {
  const to = frontDoorRedirect(
    request.nextUrl.pathname,
    request.nextUrl.searchParams,
    homeCookieCounts(request.cookies.get(HOME_COOKIE)?.value, process.env.NEXT_PUBLIC_ACCOUNTS === '1'),
  );
  return to ? NextResponse.redirect(new URL(to, request.url)) : NextResponse.next();
}

export const config = { matcher: ['/', '/home'] };
