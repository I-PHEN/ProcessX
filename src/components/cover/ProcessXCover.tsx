'use client';

import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { ArrowDown, ArrowRight, Box, Mic } from 'lucide-react';
import { ProcessXMark, ProcessXName } from '@/components/brand/ProcessXMark';
import { AccountButton } from '@/components/account/AccountButton';
import { InstallAppButton } from '@/components/app/InstallAppButton';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import { ThemeToggle } from '@/components/ThemeToggle';
import { usePersistentStageReady } from '@/components/three/PersistentStageProvider';
import { LabCard } from '@/components/labs/LabCard';
import { YourPlantCard } from './YourPlantCard';
import { ACCOUNTS_ENABLED } from '@/lib/account/state';
import { liveLabs } from '@/lib/arena/equipmentRegistry';
import {
  type CoverCase,
  type CoverStats,
  HERO_FRAME_QUERIES,
  type HeroFrame,
  STORY_STEPS,
  type StoryStepId,
} from '@/lib/cover/story';
import { C } from '@/lib/design/tokens';
import { getDeviceGraphicsProfile, useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';

/**
 * Resolves once the page has loaded, the browser is idle and the visitor has not scrolled,
 * clicked or typed for a moment, or after a few seconds whatever happens. A visitor who has not
 * touched anything yet is not kept waiting for that moment of quiet.
 */
function waitForCalm(quietMs = 900, maxMs = 6_000): { promise: Promise<void>; cancel: () => void } {
  let cancel = () => {};
  const promise = new Promise<void>((resolve) => {
    let lastInput = -Infinity;
    let timer = 0;
    let maxTimer = 0;
    let idle = 0;
    let finished = false;
    const events = ['wheel', 'scroll', 'pointerdown', 'keydown', 'touchstart'] as const;
    const onInput = () => {
      lastInput = performance.now();
    };
    const cleanup = () => {
      finished = true;
      window.clearTimeout(timer);
      window.clearTimeout(maxTimer);
      if (idle && 'cancelIdleCallback' in window) window.cancelIdleCallback(idle);
      events.forEach((e) => window.removeEventListener(e, onInput, true));
      window.removeEventListener('load', check);
    };
    const done = () => {
      cleanup();
      resolve();
    };
    function check() {
      if (finished || document.readyState !== 'complete') return;
      const now = performance.now();
      const wait = quietMs - (now - lastInput);
      if (wait > 0) {
        timer = window.setTimeout(check, wait);
        return;
      }
      // A short idle wait: long enough to let the first paint and hydration finish, short enough
      // that an untouched page does not sit waiting for a gap the browser may not give.
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(done, { timeout: 250 });
      else done();
    }
    events.forEach((e) => window.addEventListener(e, onInput, { capture: true, passive: true }));
    if (document.readyState === 'complete') timer = window.setTimeout(check, 0);
    else window.addEventListener('load', check);
    maxTimer = window.setTimeout(done, maxMs);
    cancel = () => cleanup();
  });
  return { promise, cancel };
}

const HeroStage = dynamic(() => import('./HeroStage'), { ssr: false, loading: () => null });

const fmt = (n: number, digits = 0) =>
  n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

interface StoryCopy {
  id: Exclude<StoryStepId, 'overview'>;
  tag: string;
  unit: string;
  title: string;
  body: string;
  stat: (s: CoverStats) => string;
}

const STORY_COPY: StoryCopy[] = [
  {
    id: 'r100',
    tag: 'R-100',
    unit: 'Jacketed CSTR',
    title: 'It starts with a reaction.',
    body: 'Propylene oxide meets water in a jacketed reactor.',
    stat: (s) => `${fmt(s.conversionPct, 1)}% conversion at ${fmt(s.reactorTempC, 1)} °C`,
  },
  {
    id: 'e100',
    tag: 'E-100',
    unit: 'Shell & tube exchanger',
    title: 'The heat has to go somewhere.',
    body: '128 tubes of cooling water pull the heat back out.',
    stat: (s) => `${fmt(s.dutyKW)} kW removed · leaves at ${fmt(s.coolerOutC, 1)} °C`,
  },
  {
    id: 'v102',
    tag: 'V-102',
    unit: 'Vacuum flash drum',
    title: 'Under vacuum, the leftovers boil off.',
    body: 'At a sixth of an atmosphere the unreacted PO flashes away before the column.',
    stat: (s) => `${fmt(s.poFlashedPct)}% of the PO flashed at ${fmt(s.flashBar, 2)} bar`,
  },
  {
    id: 't101',
    tag: 'T-101',
    unit: 'Distillation column',
    title: 'Then the column pulls it apart.',
    body: 'Trays split out the glycol. Push too hard and they flood.',
    stat: (s) => `${fmt(s.pgKgH)} kg/h of glycol · trays at ${fmt(s.floodPct)}% of flooding`,
  },
];

// The methods behind the numbers, shown as chips rather than paragraphs.
const METHODS = [
  'Peng–Robinson EOS',
  'McCabe–Thiele',
  'Fair flooding',
  'Bell–Delaware',
  'Gnielinski',
  'ε–NTU',
  'Van Heerden',
  'RK4 + PID',
  'API 520 relief',
  'Rachford–Rice',
  'Souders–Brown',
];


const SEVERITY_COLOR: Record<CoverCase['severity'], string> = {
  critical: C.statusError,
  high: C.statusWarning,
  moderate: C.statusRunning,
};

/**
 * Pre-rendered frames of the live stage. They are CSS backgrounds so only the
 * frame for the current theme and screen shape is downloaded (see globals.css).
 * The opening frame is always present; the rest are armed after page load.
 */
function Poster({
  step,
  active,
  armed,
  children,
}: {
  step: StoryStepId;
  active: boolean;
  armed: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={`px-poster absolute inset-0 transition-opacity duration-500 ease-out ${
        armed ? `px-poster-${step}` : ''
      } ${active ? 'opacity-100' : 'opacity-0'}`}
    >
      {children}
    </div>
  );
}

/**
 * A short looping video of one chapter's shot (scripts/capture-hero-video.mjs), recorded from the
 * live stage with that chapter's camera. It plays over the chapter's poster until the live 3D is
 * ready, so a visitor who scrolls straight away sees the plant moving in every chapter from the
 * first second; the live 3D then fades in over near-identical frames. The opening chapter's video
 * loads at once; a later chapter's only once the visitor is on it or the one before, and none
 * after the live 3D has taken over. It appears once its first frame is ready (the poster
 * underneath is the same picture), and is skipped for reduced motion, data saver and browsers
 * that cannot play WebM VP9 (they keep the poster).
 */
function StoryVideo({
  step,
  frame,
  enabled,
  near,
  playing,
}: {
  step: StoryStepId;
  frame: HeroFrame;
  enabled: boolean;
  /** The visitor is on this chapter or the one before it. */
  near: boolean;
  playing: boolean;
}) {
  const { resolvedTheme } = useTheme();
  const [allowed, setAllowed] = useState(false);
  const [playingSrc, setPlayingSrc] = useState<string | null>(null);
  // Once wanted, kept: scrolling back up should not fetch the video again.
  const [wanted, setWanted] = useState(near);
  if (near && !wanted) setWanted(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Decode only while this chapter is on screen: a phone keeps paying for a looping video under a
  // hidden poster for the whole tour otherwise.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (playing) void v.play().catch(() => {});
    else v.pause();
  }, [playing, allowed, enabled, wanted]);
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    const canPlay = document.createElement('video').canPlayType('video/webm; codecs="vp9"') !== '';
    // Deferred a frame so the poster and headline paint first.
    const raf = window.requestAnimationFrame(() => setAllowed(!reduce && !saveData && canPlay));
    return () => window.cancelAnimationFrame(raf);
  }, []);
  if (!allowed || !enabled || !wanted || !resolvedTheme) return null;
  const theme = resolvedTheme === 'light' ? 'light' : 'dark';
  const suffix = frame === 'portrait' ? '-portrait' : frame === 'narrow' ? '-narrow' : '';
  const src = `/hero/plant-${step}-${theme}${suffix}.webm`;
  return (
    <video
      ref={videoRef}
      key={src}
      src={src}
      muted
      loop
      playsInline
      autoPlay={playing}
      preload="auto"
      aria-hidden="true"
      onPlaying={() => setPlayingSrc(src)}
      className={`px-poster-video absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
        playingSrc === src ? 'opacity-100' : 'opacity-0'
      }`}
    />
  );
}

