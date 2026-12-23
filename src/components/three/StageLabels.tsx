'use client';

import { useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { StageLabel3D } from '@/lib/three/types';

const ACCENT = '#38BDF8';
const scratch = new THREE.Vector3();

function Chip({ label, dark }: { label: StageLabel3D; dark: boolean }) {
  return (
    <div
      data-testid="stage-label"
      className="pointer-events-none flex flex-col items-center whitespace-nowrap rounded-lg border px-2 py-1 leading-tight tabular-nums shadow-md"
      style={{
        backgroundColor: dark ? 'rgba(14, 19, 27, 0.92)' : 'rgba(255, 255, 255, 0.95)',
        borderColor: ACCENT,
        color: dark ? '#F1F5F9' : '#0F172A',
      }}
    >
      {label.value ? (
        <>
          <span className="text-[10px] font-medium opacity-70">{label.title}</span>
          <span className="text-[12.5px] font-semibold">{label.value}</span>
        </>
      ) : (
        <span className="px-0.5 text-[15px] font-semibold">{label.title}</span>
      )}
    </div>
  );
}

/**
 * A chip beside its part on a short pointer line, so it never covers what it names. Near a screen
 * edge it swings to the inner side. The side is written straight to the DOM, never through state.
 */
function PointerLabel({ label, dark }: { label: StageLabel3D; dark: boolean }) {
  const chip = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const side = useRef<'left' | 'right' | null>(null);
  /** The chip `side` was last written to; drei may rebuild the DOM under us. */
  const placed = useRef<HTMLDivElement | null>(null);
  useFrame(({ camera }) => {
    if (!chip.current || !line.current) return;
    const x = scratch.set(...label.position).project(camera).x;
    const next = x > 0.3 ? 'left' : x < -0.3 ? 'right' : (side.current ?? label.side ?? 'right');
    if (next === side.current && placed.current === chip.current) return;
    side.current = next;
    placed.current = chip.current;
    chip.current.style.left = next === 'right' ? '34px' : 'auto';
    chip.current.style.right = next === 'left' ? '34px' : 'auto';
    line.current.style.transform = `rotate(${next === 'right' ? -40 : -140}deg)`;
  });
  return (
    <Html position={label.position} zIndexRange={[19, 15]} eps={0.01}>
      <div className="pointer-events-none relative h-0 w-0">
        <span className="absolute -left-[3px] -top-[3px] h-1.5 w-1.5 rounded-full" style={{ backgroundColor: ACCENT }} />
        <span ref={line} className="absolute left-0 top-0 h-px w-[46px] origin-left" style={{ backgroundColor: ACCENT }} />
        <div ref={chip} className="absolute bottom-[22px]">
          <Chip label={label} dark={dark} />
        </div>
      </div>
    </Html>
  );
}

/** Live-value chips pinned to parts by a director step. DOM only: no draw calls. */
export function StageLabels({ labels, dark }: { labels: StageLabel3D[]; dark: boolean }) {
  return (
    <>
      {labels.map((l) =>
        l.side ? (
          <PointerLabel key={l.id} label={l} dark={dark} />
        ) : (
          <Html key={l.id} position={l.position} center zIndexRange={[19, 15]} eps={0.01}>
            <Chip label={l} dark={dark} />
          </Html>
        ),
      )}
    </>
  );
}
