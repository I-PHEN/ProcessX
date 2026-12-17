import type { Metadata } from 'next';
import { HomeScreen } from '@/components/home/HomeScreen';

export const metadata: Metadata = {
  title: 'Home — ProcessX',
  robots: { index: false },
};

export default function HomePage() {
  return <HomeScreen />;
}
