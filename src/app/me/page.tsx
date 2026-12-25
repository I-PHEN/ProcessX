import type { Metadata } from 'next';
import { MeScreen } from '@/components/home/MeScreen';
import { machineTotals } from '@/lib/home/totals';

export const metadata: Metadata = {
  title: 'Me — ProcessX',
  robots: { index: false },
};

export default function MePage() {
  return <MeScreen totals={machineTotals()} />;
}
