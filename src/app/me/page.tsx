import type { Metadata } from 'next';
import { MeScreen } from '@/components/home/MeScreen';

export const metadata: Metadata = {
  title: 'Me — ProcessX',
  robots: { index: false },
};

export default function MePage() {
  return <MeScreen />;
}
