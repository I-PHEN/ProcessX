'use client';

import { Html } from '@react-three/drei';
import type { StageLabel3D } from '@/lib/three/types';

const ACCENT = '#38BDF8';

/** Live-value chips pinned to parts by a director step. DOM only: no draw calls. */
export function StageLabels({ labels, dark }: { labels: StageLabel3D[]; dark: boolean }) {
  const chipBg = dark ? 'rgba(14, 19, 27, 0.92)' : 'rgba(255, 255, 255, 0.95)';
  const ink = dark ? '#F1F5F9' : '#0F172A';
  return (
    <>
      {labels.map((l) => (
        <Html key={l.id} position={l.position} center zIndexRange={[19, 15]} eps={0.01}>
          <div
            data-testid="stage-label"
            className="pointer-events-none flex flex-col items-center whitespace-nowrap rounded-lg border px-2 py-1 leading-tight tabular-nums shadow-md"
            style={{ backgroundColor: chipBg, borderColor: ACCENT, color: ink }}
          >
            <span className="text-[10px] font-medium opacity-70">{l.title}</span>
            <span className="text-[12.5px] font-semibold">{l.value}</span>
          </div>
        </Html>
      ))}
    </>
  );
}
