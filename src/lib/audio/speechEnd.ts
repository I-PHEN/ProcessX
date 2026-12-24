/**
 * Notices when a student has finished speaking, from microphone loudness alone. Pure, so it can be
 * tested with made-up sound. It learns the room's own noise, so a fan is not a voice, and it waits
 * long enough for someone who stops to think.
 */

export type SpeechState = 'waiting' | 'speaking' | 'finished' | 'nothing';

export interface SpeechEndOptions {
  /** Quiet this long after speech means they are done. */
  pauseMs: number;
  /** Shorter than this is a cough or a knock, not a question. */
  minSpeechMs: number;
  /** Nobody spoke at all. */
  idleMs: number;
  /** The longest question. */
  maxMs: number;
}

export const SPEECH_END: SpeechEndOptions = { pauseMs: 1300, minSpeechMs: 260, idleMs: 9_000, maxMs: 25_000 };

/** Quiet this long and Gibbs starts on the question, ready to drop it if they carry on. */
export const HEAD_START_MS = 500;

/** The quietest level that can count as a voice, however silent the room. */
const VOICE_FLOOR = 0.012;

export class SpeechEnd {
  private startedAt: number | null = null;
  private lastAt = 0;
  private noise = 0.02;
  private loudMs = 0;
  private lastLoudAt = 0;

  constructor(private readonly opts: SpeechEndOptions = SPEECH_END) {}

  /** How long they have been quiet since their last word; 0 before they have spoken. */
  quietFor(nowMs: number): number {
    return this.loudMs >= this.opts.minSpeechMs ? nowMs - this.lastLoudAt : 0;
  }

  /** Feed one loudness reading (RMS, 0..1). */
  push(rms: number, nowMs: number): SpeechState {
    if (this.startedAt === null) {
      this.startedAt = nowMs;
      this.lastAt = nowMs;
      // Capped: a student who speaks at once must not have their own voice taken for the room.
      this.noise = Math.min(rms, 0.012);
    }
    const dt = Math.min(200, nowMs - this.lastAt);
    this.lastAt = nowMs;

    // Falls to a quieter room at once, rises to a noisier one slowly, so a voice is not learnt as noise.
    const heard = this.loudMs >= this.opts.minSpeechMs;
    const riseMs = heard ? 60_000 : 8_000;
    this.noise = rms < this.noise ? this.noise * 0.7 + rms * 0.3 : this.noise + (rms - this.noise) * Math.min(1, dt / riseMs);
    const threshold = Math.max(VOICE_FLOOR, this.noise * 3) * (heard ? 0.65 : 1);

    if (rms > threshold) {
      this.loudMs += dt;
      this.lastLoudAt = nowMs;
    } else if (!heard && nowMs - this.lastLoudAt > 400) {
      this.loudMs = 0;
    }

    const elapsed = nowMs - this.startedAt;
    if (this.loudMs >= this.opts.minSpeechMs) {
      return nowMs - this.lastLoudAt >= this.opts.pauseMs || elapsed >= this.opts.maxMs ? 'finished' : 'speaking';
    }
    return elapsed >= this.opts.idleMs ? 'nothing' : 'waiting';
  }
}
