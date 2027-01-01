/**
 * The phone's frame governor, played against pretend phones: how often each really draws, and how evenly.
 *
 *   bun scripts/validate-frame-pace.ts
 */
import assert from 'node:assert/strict';
import { FramePacer, glideShare, isHalfRate, paceDpr } from '../src/lib/three/framePace';

let passed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

/** Repeatable little unevenness, so no run depends on luck. */
function noise(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * A phone: each drawn frame costs `cost(second, dpr)` ms, and shows at the next refresh after it is done.
 * Returns the level at each second, and the gaps between drawn frames.
 */
function run(seconds: number, cost: (at: number, dpr: number) => number, { hz = 60, weak = false, seed = 7 } = {}) {
  const pacer = new FramePacer();
  const rnd = noise(seed);
  const refresh = 1000 / hz;
  const levels: number[] = [];
  const draws: Array<{ at: number; gap: number }> = [];
  let now = 0;
  let last = 0;
  while (now < seconds * 1000) {
    const draw = !isHalfRate(pacer.level) || now - last >= 1000 / 30 - 4;
    if (draw) {
      draws.push({ at: now / 1000, gap: now - last });
      last = now;
    }
    const work = draw ? cost(now / 1000, paceDpr(pacer.level, weak)) * (0.85 + 0.3 * rnd()) : 2;
    const step = Math.max(1, Math.ceil(work / refresh)) * refresh;
    now += step;
    pacer.push(step / 1000);
    levels[Math.floor(now / 1000)] = pacer.level;
  }
  const between = (a: number, b: number) => draws.filter((d) => d.at >= a && d.at < b);
  return {
    pacer,
    levels,
    fps: (a: number, b: number) => between(a, b).length / (b - a),
    /** Share of frames that did not come at the usual gap. */
    uneven: (a: number, b: number) => {
      const g = between(a, b).map((d) => Math.round(d.gap));
      const usual = [...g].sort((x, y) => x - y)[Math.floor(g.length / 2)];
      return g.filter((x) => Math.abs(x - usual) > 4).length / g.length;
    },
  };
}

console.log('Phone frame governor');
check('a phone that keeps up is left at full sharpness and every refresh', () => {
  const r = run(60, () => 9);
  assert.equal(Math.max(...r.levels.filter((l) => l !== undefined)), 0);
  assert.ok(r.fps(5, 60) > 59);
});
check('six busy seconds do not cost the rest of the visit (the bug of December 2026: stuck at 30)', () => {
  const r = run(50, (at) => (at > 5 && at < 11 ? 26 : 9));
  assert.ok(r.fps(30, 50) > 59, `only ${r.fps(30, 50).toFixed(0)} a second long after the phone was free`);
});
check('a phone short of pixels keeps every refresh by drawing a few less', () => {
  const r = run(240, (_, dpr) => 19 * dpr * dpr);
  assert.equal(r.pacer.level, 1);
  assert.ok(r.fps(10, 24) > 59);
  assert.ok(r.fps(160, 240) > 59, 'it is left in peace after two tries at full sharpness');
});
check('a phone on the edge, one refresh now and two the next, settles on an even 30 without endless tries', () => {
  const r = run(240, () => 17);
  assert.ok(isHalfRate(r.pacer.level));
  assert.ok(r.uneven(150, 240) < 0.02, `${(100 * r.uneven(150, 240)).toFixed(0)} % uneven`);
  let climbs = 0;
  for (let i = 1; i < r.levels.length; i++) if ((r.levels[i] ?? 0) < (r.levels[i - 1] ?? 0)) climbs += 1;
  assert.ok(climbs <= 3, `${climbs} tries`);
});
check('a phone that looks fine at 30 but always fails at 60 is tried a few times, then left in peace', () => {
  // The graphics chip is the slow part: the page's own clock runs clean at half rate, and only full rate shows it.
  const pacer = new FramePacer();
  const rnd = noise(3);
  const changes: number[] = [];
  let now = 0;
  while (now < 600) {
    const step = isHalfRate(pacer.level) ? 1 / 60 : rnd() < 0.45 ? 2 / 60 : 1 / 60;
    now += step;
    if (pacer.push(step)) changes.push(now);
  }
  assert.ok(isHalfRate(pacer.level));
  assert.ok(changes.length <= 9, `${changes.length} changes`);
  assert.ok(changes.at(-1)! < 200, `still changing after ${changes.at(-1)!.toFixed(0)} s`);
});
check('uneven frames last no longer than a few seconds', () => {
  const r = run(30, () => 17);
  assert.ok(r.uneven(9, 14) < 0.05, `${(100 * r.uneven(9, 14)).toFixed(0)} % uneven`);
});
check('a slow phone that is already even, every frame two refreshes, is left alone', () => {
  const r = run(60, () => 22);
  assert.ok(r.uneven(10, 60) < 0.02);
  assert.ok(r.fps(10, 60) > 29);
});
check('a very slow phone still ends on the even step with the fewest pixels', () => {
  const r = run(60, () => 45);
  assert.equal(r.pacer.level, 3);
});
check('a battery saver that holds the phone at 30 never costs more than the first step, even with a few hiccups', () => {
  assert.ok(run(60, () => 6, { hz: 30 }).pacer.level <= 1);
  const pacer = new FramePacer();
  const rnd = noise(11);
  for (let i = 0; i < 3000; i++) pacer.push(rnd() < 0.12 ? 2 / 30 : 1 / 30);
  assert.ok(pacer.level <= 1, `step ${pacer.level}`);
});
check('full sharpness comes back too', () => {
  const r = run(90, (at) => (at > 5 && at < 9 ? 19 : 9));
  assert.equal(r.pacer.level, 0);
});
check('a timed move never runs backwards, whatever clock the first frame carries', () => {
  assert.equal(glideShare(995, 1000, 680), 0);
  assert.equal(glideShare(1340, 1000, 680), 0.5);
  assert.equal(glideShare(9000, 1000, 680), 1);
});
check('fast screens (90 and 120 a second) are not mistaken for slow phones', () => {
  for (const hz of [90, 120]) assert.equal(run(40, () => 7, { hz }).pacer.level, 0);
});
check('loading and a hidden page say nothing about speed', () => {
  const p = new FramePacer();
  for (let i = 0; i < 40; i++) p.push(0.07);
  assert.equal(p.level, 0);
  for (let i = 0; i < 6; i++) p.push(5);
  assert.equal(p.level, 0);
});
check('sharpness only ever goes down with the level', () => {
  for (const weak of [false, true]) for (const l of [1, 2, 3] as const) assert.ok(paceDpr(l, weak) <= paceDpr((l - 1) as 0 | 1 | 2, weak));
});
console.log(`\n${passed} frame pace checks passed`);
