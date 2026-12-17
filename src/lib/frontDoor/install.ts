/**
 * The browser side of installing: keeps the install prompt the browser offers (Chromium only),
 * says which kind of install this browser can do, and lets anything open the install sheet.
 */
import { installPlatform, type InstallPlatform } from './rules';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;
const changeListeners = new Set<() => void>();
const openListeners = new Set<() => void>();

const emitChange = () => changeListeners.forEach((fn) => fn());

export function captureInstallPrompt(e: Event): void {
  e.preventDefault(); // keep the browser's own mini-bar away; we ask at the right moment instead
  deferred = e as InstallPromptEvent;
  emitChange();
}

export function markInstalled(): void {
  installed = true;
  deferred = null;
  emitChange();
}

export function currentInstallPlatform(): InstallPlatform {
  if (typeof window === 'undefined') return 'unsupported';
  const standalone =
    installed ||
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as { standalone?: boolean }).standalone === true;
  return installPlatform({
    ua: navigator.userAgent,
    standalone,
    hasPrompt: deferred !== null,
    touchPoints: navigator.maxTouchPoints,
  });
}

export async function promptNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  const e = deferred;
  deferred = null; // a prompt can be shown only once
  emitChange();
  try {
    await e.prompt();
    return (await e.userChoice).outcome;
  } catch {
    // Already used, or the browser refused to show it: nothing to install from here.
    return 'unavailable';
  }
}

export function subscribeInstall(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export function openInstallSheet(): void {
  openListeners.forEach((fn) => fn());
}

export function onOpenInstallSheet(fn: () => void): () => void {
  openListeners.add(fn);
  return () => openListeners.delete(fn);
}

// Registered at module scope so an early `beforeinstallprompt` (before hydration) is not missed.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', captureInstallPrompt);
  window.addEventListener('appinstalled', markInstalled);
}
