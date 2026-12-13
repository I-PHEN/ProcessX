import type { Metadata } from 'next';
import { LabsGallery } from '@/components/labs/LabsGallery';

export const metadata: Metadata = {
  title: 'All labs — ProcessX',
  description:
    'Every unit of the ProcessX propylene glycol plant as its own 3D lab: feed pump, jacketed reactor, cooler, vacuum flash drum and distillation column.',
};

export default function LabsPage() {
  return <LabsGallery />;
}
