import type { Metadata } from 'next';
import { LabsScreen } from '@/components/labs/LabsScreen';
import { machineTotals } from '@/lib/home/totals';

export const metadata: Metadata = {
  title: 'Labs — ProcessX',
  description: 'Two whole plants and every machine in them, as 3D labs you can take apart, run and break.',
};

export default function LabsPage() {
  return <LabsScreen totals={machineTotals()} />;
}
