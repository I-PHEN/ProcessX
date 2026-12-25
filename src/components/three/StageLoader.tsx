'use client';

/**
 * StageLoader — smooth translucent loading curtain with double counter-rotating
 * orbital rings for WebGL 3D assemblies so Shader/PMREM startup feels seamless.
 */

import { C } from '@/lib/design/tokens';

export interface StageLoaderProps {
  visible: boolean;
  label?: string;
}

export function StageLoader({ visible, label = 'Loading 3D model...' }: StageLoaderProps) {
  return (
    <div
      className={`absolute inset-0 z-30 flex flex-col items-center justify-center gap-3.5 transition-opacity max-md:pb-[34vh] duration-300 ${
        visible ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
      style={{ background: C.canvas }}
      aria-hidden={!visible}
    >
      <div className="relative flex h-14 w-14 items-center justify-center">
        {/* Outer orbital ring */}
        <svg
          viewBox="0 0 56 56"
          className="h-14 w-14 animate-spin"
          style={{ animationDuration: '2.4s' }}
          aria-hidden="true"
        >
          <circle
            cx="28"
            cy="28"
            r="24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeOpacity="0.16"
            style={{ color: C.bandLine }}
          />
          <path
            d="M 28 4 A 24 24 0 0 1 52 28"
            fill="none"
            stroke={C.nh3}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>

        {/* Inner counter-rotating ring */}
        <svg
          viewBox="0 0 38 38"
          className="absolute h-9 w-9 animate-spin"
          style={{ animationDuration: '3.2s', animationDirection: 'reverse' }}
          aria-hidden="true"
        >
          <path
            d="M 19 4 A 15 15 0 0 1 34 19 M 19 34 A 15 15 0 0 1 4 19"
            fill="none"
            stroke={C.inkSoft}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeOpacity="0.65"
          />
        </svg>

        {/* Center core pulse */}
        <span
          className="bd-pulse absolute h-2 w-2 rounded-full"
          style={{ background: C.nh3 }}
        />
      </div>

      <span
        className="font-mono text-[10.5px] font-bold tracking-[0.16em]"
        style={{ color: C.inkSoft }}
      >
        {label}
      </span>
    </div>
  );
}
