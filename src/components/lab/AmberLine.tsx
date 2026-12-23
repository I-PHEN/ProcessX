'use client';

/**
 * Gibbs, as one amber line like the surface of a liquid: flat at rest, moved by the student's voice
 * while they speak and by his own while he answers. Drawn in a thin strip, never over the 3D, and
 * it stops drawing once the surface is still.
 */
import { useEffect, useRef } from 'react';

export type TalkPhase = 'opening' | 'listening' | 'sending' | 'thinking' | 'speaking' | 'idle';

const AMBER = '#F59E0B';
const HEIGHT = 52;
const STEP_PX = 5;

export function AmberLine({ phase, getLevel }: { phase: TalkPhase; getLevel: () => number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const swellRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const waiting = phase === 'sending' || phase === 'thinking';
    const live = phase === 'listening' || phase === 'speaking' || waiting;
    let width = 0;
    let raf = 0;

    const draw = (now: number) => {
      const level = live ? getLevel() : 0;
      // While he thinks there is no sound to follow, so the surface only breathes.
      const target = waiting && level === 0 ? 0.13 + 0.05 * Math.sin(now * 0.004) : level;
      const swell = swellRef.current;
      swellRef.current = swell + (target - swell) * (target > swell ? 0.45 : 0.1);
      const s = swellRef.current;

      const mid = HEIGHT / 2;
      ctx.clearRect(0, 0, width, HEIGHT);
      ctx.beginPath();
      if (still) {
        ctx.moveTo(0, mid);
        ctx.lineTo(width, mid);
      } else {
        const t = now * 0.001;
        for (let x = 0; x <= width + STEP_PX; x += STEP_PX) {
          const u = Math.min(1, x / width);
          const held = Math.sin(Math.PI * u) ** 1.5;
          const wave =
            0.55 * Math.sin(u * 13 - t * 5.2) + 0.3 * Math.sin(u * 23 + t * 7.1) + 0.15 * Math.sin(u * 41 - t * 11);
          const y = mid + wave * held * s * (mid - 4);
          if (x === 0) ctx.moveTo(0, y);
          else ctx.lineTo(Math.min(x, width), y);
        }
      }
      ctx.strokeStyle = AMBER;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = 0.16 + 0.2 * s;
      ctx.lineWidth = 7 + (still ? s * 14 : 0);
      ctx.stroke();
      ctx.globalAlpha = phase === 'idle' || phase === 'opening' ? 0.6 : 1;
      ctx.lineWidth = 2.25;
      ctx.stroke();

      raf = live || s > 0.004 ? requestAnimationFrame(draw) : 0;
    };

    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = canvas.clientWidth;
      const w = Math.round(width * dpr);
      const h = Math.round(HEIGHT * dpr);
      // Setting the size wipes the strip, so only when it really changed: no blink between turns.
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cancelAnimationFrame(raf);
      draw(performance.now());
    };
    const seen = new ResizeObserver(fit);
    seen.observe(canvas);
    fit();
    return () => {
      seen.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [phase, getLevel]);

  return <canvas ref={canvasRef} className="block w-full" style={{ height: HEIGHT }} aria-hidden="true" />;
}
