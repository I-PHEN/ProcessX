'use client';

import { useSyncExternalStore } from 'react';

const noopSubscribe = () => () => undefined;

function hello(): string {
  const h = new Date().getHours();
  if (h >= 4 && h < 12) return 'Good morning';
  return h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Hello, and their name. What to do next is the card below. */
export function Greeting({ name }: { name: string }) {
  const word = useSyncExternalStore(noopSubscribe, hello, () => 'Hi');
  return <h1 className="mt-3 text-[24px] font-bold tracking-tight lg:mb-4 lg:mt-0 lg:text-[30px] lg:leading-none">{name ? `${word}, ${name}` : word}</h1>;
}
