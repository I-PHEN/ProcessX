/**
 * Unsubscribe links work without signing in, so each carries an HMAC of the user id made with the
 * deployment's BETTER_AUTH_SECRET. Without the secret nobody can make a link for someone else.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export function unsubscribeToken(userId: string, secret: string): string {
  return createHmac('sha256', secret).update(`processx-unsubscribe:v1:${userId}`).digest('base64url');
}

export function verifyUnsubscribe(userId: string, token: string, secret: string): boolean {
  if (!userId || !token || secret.length < 32) return false;
  const want = Buffer.from(unsubscribeToken(userId, secret));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function unsubscribeUrls(base: string, userId: string, secret: string): { page: string; oneClick: string } {
  const t = unsubscribeToken(userId, secret);
  const make = (path: string) => {
    const u = new URL(path, base);
    u.searchParams.set('u', userId);
    u.searchParams.set('t', t);
    return u.toString();
  };
  return { page: make('/unsubscribe'), oneClick: make('/api/week/unsubscribe') };
}
