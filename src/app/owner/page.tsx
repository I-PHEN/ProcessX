import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { OwnerScreen } from '@/components/owner/OwnerScreen';
import { ownerEmails, ownerOf } from '@/lib/server/owner';
import { ownerData } from '@/lib/server/ownerStats';
import { dayKeyOf } from '@/lib/week/rules';

export const dynamic = 'force-dynamic';

const whoIsAsking = cache(async () => ownerOf(await headers()));

/** Everyone else gets the ordinary 404 with the ordinary title, so nothing says there is a page here. */
export async function generateMetadata(): Promise<Metadata> {
  return (await whoIsAsking()) ? { title: 'Owner — ProcessX', robots: { index: false, follow: false } } : {};
}

export default async function OwnerPage() {
  const owner = await whoIsAsking();
  if (!owner) notFound();
  return <OwnerScreen first={await ownerData(owner.db, ownerEmails(), { today: dayKeyOf(Date.now()), range: 'week', onlyNotReally: false })} />;
}
