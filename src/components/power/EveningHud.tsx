'use client';

/**
 * The controls of one evening. Needles, clock and numbers are written to the page straight from the running evening each
 * frame; React draws only what changes now and then: a message, a district, the spare pump.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Flame, LightbulbOff, Lightbulb, RotateCw } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { canReconnect, clockText, DISTRICTS, EVENING_S, FIRE_MAX, LIMITS, waterPct } from '@/lib/power/evening';
import type { EveningRunner, Tone } from '@/lib/power/runner';

const BAR = { lo: 50, hi: 100 } as const;
const HZ = { lo: 48, hi: 52 } as const;
const pct = (v: number, r: { lo: number; hi: number }) => Math.max(0, Math.min(100, (100 * (v - r.lo)) / (r.hi - r.lo)));

const TONE: Record<Tone, { bg: string; fg: string; line: string }> = {
  calm: { bg: '#1b2030', fg: '#eef1fa', line: 'rgba(255,255,255,0.16)' },
  soon: { bg: '#3a2a0c', fg: '#ffe0a3', line: 'rgba(245,158,11,0.55)' },
  danger: { bg: '#4a1518', fg: '#ffdedb', line: 'rgba(248,113,113,0.7)' },
  good: { bg: '#10351f', fg: '#c9f7d8', line: 'rgba(74,222,128,0.55)' },
};

function Dial({ name, unit, range, good, value, needle, note }: {
  name: string;
  unit: string;
  range: { lo: number; hi: number };
  good: readonly [number, number];
  value: React.RefObject<HTMLSpanElement | null>;
  needle: React.RefObject<HTMLDivElement | null>;
  note: string;
}) {
  return (
    <div className="min-w-0 flex-1" role="group" aria-label={note}>
      <div className="flex items-baseline justify-between gap-2 text-[12.5px]" style={{ color: C.textSecondary }}>
        <span>{name}</span>
        <span className="whitespace-nowrap"><span ref={value} className="text-[16px] font-bold tabular-nums" style={{ color: C.textPrimary }} /> {unit}</span>
      </div>
      <div className="relative mt-1 h-3.5 rounded-full" style={{ backgroundColor: '#4a2024' }}>
        <div className="absolute inset-y-0 rounded-full" style={{ left: `${pct(good[0], range)}%`, right: `${100 - pct(good[1], range)}%`, backgroundColor: '#2fae66' }} />
        {/* A full-width layer moved by transform, so the needle never lays the page out again. */}
        <div ref={needle} className="absolute inset-0 will-change-transform">
          <div className="absolute -top-1 left-0 h-[22px] w-[5px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_2px_#0b0d14]" />
        </div>
      </div>
    </div>
  );
}

