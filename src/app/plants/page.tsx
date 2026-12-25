import type { Metadata } from 'next';
import { PlantsScreen } from '@/components/home/PlantsScreen';
import { machineTotals } from '@/lib/home/totals';

export const metadata: Metadata = {
  title: 'Plants and labs — ProcessX',
  description: 'Every ProcessX plant and every unit lab in one place.',
};

export default function PlantsPage() {
  return <PlantsScreen totals={machineTotals()} />;
}
