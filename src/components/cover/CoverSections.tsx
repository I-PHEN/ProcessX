'use client';

/**
 * The cover below the plant story: a case to solve, Gibbs answering, and a pump to slow down. Motion is
 * opacity and transform only, starts when a section is reached, and plays once.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { ArrowRight, Check, Mic, RotateCcw, X } from 'lucide-react';
import type { CaseShot, Showcase } from '@/lib/cover/showcase';
import { C } from '@/lib/design/tokens';

type Play = 'still' | 'wait' | 'on';

/** 'still' (everything shown) until we know the section is below the fold and motion is welcome. */
function usePlay(): { ref: React.RefObject<HTMLDivElement | null>; play: Play } {
  const ref = useRef<HTMLDivElement>(null);
  const [play, setPlay] = useState<Play>('still');
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let first = true;
    const obs = new IntersectionObserver(
      ([e]) => {
        const reached = e.intersectionRatio >= 0.35 || e.intersectionRect.height > window.innerHeight * 0.45;
        if (first && !reached && motion) setPlay('wait');
        first = false;
        if (reached) {
          setPlay('on');
          obs.disconnect();
        }
      },
      { threshold: [0, 0.15, 0.35, 0.6] },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return { ref, play };
}

const after = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties;

/** Pictures of one machine on top of each other; only the shown one is visible, so a change is a soft cut. */
function Shots({ shots, shown, load, jolt = false, children }: { shots: readonly CaseShot[]; shown: CaseShot; load: boolean; jolt?: boolean; children?: React.ReactNode }) {
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === 'light' ? 'light' : 'dark';
  return (
    <div className="px-panel relative aspect-[4/3] overflow-hidden rounded-[22px] sm:aspect-[16/10]">
      <div className={`absolute inset-0 ${jolt ? 'px-jolt' : ''}`} aria-hidden="true">
        {load &&
          resolvedTheme &&
          shots.map((s) => (
            <span
              key={s}
              className="px-shot absolute -inset-1.5 bg-cover bg-center"
              style={{ backgroundImage: `url(/hero/case-${s}-${theme}.webp)`, opacity: s === shown ? 1 : 0 }}
            />
          ))}
      </div>
      {children}
    </div>
  );
}

const FIX_SHOTS = ['compressor-whole', 'compressor-strainer', 'compressor-shaft', 'compressor-valve'] as const;

export function FixSection({ fix, load }: { fix: Showcase['fix']; load: boolean }) {
  const { ref, play } = usePlay();
  const [picked, setPicked] = useState<string | null>(null);
  const [tried, setTried] = useState<readonly string[]>([]);
  const now = fix.suspects.find((s) => s.id === picked);
  const solved = fix.suspects.some((s) => s.guilty && tried.includes(s.id));
  const pick = (id: string) => {
    setPicked(id);
    setTried((t) => (t.includes(id) ? t : [...t, id]));
  };
  return (
    <section aria-labelledby="fix-title" className="px-section">
      <div ref={ref} data-play={play} className="mx-auto grid w-full max-w-[1320px] items-center gap-8 px-5 sm:px-8 lg:grid-cols-12 lg:gap-12">
        {/* On a phone the picture stays in sight while they tap down the list. */}
        <div className="px-in max-lg:sticky max-lg:top-[68px] max-lg:z-10 lg:col-span-7">
          <Shots shots={FIX_SHOTS} shown={now?.shot ?? 'compressor-whole'} load={load} jolt={play === 'on' && !solved && !now} />
        </div>
        <div className="lg:col-span-5">
          <p className="px-kicker px-in" style={after(80)}>Fix</p>
          <h2 id="fix-title" className="px-h2 px-in" style={after(140)}>
            Something is <span className="italic" style={{ color: C.accentPrimary }}>banging.</span>
          </h2>
          <p className="px-lead px-in" style={after(200)}>{fix.headline}</p>
          <p className="px-in mt-6 text-[14px] font-semibold" style={after(420)}>Who did it?</p>
          <ul className="mt-2.5 grid gap-2">
            {fix.suspects.map((s, i) => {
              const open = picked === s.id;
              const done = tried.includes(s.id);
              return (
                <li key={s.id} className="px-in" style={after(500 + i * 90)}>
                  <button
                    type="button"
                    onClick={() => pick(s.id)}
                    aria-expanded={open}
                    className="px-suspect focus-ring w-full rounded-[16px] border px-4 text-left"
                    data-open={open}
                  >
                    <span className="flex min-h-[52px] items-center justify-between gap-3 py-3 text-[15px] font-semibold leading-snug">
                      {s.label}
                      {done &&
                        (s.guilty ? (
                          <Check className="h-4 w-4 shrink-0" style={{ color: C.statusSuccess }} aria-label="It was this" />
                        ) : (
                          <X className="h-4 w-4 shrink-0" style={{ color: C.statusError }} aria-label="It was not this" />
                        ))}
                    </span>
                    <span className="px-fold" data-open={open}>
                      <span className="block overflow-hidden">
                        <span className="block pb-4 text-[14px] font-normal leading-relaxed" style={{ color: C.textSecondary }}>
                          {s.answer}
                          {s.cost && (
                            <span className="mt-1.5 block font-semibold" style={{ color: C.textPrimary }}>
                              Changing it for nothing: about {s.cost}.
                            </span>
                          )}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <Link href="/lab/compressor?mode=autopsy" className="px-in px-btn-primary focus-ring mt-6 px-5 py-2.5 text-[14px]" style={after(820)}>
            {solved ? 'You got it. See the other cases' : 'See all the cases'}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

const GIBBS_SHOTS = ['boiler-whole', 'boiler-tubes'] as const;

/** Words arrive one after another, the way he says them. */
function Spoken({ text, from }: { text: string; from: number }) {
  return text.split(' ').map((w, i) => (
    <span key={i} className="px-word" style={after(from + i * 55)}>
      {w}{' '}
    </span>
  ));
}

export function GibbsSection({ boiler, load }: { boiler: Showcase['boiler']; load: boolean }) {
  const { ref, play } = usePlay();
  const [run, setRun] = useState(0);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (play === 'wait') return;
    const t = window.setTimeout(() => setLit(true), play === 'on' ? 1500 : 0);
    return () => window.clearTimeout(t);
  }, [play, run]);
  const answer = `A crust has grown inside these tubes, so the water cannot cool them. The steel is at ${boiler.steelC} °C, and its limit is ${boiler.limitC}. The steam is fine, so the gauge still says ${boiler.bar} bar.`;
  return (
    <section aria-labelledby="gibbs-title" className="px-section">
      <div ref={ref} data-play={play} className="mx-auto grid w-full max-w-[1320px] items-center gap-8 px-5 sm:px-8 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-5">
          <p className="px-kicker px-in">Gibbs</p>
          <h2 id="gibbs-title" className="px-h2 px-in" style={after(60)}>
            Ask out loud. <span className="italic" style={{ color: C.accentPrimary }}>He shows you.</span>
          </h2>
          <figure key={run} className="mt-7">
            <div className="px-in flex justify-end" style={after(300)}>
              <p className="rounded-[16px] rounded-br-[6px] px-4 py-2.5 text-[15px]" style={{ backgroundColor: C.chipBg, color: C.textPrimary }}>
                The gauge looks perfect. So what is wrong?
              </p>
            </div>
            <div className="mt-4 flex items-start gap-3">
              <span className="px-in flex h-8 w-8 shrink-0 items-center justify-center rounded-full border" style={{ ...after(900), borderColor: C.chipBorder, color: C.accentPrimary }}>
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <p className="pt-1 text-[15.5px] leading-relaxed" style={{ color: C.textSecondary }}>
                <Spoken text={answer} from={1700} />
              </p>
            </div>
            <figcaption className="mt-4 flex items-center gap-3 pl-11 text-[12.5px]" style={{ color: C.textMuted }}>
              An example, with numbers from the boiler lab.
              <button
                type="button"
                onClick={() => {
                  setLit(false);
                  setRun((n) => n + 1);
                }}
                className="focus-ring inline-flex items-center gap-1 rounded underline-offset-4 hover:underline"
                style={{ color: C.textSecondary }}
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" /> Again
              </button>
            </figcaption>
          </figure>
        </div>
        <div className="px-in lg:col-span-7" style={after(120)}>
          <Shots shots={GIBBS_SHOTS} shown={lit ? 'boiler-tubes' : 'boiler-whole'} load={load}>
            <div className="px-tags absolute inset-x-4 bottom-4 flex flex-wrap gap-2" data-on={lit}>
              <span className="px-tag">
                Gauge <strong>{boiler.bar} bar</strong>
              </span>
              <span className="px-tag" style={after(180)}>
                Tube steel <strong style={{ color: C.statusError }}>{boiler.steelC} °C</strong>
              </span>
            </div>
          </Shots>
        </div>
      </div>
    </section>
  );
}

const W = 560;
const H = 300;
const PAD = { l: 44, r: 14, t: 16, b: 34 };

export function PhysicsSection({ pump, methods }: { pump: Showcase['pump']; methods: readonly string[] }) {
  const { ref, play } = usePlay();
  const last = pump.points.length - 1;
  const [i, setI] = useState(last);
  const touched = useRef(false);
  // Shows what the slider does by moving it once, unless they got there first.
  useEffect(() => {
    if (play !== 'on') return;
    let raf = 0;
    const t0 = performance.now() + 700;
    const step = (now: number) => {
      if (touched.current) return;
      const k = Math.min(1, Math.max(0, (now - t0) / 1600));
      setI(Math.round(last - 10 * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [last, play]);

  const p = pump.points[i];
  const full = pump.points[last];
  const maxQ = full.curve[full.curve.length - 1][0];
  const maxH = Math.ceil(full.curve[0][1] / 10) * 10;
  const x = (q: number) => PAD.l + (Math.min(q, maxQ) / maxQ) * (W - PAD.l - PAD.r);
  const y = (h: number) => H - PAD.b - (Math.max(0, h) / maxH) * (H - PAD.t - PAD.b);
  const line = (pts: Array<[number, number]>) => pts.filter(([q]) => q <= maxQ).map(([q, h], n) => `${n ? 'L' : 'M'}${x(q).toFixed(1)} ${y(h).toFixed(1)}`).join('');
  const less = (now: number, before: number) => Math.round(100 * (1 - now / before));
  const slower = 100 - p.speedPct;
  return (
    <section aria-labelledby="engineering-title" className="px-section">
      <div ref={ref} data-play={play} className="mx-auto grid w-full max-w-[1320px] items-center gap-8 px-5 sm:px-8 lg:grid-cols-12 lg:gap-12">
        <figure className="px-panel px-in rounded-[22px] p-4 sm:p-6 lg:col-span-7">
          <svg viewBox={`0 0 ${W} ${H}`} className="px-chart block w-full" role="img" aria-label={`At ${p.speedPct} % speed the pump moves ${p.flow} cubic metres an hour and needs ${p.kW} kilowatts.`}>
            {[0, 20, 40, 60].filter((h) => h <= maxH).map((h) => (
              <g key={h}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(h)} y2={y(h)} stroke="var(--glass-border)" strokeWidth="1" />
                <text x={PAD.l - 8} y={y(h) + 4} textAnchor="end" fill="var(--text-muted)">{h}</text>
              </g>
            ))}
            <text x={PAD.l + 6} y={y(maxH) + 16} fill="var(--text-muted)">lift, m</text>
            <text x={W - PAD.r} y={H - 8} textAnchor="end" fill="var(--text-muted)">flow, m³/h</text>
            <path d={line(full.curve)} fill="none" stroke="var(--text-muted)" strokeWidth="1.5" strokeDasharray="3 5" />
            <path d={line(pump.pipe)} fill="none" stroke="var(--viz-1)" strokeWidth="2.5" />
            <path d={line(p.curve)} fill="none" stroke="var(--accent-primary)" strokeWidth="3" strokeLinecap="round" />
            <circle cx={x(p.flow)} cy={y(p.head)} r="11" fill="var(--accent-primary)" opacity="0.22" />
            <circle cx={x(p.flow)} cy={y(p.head)} r="5.5" fill="var(--accent-primary)" />
          </svg>
          <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px]" style={{ color: C.textSecondary }}>
            <span className="inline-flex items-center gap-2"><span className="h-[3px] w-4 rounded" style={{ backgroundColor: C.accentPrimary }} aria-hidden="true" />What the pump can push</span>
            <span className="inline-flex items-center gap-2"><span className="h-[3px] w-4 rounded" style={{ backgroundColor: 'var(--viz-1)' }} aria-hidden="true" />What the pipe asks for</span>
          </figcaption>
        </figure>
        <div className="lg:col-span-5">
          <p className="px-kicker px-in" style={after(80)}>Real physics</p>
          <h2 id="engineering-title" className="px-h2 px-in" style={after(140)}>
            Slow it a little. <span className="italic" style={{ color: C.accentPrimary }}>Save a lot.</span>
          </h2>
          <div className="px-in mt-7" style={after(240)}>
            <div className="flex items-baseline justify-between gap-3 text-[14px]">
              <label htmlFor="cover-speed" className="font-semibold">Pump speed</label>
              <span className="font-mono tabular-nums" style={{ color: C.accentPrimary }}>{p.speedPct} %</span>
            </div>
            <input
              id="cover-speed"
              type="range"
              min={0}
              max={last}
              step={1}
              value={i}
              aria-valuetext={`${p.speedPct} %`}
              onChange={(e) => {
                touched.current = true;
                setI(Number(e.target.value));
              }}
              className="focus-ring mt-2 h-8 w-full cursor-pointer accent-[var(--accent-primary)]"
            />
          </div>
          <dl className="px-in mt-3 grid grid-cols-2 gap-3" style={after(320)}>
            {[
              { name: 'Water moved', value: `${p.flow.toFixed(1)} m³/h`, cut: less(p.flow, full.flow) },
              { name: 'Power it needs', value: `${p.kW.toFixed(1)} kW`, cut: less(p.kW, full.kW) },
            ].map((r) => (
              <div key={r.name} className="border-t pt-3" style={{ borderColor: C.glassBorder }}>
                <dt className="text-[13px]" style={{ color: C.textSecondary }}>{r.name}</dt>
                <dd className="mt-0.5 text-[22px] font-semibold tabular-nums tracking-tight">{r.value}</dd>
                <dd className="text-[13px] tabular-nums" style={{ color: r.cut > 0 ? C.accentPrimary : C.textMuted }}>{r.cut > 0 ? `${r.cut} % less` : 'at full speed'}</dd>
              </div>
            ))}
          </dl>
          <p className="px-in mt-5 text-[14px] leading-relaxed" style={{ ...after(400), color: C.textSecondary }}>
            {slower > 0 ? `${slower} % slower, ${less(p.kW, full.kW)} % less power.` : 'Drag the speed down.'} Nothing here is drawn by hand: it is solved, and every constant names its source.
          </p>
          <Link href="/lab/pump" className="px-in px-btn-secondary focus-ring mt-5 px-5 py-2.5 text-[14px]" style={after(460)}>
            Open the pump
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <p className="text-center font-mono text-[12px] leading-loose lg:col-span-12" style={{ color: C.textMuted }}>
          {methods.join(' · ')}
        </p>
      </div>
    </section>
  );
}