export function EveningHud({ runner }: { runner: EveningRunner }) {
  useSyncExternalStore(runner.subscribe, runner.getVersion, runner.getVersion);
  const s = runner.state;
  const clockRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const barNeedleRef = useRef<HTMLDivElement>(null);
  const hzRef = useRef<HTMLSpanElement>(null);
  const hzNeedleRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const fireRef = useRef<HTMLSpanElement>(null);
  const heatRef = useRef<HTMLDivElement>(null);
  const needRef = useRef<HTMLSpanElement>(null);
  const waterRef = useRef<HTMLSpanElement>(null);
  const edgeRef = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  /** A lit district asks once before it goes dark. */
  const [armed, setArmed] = useState<number | null>(null);
  useEffect(() => {
    if (armed === null) return;
    const id = window.setTimeout(() => setArmed(null), 2200);
    return () => window.clearTimeout(id);
  }, [armed]);

  useEffect(() => {
    let raf = 0;
    let tick = 0;
    const draw = () => {
      raf = window.requestAnimationFrame(draw);
      const st = runner.state;
      if (barNeedleRef.current) barNeedleRef.current.style.transform = `translate3d(${pct(st.bar, BAR)}%,0,0)`;
      if (hzNeedleRef.current) hzNeedleRef.current.style.transform = `translate3d(${pct(st.hz, HZ)}%,0,0)`;
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${st.fire / FIRE_MAX})`;
      if (heatRef.current) heatRef.current.style.transform = `translate3d(${(100 * Math.min(FIRE_MAX, st.heat)) / FIRE_MAX}%,0,0)`;
      if (timeRef.current) timeRef.current.style.transform = `scaleX(${st.t / EVENING_S})`;
      const danger = Math.max((st.bar - 85) / 9, (66 - st.bar) / 14, (49.4 - st.hz) / 1);
      if (edgeRef.current) edgeRef.current.style.opacity = String(Math.max(0, Math.min(1, danger)));
      tick += 1;
      if (tick % 6 !== 1) return;
      const put = (el: HTMLElement | null, text: string) => { if (el && el.textContent !== text) el.textContent = text; };
      put(clockRef.current, clockText(st.t));
      put(barRef.current, String(Math.round(st.bar)));
      put(hzRef.current, st.hz.toFixed(1));
      put(fireRef.current, `${Math.round(st.fire * 100)} %`);
      put(needRef.current, `${(st.takenKW / 1000).toFixed(0)} MW`);
      put(waterRef.current, `${Math.round(waterPct(st))} %`);
      track.current?.setAttribute('aria-valuenow', String(Math.round(st.fire * 100)));
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [runner]);

  const setFrom = useCallback((x: number) => {
    const el = track.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    runner.setFire(((x - b.left) / b.width) * FIRE_MAX);
  }, [runner]);
  // Arrow keys work from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowRight: 0.03, ArrowUp: 0.03, ArrowLeft: -0.03, ArrowDown: -0.03 }[e.key];
      if (step !== undefined) {
        e.preventDefault();
        runner.setFire(runner.state.fire + step);
      } else if (e.key === ' ' && runner.state.pumpOut) {
        e.preventDefault();
        runner.sparePump();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runner]);

  const { banner } = runner;
  const tone = banner ? TONE[banner.tone] : null;
  const pumpDown = s.pumpOut && !s.sparePump;

  return (
    <>
      <div ref={edgeRef} className="pointer-events-none absolute inset-0 z-20 opacity-0" style={{ boxShadow: 'inset 0 0 min(110px, 15vw) min(26px, 2.5vw) rgba(239,68,68,0.5)' }} aria-hidden="true" />

      <div className="pointer-events-none absolute inset-x-3 top-[58px] z-30 flex flex-col items-center gap-2 sm:top-3.5">
        <div className="rounded-2xl border px-4 pb-2 pt-1.5 text-center" style={{ backgroundColor: 'rgba(14,16,26,0.86)', borderColor: C.glassBorder }}>
          <span ref={clockRef} className="font-display text-[30px] font-medium leading-none tabular-nums" style={{ color: '#fff' }} data-testid="evening-clock">18:00</span>
          <div className="relative mt-1.5 h-1 w-[168px] overflow-hidden rounded-full" style={{ backgroundColor: 'rgba(255,255,255,0.18)' }}>
            <div ref={timeRef} className="h-full origin-left rounded-full" style={{ backgroundColor: C.accentPrimary, transform: 'scaleX(0)' }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] tabular-nums" style={{ color: C.textSecondary }}><span>{clockText(0)}</span><span>{clockText(EVENING_S)}</span></div>
        </div>
        <div className="flex min-h-[44px] items-start" role="status" aria-live="polite">
          {banner && tone && (
            <p key={banner.id} data-testid="evening-banner" className="px-power-banner max-w-[min(520px,92vw)] rounded-2xl border px-4 py-2 text-center text-[14px] font-semibold leading-snug sm:text-[15px]" style={{ backgroundColor: tone.bg, color: tone.fg, borderColor: tone.line }}>
              {banner.text}
            </p>
          )}
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-2.5 bottom-[max(10px,env(safe-area-inset-bottom))] z-30 flex flex-col items-center gap-2">
        {pumpDown && (
          <button type="button" onClick={() => runner.sparePump()} data-testid="spare-pump" className="px-power-alert focus-ring pointer-events-auto inline-flex min-h-[54px] items-center gap-2.5 rounded-full px-6 text-[16px] font-bold" style={{ backgroundColor: '#dc2626', color: '#fff' }}>
            <RotateCw className="h-5 w-5" aria-hidden="true" />
            Start the spare pump
            <span className="text-[13px] font-semibold opacity-90">water <span ref={waterRef} className="tabular-nums" /></span>
          </button>
        )}
        <section aria-label="Station controls" className="pointer-events-auto w-full max-w-[640px] rounded-[22px] border p-3 sm:p-3.5" style={{ backgroundColor: 'rgba(14,16,26,0.94)', borderColor: C.glassBorder, color: C.textPrimary }}>
          <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Districts of the city">
            {DISTRICTS.map((d, i) => {
              const { on } = s.districts[i];
              const back = canReconnect(s, i);
              const ask = armed === i && on;
              return (
                <button
                  key={d.id}
                  type="button"
                  disabled={!on && !back}
                  data-testid={`district-${d.id}`}
                  aria-label={on ? (ask ? `Tap again to switch ${d.name} off` : `${d.name} is lit. Switch it off`) : back ? `Light ${d.name} again` : `${d.name} is dark`}
                  onClick={() => {
                    if (on && !ask) return setArmed(i);
                    setArmed(null);
                    runner.toggle(i);
                  }}
                  className={`focus-ring flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl border px-0.5 text-[11px] font-semibold leading-tight transition-colors sm:text-[12.5px] ${back ? 'px-power-alert' : ''}`}
                  style={
                    ask ? { backgroundColor: '#7f1d1d', borderColor: '#f87171', color: '#fff' }
                    : on ? { backgroundColor: '#4b3207', borderColor: '#d9921f', color: '#ffe2ad' }
                    : back ? { backgroundColor: '#14532d', borderColor: '#4ade80', color: '#dcfce7' }
                    : { backgroundColor: '#11131d', borderColor: '#2b3044', color: '#99a1b8' }
                  }
                >
                  {on ? <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" /> : <LightbulbOff className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span className="whitespace-nowrap">{ask ? 'Cut?' : d.name}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex gap-4 sm:gap-6">
            <Dial name="Steam" unit="bar" range={BAR} good={LIMITS.goodBar} value={barRef} needle={barNeedleRef} note={`Steam pressure. Keep it between ${LIMITS.goodBar[0]} and ${LIMITS.goodBar[1]} bar.`} />
            <Dial name="Grid" unit="Hz" range={HZ} good={LIMITS.goodHz} value={hzRef} needle={hzNeedleRef} note={`Grid frequency. It should stay near 50 hertz.`} />
          </div>
          <div className="mt-3 flex items-center justify-between text-[12.5px]" style={{ color: C.textSecondary }}>
            <span className="inline-flex items-center gap-1.5"><Flame className="h-4 w-4" style={{ color: '#fb923c' }} aria-hidden="true" />Fire <span ref={fireRef} className="text-[15px] font-bold tabular-nums" style={{ color: C.textPrimary }} data-testid="fire-value" /></span>
            <span>The city is using <span ref={needRef} className="text-[15px] font-bold tabular-nums" style={{ color: C.textPrimary }} /></span>
          </div>
          <div
            ref={track}
            role="slider"
            tabIndex={0}
            aria-label="Fire"
            aria-valuemin={0}
            aria-valuemax={Math.round(FIRE_MAX * 100)}
            aria-valuenow={Math.round(s.fire * 100)}
            data-testid="fire"
            className="focus-ring relative mt-1.5 h-[56px] cursor-ew-resize touch-none select-none overflow-hidden rounded-2xl"
            style={{ backgroundColor: '#241711' }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setFrom(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) setFrom(e.clientX);
            }}
          >
            <div ref={fillRef} className="absolute inset-0 origin-left will-change-transform" style={{ background: 'linear-gradient(90deg,#7c2d12 0%,#ea580c 55%,#fbbf24 100%)' }} />
            {/* The heat that has reached the water: it follows the fire a few seconds behind. */}
            <div ref={heatRef} className="pointer-events-none absolute inset-0 will-change-transform">
              <div className="absolute inset-y-0 left-0 w-[3px] -translate-x-1/2 bg-white/90" />
            </div>
            <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-4 text-[12.5px] font-semibold" style={{ color: 'rgba(255,255,255,0.88)', textShadow: '0 1px 3px rgba(0,0,0,0.75)' }}>
              <span>Less</span><span>Drag the fire</span><span>More</span>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
