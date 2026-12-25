import type { Metadata } from 'next';
import { LabsGallery } from '@/components/labs/LabsGallery';
import { machineTotals } from '@/lib/home/totals';

export const metadata: Metadata = {
  title: 'All labs — ProcessX',
  description:
    'Real process machines as 3D labs, sorted by what they do: pumps and compressors, heat exchangers and boilers, reactors, columns, drums and decanters.',
};

export default function LabsPage() {
  return <LabsGallery totals={machineTotals()} />;
}
