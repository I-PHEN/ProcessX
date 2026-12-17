import type { Metadata } from 'next';
import { PredictPageClient } from '@/components/predict/PredictPageClient';

export const metadata: Metadata = {
  title: 'Daily Predict — ProcessX',
  description: 'Three predictions a day about a real chemical plant. See how close you get.',
};

export default function PredictPage() {
  return <PredictPageClient />;
}
