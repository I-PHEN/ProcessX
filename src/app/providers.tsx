'use client';

import { ThemeProvider } from 'next-themes';
import { AccountHost } from '@/components/account/AccountHost';
import { InstallHost } from '@/components/app/InstallHost';
import { OfflineStatusPill } from '@/components/app/OfflineStatusPill';
import { ServiceWorkerRegister } from '@/components/app/ServiceWorkerRegister';
import { VisitTracker } from '@/components/app/VisitTracker';
import { PersistentStageProvider } from '@/components/three/PersistentStageProvider';

/**
 * Class-based theming on <html>: "dark" (control room — the default; the
 * plant at 3am) or "light" (cool gray studio). All flowsheet tokens are
 * CSS variables in globals.css that flip with the class — see
 * src/lib/design/tokens.ts. Dark is the brand on first visit; the toggle
 * persists a choice.
 */

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" disableTransitionOnChange>
      <PersistentStageProvider>{children}</PersistentStageProvider>
      <ServiceWorkerRegister />
      <OfflineStatusPill />
      <VisitTracker />
      <AccountHost />
      <InstallHost />
    </ThemeProvider>
  );
}
