/**
 * Switching notifications on and off on this device. The service worker is registered in production
 * only (ServiceWorkerRegister), so in `next dev` push reports "unavailable". On iPhone and iPad,
 * push exists only in the installed app; Safari in a tab has no PushManager.
 */
import { track } from '@/lib/analytics/track';
import { currentInstallPlatform } from '@/lib/frontDoor/install';

export type PushAvailability = 'ready' | 'needs-install' | 'unsupported';

export function pushAvailability(): PushAvailability {
  if (typeof window === 'undefined') return 'unsupported';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ready';
  return currentInstallPlatform() === 'ios' ? 'needs-install' : 'unsupported';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration('/')) ?? null;
}

export async function pushSubscribedHere(): Promise<boolean> {
  try {
    const reg = await registration();
    return Boolean(await reg?.pushManager.getSubscription());
  } catch {
    return false;
  }
}

/** Asks the browser first (it needs the tap that called this), then registers the device. */
export async function enablePush(publicKey: string, source: 'me' | 'week-card'): Promise<'on' | 'denied' | 'unavailable'> {
  if (pushAvailability() !== 'ready') return 'unavailable';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  const reg = await registration();
  if (!reg) return 'unavailable';
  try {
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    const body = sub.toJSON();
    const res = await fetch('/api/account/push', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: body.endpoint, keys: body.keys }),
    });
    if (!res.ok) {
      await sub.unsubscribe().catch(() => false);
      return 'unavailable';
    }
    track('push_opt_in', { source });
    return 'on';
  } catch {
    return 'unavailable';
  }
}

export async function disablePush(): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  if (!sub) return;
  await fetch('/api/account/push', {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: sub.endpoint }),
  }).catch(() => undefined);
  await sub.unsubscribe().catch(() => false);
  track('push_opt_out', { source: 'me' });
}
