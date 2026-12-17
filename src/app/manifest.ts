import type { MetadataRoute } from 'next';

/** Makes ProcessX installable: home screen on phones, dock or start menu on laptops. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'ProcessX',
    short_name: 'ProcessX',
    description: 'Interactive 3D chemical plant: cut open real equipment, run real physics, and learn with Gibbs.',
    start_url: '/home?source=app',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0B111C',
    theme_color: '#0B111C',
    categories: ['education', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Open the plant', url: '/plant?source=app', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Labs', url: '/lab?source=app', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
