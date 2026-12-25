import type { Metadata } from 'next';
import { PowerArena } from '@/components/power/PowerArena';
import { preloadStageFiles } from '@/components/three/preloadStageFiles';

const title = 'Keep the lights on — ProcessX';
const description = 'Run a steam power station for one evening. Too little fire and the city goes dark, too much and the station shuts down. Real physics, 100 seconds.';

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: 'website', siteName: 'ProcessX', images: [{ url: '/og-processx.png', width: 1200, height: 630, alt: 'ProcessX' }] },
};

export default function PowerPage() {
  preloadStageFiles();
  return <PowerArena />;
}
