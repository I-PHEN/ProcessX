import type { Metadata } from 'next';
import { HomeScreen } from '@/components/home/HomeScreen';
import { machineTotals } from '@/lib/home/totals';

export const metadata: Metadata = {
  title: 'Home — ProcessX',
  robots: { index: false },
};

export default function HomePage() {
  return <HomeScreen totals={machineTotals()} />;
}
