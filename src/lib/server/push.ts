/**
 * Web push to the devices a student switched notifications on for. The VAPID keys come from the
 * deployment's settings (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT); without them push is
 * off and Me does not offer it. web-push is imported only when a notification is actually sent.
 */
import type { PushMessage } from '@/lib/week/notify';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function vapidPublicKey(): string | null {
  const key = process.env.VAPID_PUBLIC_KEY?.trim();
  return key || null;
}

export function pushConfigured(): boolean {
  return Boolean(vapidPublicKey() && process.env.VAPID_PRIVATE_KEY?.trim() && process.env.VAPID_SUBJECT?.trim());
}

/** For tests: every push goes here instead of out; endpoints listed as gone answer "gone". */
let testOutbox: Array<{ target: PushTarget; message: PushMessage }> | null = null;
let testGone = new Set<string>();
export function capturePushesForTests(
  outbox: Array<{ target: PushTarget; message: PushMessage }> | null,
  goneEndpoints: string[] = [],
): void {
  testOutbox = outbox;
  testGone = new Set(goneEndpoints);
}

/** 'gone' means the browser dropped this subscription: delete it. */
export async function sendPush(target: PushTarget, message: PushMessage): Promise<'sent' | 'gone' | 'failed'> {
  if (testOutbox) {
    if (testGone.has(target.endpoint)) return 'gone';
    testOutbox.push({ target, message });
    return 'sent';
  }
  if (!pushConfigured()) return 'failed';
  const webpush = (await import('web-push')).default;
  try {
    await webpush.sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify(message),
      {
        vapidDetails: {
          subject: process.env.VAPID_SUBJECT!.trim(),
          publicKey: vapidPublicKey()!,
          privateKey: process.env.VAPID_PRIVATE_KEY!.trim(),
        },
        TTL: 12 * 3600,
        timeout: 10_000,
      },
    );
    return 'sent';
  } catch (err) {
    const code = (err as { statusCode?: number }).statusCode;
    if (code === 404 || code === 410) return 'gone';
    console.error('[push] send failed', code ?? (err as Error).message);
    return 'failed';
  }
}
