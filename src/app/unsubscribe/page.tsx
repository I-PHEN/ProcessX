import type { Metadata } from 'next';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';

export const metadata: Metadata = {
  title: 'Monday email — ProcessX',
  robots: { index: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

/** Where the email's "Stop these emails" link lands: one button, then a plain confirmation. */
export default async function UnsubscribePage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : '');
  const done = one('done') === '1';
  const bad = one('bad') === '1' || (!done && (!one('u') || !one('t')));
  const action = `/api/week/unsubscribe?u=${encodeURIComponent(one('u'))}&t=${encodeURIComponent(one('t'))}`;
  return (
    <main className="mx-auto grid min-h-dvh max-w-md place-content-center px-6" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <h1 className="text-[22px] font-bold tracking-tight">The Monday email</h1>
      {done ? (
        <p className="mt-2 text-[14.5px] leading-relaxed" style={{ color: C.textSecondary }}>
          Done. You will not get the Monday email any more. You can switch it back on from the Me page.
        </p>
      ) : bad ? (
        <p className="mt-2 text-[14.5px] leading-relaxed" style={{ color: C.textSecondary }}>
          That link did not work. Sign in and switch the Monday email off on the Me page.
        </p>
      ) : (
        <form method="post" action={action} className="mt-4">
          <p className="text-[14.5px] leading-relaxed" style={{ color: C.textSecondary }}>
            Stop the weekly report? Your streak and your plant are not affected.
          </p>
          <button
            type="submit"
            className="focus-ring mt-4 w-full rounded-full py-3 text-sm font-extrabold"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Stop the Monday emails
          </button>
        </form>
      )}
      <Link href="/me" className="focus-ring mt-5 text-center text-[13px] underline underline-offset-4" style={{ color: C.textMuted }}>
        Go to Me
      </Link>
    </main>
  );
}
