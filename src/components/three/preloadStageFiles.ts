import { preload } from 'react-dom';

/**
 * Every 3D page waits for the baked reflections before it can prepare a single material, so the
 * page itself asks for them. The address is written out: importing it would bring three.js along.
 */
export function preloadStageFiles(): void {
  preload('/env/studio-env-pmrem.bin', { as: 'fetch', crossOrigin: 'anonymous' });
}
