/**
 * How hard a phone's stage works. A phone that misses screen refreshes shows a frame now after one refresh, now after
 * three, and people call that choppy even at 45 frames a second. So the stage gives something up as soon as frames come
 * unevenly, a few pixels first and the frame rate last, and it takes it back when the phone is free again: a busy moment
 * must never cost a student the rest of the visit. Pure numbers, no React and no 3D.
 */

/** 0: every refresh, full sharpness. 1: every refresh, fewer pixels. 2: an even 30 a second. 3: the same, fewest pixels. */
export type PaceLevel = 0 | 1 | 2 | 3;

export const isHalfRate = (level: PaceLevel) => level >= 2;

/** Drawn pixels for each pixel of the page. */
export function paceDpr(level: PaceLevel, weakPhone: boolean): number {
  return (weakPhone ? [0.82, 0.72, 0.72, 0.62] : [1, 0.85, 0.85, 0.72])[level];
}

/** A frame that took longer than this missed a 60 Hz refresh. */
const MISSED_S = 0.021;
/** Even at half rate this one was late. */
const LATE_AT_HALF_S = 0.04;
/** The first seconds belong to loading. */
const SETTLE_S = 3;
const WINDOW_S = 1;
/** Share of late frames that makes a second a bad one: giving up a few pixels is cheap, giving up the frame rate is not. */
const BAD_SHARE = [0.12, 0.2, 0.25, 0.25];
const BAD_WINDOWS = 2;
/** No refresh missed worth speaking of: there is room to try more. */
const CLEAN_SHARE = 0.06;
/** How long it must run clean before each new try at every refresh, and at full sharpness. After the last one it is left in peace. */
const TRY_RATE_AFTER_S = [6, 20, 60];
const TRY_SHARP_AFTER_S = [25, 90];
/** A try that has held this long has worked. */
const HELD_S = 12;

export class FramePacer {
  level: PaceLevel = 0;
  private age = 0;
  private time = 0;
  private frames = 0;
  private missed = 0;
  private late = 0;
  private even = 0;
  private bad = 0;
  private clean = 0;
  private rateTries = 0;
  private sharpTries = 0;
  /** Seconds since the last climb, while it is still being judged; null when nothing is being tried. */
  private trying: number | null = null;

  /** One refresh, `delta` seconds after the last. True when the level has just changed. */
  push(delta: number): boolean {
    // The page was hidden or the phone was turned off: that says nothing about its speed.
    if (delta > 1) {
      this.clearWindow();
      return false;
    }
    this.age += delta;
    if (this.age < SETTLE_S) return false;
    this.time += delta;
    this.frames += 1;
    if (delta > MISSED_S) this.missed += 1;
    if (delta > LATE_AT_HALF_S) this.late += 1;
    if (delta > 0.028 && delta < 0.039) this.even += 1;
    if (this.time < WINDOW_S) return false;

    const missed = this.missed / this.frames;
    const late = this.late / this.frames;
    const even = this.even / this.frames;
    const seconds = this.time;
    this.clearWindow();

    if (this.isBad(missed, late, even)) {
      this.clean = 0;
      this.bad += 1;
      if (this.level < 3 && (this.trying !== null || this.bad >= BAD_WINDOWS)) return this.go((this.level + 1) as PaceLevel);
      return false;
    }
    this.bad = 0;
    this.clean = missed <= CLEAN_SHARE ? this.clean + seconds : 0;
    if (this.trying !== null) {
      this.trying += seconds;
      if (this.trying < HELD_S) return false;
      // It held: whatever was wrong is over, so the next trouble gets its own fresh tries.
      this.trying = null;
      this.rateTries = 0;
      if (this.level === 0) this.sharpTries = 0;
    }
    if (this.level >= 2 && this.clean >= (TRY_RATE_AFTER_S[this.rateTries] ?? Infinity)) {
      this.rateTries += 1;
      return this.climb(1);
    }
    if (this.level === 1 && this.clean >= (TRY_SHARP_AFTER_S[this.sharpTries] ?? Infinity)) {
      this.sharpTries += 1;
      return this.climb(0);
    }
    return false;
  }

  private isBad(missed: number, late: number, even: number): boolean {
    // Half rate leaves every other refresh free, so there only a frame that comes later still counts.
    if (this.level >= 2) return late > BAD_SHARE[this.level];
    // A phone saving its battery is held at 30 by its own system. That is even already, and fewer frames would not help.
    if (this.level === 1 && even > 0.75) return false;
    return missed > BAD_SHARE[this.level];
  }

  private climb(level: PaceLevel): true {
    this.go(level);
    this.trying = 0;
    return true;
  }

  private go(level: PaceLevel): true {
    this.level = level;
    this.trying = null;
    this.bad = 0;
    this.clean = 0;
    return true;
  }

  private clearWindow(): void {
    this.time = 0;
    this.frames = 0;
    this.missed = 0;
    this.late = 0;
    this.even = 0;
  }
}

/**
 * How far a timed move is, 0 to 1. A frame's own time can lie before the moment the move was asked for, when the phone was
 * busy in between; without the floor a value would first run backwards, and a solver refuses dirt below nothing.
 */
export function glideShare(now: number, start: number, ms: number): number {
  return Math.min(1, Math.max(0, (now - start) / ms));
}

/** The screen's own clock for this frame. The time a callback happens to run is late by whatever ran before it. */
export function frameTimeMs(): number {
  const at = typeof document === 'undefined' ? null : document.timeline?.currentTime;
  return typeof at === 'number' ? at : performance.now();
}