/**
 * Scroll position at which a story card is "on": its centre on the centre line of the screen,
 * or on phones and tablets (copy at the bottom) its bottom edge just above the bottom of the
 * screen. Measured from layout offsets so the cards' reveal animation can't shift it.
 * scripts/capture-hero-posters.mjs uses the same rule.
 */
function storyAnchorScrollY(card: HTMLElement): number {
  let top = 0;
  for (let el: HTMLElement | null = card; el; el = el.offsetParent as HTMLElement | null) top += el.offsetTop;
  const vh = window.innerHeight;
  if (window.innerWidth < 1024) return top + card.offsetHeight - vh * 0.94;
  return top + card.offsetHeight / 2 - vh / 2;
}

export function ProcessXCover({ stats, cases }: { stats: CoverStats; cases: CoverCase[] }) {
  const persistentReady = usePersistentStageReady();
  const { isMobile, isConstrained } = useDeviceGraphicsProfile();

  const [step, setStep] = useState<StoryStepId>('overview');
  const [focusNonce, setFocusNonce] = useState(0);
  const [desktopIdleReady, setDesktopIdleReady] = useState(false);
  const [userRequested3d, setUserRequested3d] = useState(false);
  const [stageReady, setStageReady] = useState(false);
  const [storyInView, setStoryInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  const [hideHud, setHideHud] = useState(false);
  const [frame, setFrame] = useState<HeroFrame>('wide');
  const [postersArmed, setPostersArmed] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const storyRef = useRef<HTMLElement>(null);
  const stepRefs = useRef<Partial<Record<StoryStepId, HTMLElement | null>>>({});
  const cardRefs = useRef<Partial<Record<StoryStepId, HTMLElement | null>>>({});
  // 0 = overview … 3 = T-101; the camera follows this as the story scrolls.
  const progressRef = useRef<number | null>(null);

  // ?hud=0 (poster capture) always mounts the live stage, whatever the screen size.
  const mountStage = persistentReady || (!isMobile && desktopIdleReady) || userRequested3d || hideHud;
  const showLive = mountStage && stageReady;
  // The opening video stops once the live stage has fully faded in over it.
  const [liveSettled, setLiveSettled] = useState(false);
  useEffect(() => {
    if (!showLive) return;
    const t = window.setTimeout(() => setLiveSettled(true), 600);
    return () => window.clearTimeout(t);
  }, [showLive]);

  // Desktop: the three.js bundles start downloading as soon as the page has hydrated
  // (in parallel, not one after another), but the live stage only starts once the
  // page is idle and the visitor has paused for a moment. Building the plant and
  // compiling its shaders is the heaviest work on the page; doing it while someone
  // is scrolling or clicking is what makes a fresh open feel laggy. The
  // pixel-matched poster covers the wait, so nothing looks different.
  useEffect(() => {
    const hud = window.requestAnimationFrame(() => {
      if (new URLSearchParams(window.location.search).get('hud') === '0') setHideHud(true);
    });
    // Read the device directly: during hydration `isMobile` still holds the
    // server value, and phones should not start downloading three.js.
    if (isMobile || persistentReady || getDeviceGraphicsProfile().isMobile) {
      return () => window.cancelAnimationFrame(hud);
    }

    let cancelled = false;
    const dark = document.documentElement.classList.contains('dark');
    // Fetch every chunk the stage needs at once. Left to itself the browser
    // would discover them one by one (HeroStage, then ModelStage, then pbr).
    const chunks = Promise.all([import('./HeroStage'), import('@/components/three/ModelStage'), import('@/lib/three/pbr')]);
    // Draw the procedural textures (in small steps) while waiting for a calm moment, not after it.
    const textures = chunks.then(([, , pbr]) => pbr.prewarmIndustrialTextures(dark));
    const calm = waitForCalm();
    void Promise.all([textures, calm.promise])
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) startTransition(() => setDesktopIdleReady(true));
      });

    return () => {
      cancelled = true;
      calm.cancel();
      window.cancelAnimationFrame(hud);
    };
  }, [isMobile, persistentReady]);

  // Framing follows the layout: below lg the copy sits at the bottom of the
  // screen, and squarer landscape screens give the copy more of the width.
  useEffect(() => {
    const portraitMq = window.matchMedia(HERO_FRAME_QUERIES.portrait);
    const narrowMq = window.matchMedia(HERO_FRAME_QUERIES.narrow);
    const sync = () => {
      setFrame(portraitMq.matches ? 'portrait' : narrowMq.matches ? 'narrow' : 'wide');
      setFocusNonce((n) => n + 1);
    };
    sync();
    portraitMq.addEventListener('change', sync);
    narrowMq.addEventListener('change', sync);

    // Later story frames only matter once the opening frame is on screen.
    const arm = () => setPostersArmed(true);
    let armTimer: number | null = null;
    const onLoad = () => {
      armTimer = window.setTimeout(arm, 300);
    };
    if (document.readyState === 'complete') onLoad();
    else window.addEventListener('load', onLoad, { once: true });

    return () => {
      portraitMq.removeEventListener('change', sync);
      narrowMq.removeEventListener('change', sync);
      window.removeEventListener('load', onLoad);
      if (armTimer !== null) window.clearTimeout(armTimer);
    };
  }, []);

  // How far the story has scrolled drives the camera continuously: each card's centre on the
  // centre of the screen is one whole step, and the camera glides between them in step with
  // the scroll. The nearest card names the step (rail, posters, highlighted unit).
  useEffect(() => {
    let raf: number | null = null;
    const anchors = (): number[] => {
      const ys = [0];
      for (const id of STORY_STEPS.slice(1)) {
        const el = cardRefs.current[id];
        if (!el) return ys;
        ys.push(Math.max(ys[ys.length - 1] + 1, storyAnchorScrollY(el)));
      }
      return ys;
    };
    const update = () => {
      raf = null;
      const ys = anchors();
      const y = window.scrollY;
      let p = 0;
      if (y >= ys[ys.length - 1]) p = ys.length - 1;
      else {
        for (let i = 0; i < ys.length - 1; i++) {
          if (y < ys[i + 1]) {
            p = i + Math.max(0, (y - ys[i]) / (ys[i + 1] - ys[i]));
            break;
          }
        }
      }
      progressRef.current = p;
      const id = STORY_STEPS[Math.min(STORY_STEPS.length - 1, Math.round(p))];
      setStep((prev) => (prev === id ? prev : id));
    };
    const schedule = () => {
      if (raf === null) raf = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (raf !== null) window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  // Pause rendering when the story is off-screen or the tab is hidden.
  useEffect(() => {
    const el = storyRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(([e]) => e && setStoryInView(e.isIntersecting), {
      threshold: 0,
    });
    obs.observe(el);
    const onVis = () => setTabVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      obs.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const onStageReady = useCallback(() => setStageReady(true), []);

  const scrollToStep = (id: StoryStepId) => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = reduced ? 'auto' : 'smooth';
    if (id === 'overview') {
      window.scrollTo({ top: 0, behavior });
      return;
    }
    const card = cardRefs.current[id];
    if (card) window.scrollTo({ top: storyAnchorScrollY(card), behavior });
  };

  // The home page features the labs open to everyone; the rest are one click away on /labs.
  const allLabs = liveLabs();
  const featuredLabs = allLabs.filter((l) => l.access === 'free');
  const moreLabs = allLabs.filter((l) => l.access !== 'free');

  return (
    <div className="relative min-h-dvh" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <a
        href="#main"
        className="focus-ring sr-only z-50 rounded-full px-4 py-2 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        style={{ backgroundColor: C.ctaBg, color: C.ctaText }}
      >
        Skip to content
      </a>

      {/* Header */}
      <header
        className={`fixed inset-x-0 top-0 z-40 border-b transition-[background-color,border-color,backdrop-filter] duration-300 ${
          hideHud ? 'hidden' : ''
        } ${scrolled ? 'px-header-scrolled' : 'border-transparent'}`}
      >
        <div className="mx-auto flex w-full max-w-[1320px] items-center justify-between px-5 py-3.5 sm:px-8">
          <Link href="/" className="focus-ring flex items-center gap-2.5 rounded-lg" aria-label="ProcessX home">
            <ProcessXMark size={28} />
            <span className="font-display text-[1.55rem] font-medium leading-none tracking-tight">
              <ProcessXName />
            </span>
          </Link>
          <nav className="flex items-center gap-1.5 sm:gap-2" aria-label="Primary">
            <a href="#labs" className="px-nav-link focus-ring hidden sm:inline-flex">
              Labs
            </a>
            <Link href="/plant" className="px-nav-link focus-ring hidden sm:inline-flex">
              Plant
            </Link>
            <InstallAppButton />
            <ThemeToggle />
            <AccountButton />
            <Link href="/plant" className="px-btn-primary focus-ring ml-1 hidden px-4 py-2 text-[13px] lg:inline-flex">
              Enter the lab
            </Link>
          </nav>
        </div>
      </header>

      <main id="main">
        {/* Story: one pinned stage, copy scrolls past it */}
        <section ref={storyRef} id="journey" aria-label="A tour of the connected plant" className="relative">
          <div className="sticky top-0 h-[100svh] w-full overflow-hidden" aria-hidden="true">
            <div className="absolute inset-0 bg-[#B7C4D4] dark:bg-[#0E131B]" />
            {/* The pictures and videos are shot from the live cameras, so a short cross-fade is enough. */}
            <div className={`absolute inset-0 transition-opacity duration-[400ms] ease-out ${showLive ? 'opacity-0' : 'opacity-100'}`}>
              {STORY_STEPS.map((id) => (
                <Poster key={id} step={id} active={step === id} armed={id === 'overview' || postersArmed}>
                  <StoryVideo
                    step={id}
                    frame={frame}
                    enabled={!liveSettled && !hideHud}
                    near={
                      // The chapter on screen, and once the visitor has started scrolling the next
                      // one too, so it is ready when they get there. Sitting still loads nothing more.
                      id === step || (scrolled && STORY_STEPS.indexOf(id) === STORY_STEPS.indexOf(step) + 1)
                    }
                    playing={step === id && storyInView && tabVisible}
                  />
                </Poster>
              ))}
            </div>
            <div className="absolute inset-0">
              {mountStage && (
                <HeroStage
                  step={step}
                  focusNonce={focusNonce}
                  frame={frame}
                  paused={!storyInView || !tabVisible}
                  lowPower={isConstrained}
                  onReady={onStageReady}
                  progressRef={progressRef}
                />
              )}
            </div>
            {!hideHud && <div className="px-stage-scrim pointer-events-none absolute inset-0" />}
          </div>

          <div className={`relative z-10 -mt-[100svh] ${hideHud ? 'invisible' : ''}`}>
            {/* 1 · First screen */}
            <div
              ref={(el) => {
                stepRefs.current.overview = el;
              }}
              data-step="overview"
              className="pointer-events-none relative mx-auto flex min-h-[100svh] w-full max-w-[1320px] items-end px-5 pb-16 pt-28 sm:px-8 lg:items-center lg:pb-0"
            >
              {/* Phones and tablets get the frame first; the live stage is one tap away. */}
              {isMobile && !mountStage && (
                <button
                  type="button"
                  onClick={() => setUserRequested3d(true)}
                  className="px-btn-secondary focus-ring pointer-events-auto absolute right-5 top-[4.75rem] px-3.5 py-1.5 text-[12.5px] sm:right-8"
                >
                  <Box className="h-3.5 w-3.5" aria-hidden="true" />
                  Load live 3D
                </button>
              )}
              <div className="pointer-events-auto max-w-[560px]">
                <p className="px-rise font-mono text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: C.textMuted }}>
                  Interactive 3D chemical engineering lab
                </p>
                <h1 className="px-rise px-delay-1 font-display mt-4 text-[3.1rem] font-medium leading-[0.98] tracking-[-0.03em] sm:text-[4.4rem] xl:text-[5.2rem]">
                  See inside
                  <br />
                  <span className="italic" style={{ color: C.accentPrimary }}>
                    the plant.
                  </span>
                </h1>
                <p className="px-rise px-delay-2 mt-6 max-w-[440px] text-[16.5px] leading-relaxed sm:text-[17.5px]" style={{ color: C.textSecondary }}>
                  Cut open real equipment, run real physics and break it on purpose, with{' '}
                  <span style={{ color: C.textPrimary }}>Gibbs</span>, your AI tutor, beside you.
                </p>
                <div className="px-rise px-delay-3 mt-8 flex flex-wrap items-center gap-3">
                  <Link href="/plant" className="px-btn-primary focus-ring px-6 py-3 text-[15px]">
                    Enter the lab
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <a
                    href="#step-r100"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToStep('r100');
                    }}
                    className="px-btn-secondary focus-ring px-5 py-3 text-[15px]"
                  >
                    Watch the plant run
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </a>
                </div>
                <YourPlantCard />
                <p className="px-rise px-delay-4 mt-7 text-[13px]" style={{ color: C.textMuted }}>
                  Peng–Robinson · Bell–Delaware · Van Heerden
                </p>
              </div>
            </div>

            {/* 2–4 · The journey through the plant. Each card sits a fixed gap below the last
                (17% of the screen on phones, 28% on desktop) so the story reads as one run;
                T-101 keeps enough space below it that the stage still fills the screen when its card
                is centred. */}
            {STORY_COPY.map((s, i) => (
              <div
                key={s.id}
                id={`step-${s.id}`}
                ref={(el) => {
                  stepRefs.current[s.id] = el;
                }}
                data-step={s.id}
                className={`pointer-events-none mx-auto flex w-full max-w-[1320px] items-end px-5 pb-10 pt-[17svh] sm:px-8 lg:items-center ${
                  s.id === 'r100' ? 'lg:pt-[4svh]' : 'lg:pt-[28svh]'
                } ${s.id === 't101' ? 'lg:pb-[40svh]' : 'lg:pb-0'}`}
              >
                <article
                  ref={(el) => {
                    cardRefs.current[s.id] = el;
                  }}
                  className="px-story-card px-reveal pointer-events-auto w-full max-w-[440px] rounded-[22px] p-6 sm:p-7"
                >
                  <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.14em]">
                    <span style={{ color: C.accentPrimary }}>{s.tag}</span>
                    <span style={{ color: C.textMuted }}>·</span>
                    <span className="uppercase" style={{ color: C.textMuted }}>
                      {s.unit}
                    </span>
                    <span className="ml-auto" style={{ color: C.textMuted }}>
                      {i + 1}/{STORY_COPY.length}
                    </span>
                  </div>
                  <h2 className="font-display mt-3 text-[2rem] font-medium leading-[1.08] tracking-[-0.02em] sm:text-[2.35rem]">
                    {s.title}
                  </h2>
                  <p className="mt-3 text-[15.5px] leading-relaxed" style={{ color: C.textSecondary }}>
                    {s.body}
                  </p>
                  <div className="mt-5 flex items-center gap-2 border-t pt-4 text-[13.5px]" style={{ borderColor: C.glassBorder }}>
                    <span className="bd-pulse h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: C.statusSuccess }} aria-hidden="true" />
                    <span className="font-mono" style={{ color: C.textPrimary }}>
                      {s.stat(stats)}
                    </span>
                  </div>
                  {s.id === 't101' && (
                    <Link href="/plant" className="px-btn-primary focus-ring mt-6 px-5 py-2.5 text-[14px]">
                      Run the plant yourself
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}
                </article>
              </div>
            ))}
          </div>

          {/* Step rail */}
          {!hideHud && (
            <nav
              aria-label="Story steps"
              className="pointer-events-none absolute inset-y-0 right-5 z-20 hidden lg:block xl:right-8"
            >
              <div className="pointer-events-auto sticky top-1/2 flex -translate-y-1/2 flex-col items-end gap-3">
                {STORY_STEPS.map((id) => {
                  const label = id === 'overview' ? 'Plant' : STORY_COPY.find((s) => s.id === id)?.tag;
                  const active = step === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => scrollToStep(id)}
                      className="focus-ring group flex items-center gap-2.5 rounded-full py-1 pl-2"
                      aria-current={active ? 'step' : undefined}
                    >
                      <span
                        className="font-mono text-[11px] font-semibold tracking-[0.12em] transition-opacity duration-200"
                        style={{ color: active ? C.textPrimary : C.textMuted, opacity: active ? 1 : 0.7 }}
                      >
                        {label}
                      </span>
                      <span
                        className="h-2 rounded-full transition-[width,background-color] duration-300 ease-out"
                        style={{
                          width: active ? 22 : 8,
                          backgroundColor: active ? C.accentPrimary : C.glassBorder,
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            </nav>
          )}
        </section>

        {/* 5 · Break it on purpose */}
        <section aria-labelledby="autopsy-title" className="px-section">
          <div className="mx-auto grid w-full max-w-[1320px] items-center gap-10 px-5 sm:px-8 lg:grid-cols-12">
            <div className="px-reveal lg:col-span-5">
              <p className="px-kicker">Autopsy mode</p>
              <h2 id="autopsy-title" className="px-h2">
                Break it <span className="italic" style={{ color: C.accentPrimary }}>on purpose.</span>
              </h2>
              <p className="px-lead">Find the hidden fault before the plant trips.</p>
              <Link href="/plant" className="px-btn-secondary focus-ring mt-7 px-5 py-2.5 text-[14px]">
                Try an autopsy
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <ul className="grid gap-2.5 lg:col-span-7">
              {cases.map((c) => (
                <li key={c.id} className="px-panel px-reveal flex items-center gap-4 rounded-[16px] px-5 py-4">
                  <span
                    className="bd-pulse h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: SEVERITY_COLOR[c.severity], boxShadow: `0 0 12px ${SEVERITY_COLOR[c.severity]}` }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 text-[15px] font-semibold leading-snug">{c.title}</span>
                  <span className="shrink-0 font-mono text-[11px] font-semibold tracking-[0.12em]" style={{ color: C.textMuted }}>
                    {c.caseNumber}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 6 · Meet Gibbs */}
        <section aria-labelledby="gibbs-title" className="px-section">
          <div className="mx-auto grid w-full max-w-[1320px] items-center gap-10 px-5 sm:px-8 lg:grid-cols-12">
            <div className="px-reveal lg:order-2 lg:col-span-5 lg:col-start-8">
              <p className="px-kicker">Gibbs</p>
              <h2 id="gibbs-title" className="px-h2">
                A tutor that can <span className="italic" style={{ color: C.accentPrimary }}>see the plant.</span>
              </h2>
              <p className="px-lead">Ask out loud. Gibbs reads the live plant and points the camera at the answer.</p>
            </div>
            <figure className="px-panel px-reveal rounded-[22px] p-5 sm:p-6 lg:order-1 lg:col-span-6">
              <div className="flex justify-end">
                <p className="rounded-[16px] rounded-br-[6px] px-4 py-2.5 text-[15px]" style={{ backgroundColor: C.chipBg, color: C.textPrimary }}>
                  Why is T-101 flooding?
                </p>
              </div>
              <div className="mt-4 flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border" style={{ borderColor: C.chipBorder, color: C.accentPrimary }}>
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <p className="pt-1 text-[15px] leading-relaxed" style={{ color: C.textSecondary }}>
                  E-100 is fouled, so S-3 reaches the column hotter and loads the trays past{' '}
                  <span className="font-mono" style={{ color: C.textPrimary }}>93%</span> of flooding. Clean the exchanger.
                </p>
              </div>
              <figcaption className="sr-only">Example exchange based on autopsy case P-01.</figcaption>
            </figure>
          </div>
        </section>

        {/* 7 · Built on real engineering */}
        <section aria-labelledby="engineering-title" className="px-section">
          <div className="px-reveal mx-auto w-full max-w-[1320px] px-5 text-center sm:px-8">
            <p className="px-kicker">Under the hood</p>
            <h2 id="engineering-title" className="px-h2">
              Built on real <span className="italic" style={{ color: C.accentPrimary }}>engineering.</span>
            </h2>
            <p className="px-lead mx-auto">Every number is solved live, and every constant cites its source.</p>
            <ul className="mx-auto mt-8 flex max-w-[860px] flex-wrap justify-center gap-2" aria-label="Methods used">
              {METHODS.map((m) => (
                <li key={m} className="px-chip font-mono text-[12.5px]">
                  {m}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 8 · Labs */}
        <section id="labs" aria-labelledby="labs-title" className="px-section scroll-mt-20">
          <div className="mx-auto w-full max-w-[1320px] px-5 sm:px-8">
            <div className="px-reveal">
              <p className="px-kicker">The labs</p>
              <h2 id="labs-title" className="px-h2">
                Pick a unit. <span className="italic" style={{ color: C.accentPrimary }}>Open it up.</span>
              </h2>
            </div>
            <div className="mt-8 grid gap-3 md:grid-cols-3">
              <Link
                href="/plant"
                className="px-lab-card focus-ring px-reveal group relative aspect-[4/3] overflow-hidden rounded-[22px] md:col-span-3 md:aspect-[21/8]"
              >
                <span
                  className={`px-card-art absolute inset-0 ${postersArmed ? 'px-poster-overview' : ''}`}
                  aria-hidden="true"
                />
                <span className="px-card-shade absolute inset-0" aria-hidden="true" />
                <span className="relative mt-auto flex flex-wrap items-end justify-between gap-3 p-5 sm:p-7">
                  <span>
                    <span className="px-chip px-chip-live font-mono text-[11px]">Connected plant · live</span>
                    <span className="font-display mt-3 block text-[1.9rem] font-medium leading-tight sm:text-[2.4rem]">
                      Propylene glycol train
                    </span>
                  </span>
                  <span className="px-btn-primary px-5 py-2.5 text-[14px]">
                    Open the plant <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                </span>
              </Link>
              {featuredLabs.map((lab) => (
                <LabCard key={lab.id} lab={lab} armed={postersArmed} />
              ))}
              <Link
                href="/labs"
                className="px-lab-card focus-ring px-reveal group flex min-w-0 flex-row items-center justify-between gap-4 rounded-[22px] px-5 py-4 md:col-span-3"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex -space-x-3" aria-hidden="true">
                    {moreLabs.map((lab) => (
                      <span
                        key={lab.id}
                        className={`px-card-art px-lab-art h-11 w-14 rounded-xl border-2 ${postersArmed ? `px-lab-art-${lab.slug}` : ''}`}
                        style={{ borderColor: C.bgBase }}
                      />
                    ))}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">See all {allLabs.length} labs</span>
                    <span className="block truncate text-[13px]" style={{ color: C.textSecondary }}>
                      {moreLabs.map((l) => `${l.tag} ${l.shortTitle}`).join(' · ')}
                      {ACCOUNTS_ENABLED ? ' · free with sign-in' : ''}
                    </span>
                  </span>
                </span>
                <span className="px-icon-btn h-10 w-10 shrink-0" style={{ color: C.textPrimary }}>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t" style={{ borderColor: C.glassBorder }}>
        <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-2.5">
            <ProcessXMark size={24} />
            <span className="font-display text-xl font-medium">
              <ProcessXName />
            </span>
            <span className="ml-2 text-[13px]" style={{ color: C.textMuted }}>
              See inside the plant.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]" style={{ color: C.textSecondary }}>
            <Link href="/labs" className="focus-ring rounded hover:underline">
              All labs
            </Link>
            <Link href="/plant" className="focus-ring rounded hover:underline">
              Connected plant
            </Link>
            <button type="button" onClick={() => setFeedbackOpen(true)} className="focus-ring rounded hover:underline">
              Send feedback
            </button>
          </div>
        </div>
      </footer>

      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} equipmentTag="Cover" />
    </div>
  );
}
