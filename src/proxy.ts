/**
 * The front door. Someone who has signed in on this browser goes straight to Home instead of the
 * cover; Home without that cookie goes back to the cover. The cookie is only a hint: Home still
 * checks the real session.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { frontDoorRedirect, HOME_COOKIE } from '@/lib/frontDoor/rules';

export function proxy(request: NextRequest) {
  const to = frontDoorRedirect(
    request.nextUrl.pathname,
    request.nextUrl.searchParams,
    request.cookies.get(HOME_COOKIE)?.value === '1',
  );
  return to ? NextResponse.redirect(new URL(to, request.url)) : NextResponse.next();
}

export const config = { matcher: ['/', '/home'] };
