'use client';

/**
 * Studio neural voice controller for Gibbs (zero browser Web Speech APIs).
 *
 * - Prerecorded Guided Labs play static studio WAV URLs via `playStaticUrl()` with zero API calls.
 * - Live Gibbs Q&A and dynamic choreographed demos prefetch clips in the same voice from `/api/tts`
 *   with sequential gapless playback, an LRU blob cache, instant pause/resume, barge-in stop(),
 *   and clean degradation to silent synced Netflix captions when muted, capped, or unavailable.
 */

import { toSpoken } from './spoken';
import { exhaustHdTtsQuota, getQuotaSnapshot, recordHdTtsClip } from './voiceQuota';

export interface SpeakCallbacks {
  segmentId?: string;
  onStart?: (durationSec: number) => void;
  onDurationKnown?: (durationSec: number) => void;
  onEnd?: () => void;
  onAudioUnavailable?: (reason: string) => void;
}

export interface PlaybackClockSnapshot {
  playing: boolean;
  paused: boolean;
  currentTime: number;
  duration: number;
  segmentId: string | null;
}

interface CachedBlobEntry {
  url: string;
  durationSec: number;
  /** How loud the clip is, LOUDNESS_HZ times a second, 0..1. Filled in just after it arrives. */
  loudness?: Float32Array;
}

const LOUDNESS_HZ = 30;

async function readLoudness(blob: Blob): Promise<Float32Array> {
  const rate = 22_050;
  const audio = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await blob.arrayBuffer());
  const samples = audio.getChannelData(0);
  const step = Math.floor(rate / LOUDNESS_HZ);
  const out = new Float32Array(Math.ceil(samples.length / step));
  let peak = 0.01;
  for (let i = 0; i < out.length; i++) {
    const end = Math.min(samples.length, (i + 1) * step);
    let sum = 0;
    for (let k = i * step; k < end; k++) sum += samples[k] * samples[k];
    out[i] = Math.sqrt(sum / Math.max(1, end - i * step));
    peak = Math.max(peak, out[i]);
  }
  for (let i = 0; i < out.length; i++) out[i] /= peak;
  return out;
}

type QueueItem =
  | {
      kind: 'static';
      url: string;
      segmentId: string;
      startAtSec: number;
      cb?: SpeakCallbacks;
    }
  | {
      kind: 'tts';
      spoken: string;
      segmentId: string;
      prefetch: Promise<CachedBlobEntry | null>;
      cb?: SpeakCallbacks;
    };

const MAX_BLOB_CACHE = 32;

class GibbsVoiceController {
  private speaking = false;
  private paused = false;
  private muted = false;
  private token = 0;
  private startedAt = 0;
  private activeSegmentId: string | null = null;
  private activeDurationHint = 0;
  private activeAudio: HTMLAudioElement | null = null;
  private activeEntry: CachedBlobEntry | null = null;
  private activeEphemeralUrl: string | null = null;
  private pendingAborts = new Set<AbortController>();
  private queue: QueueItem[] = [];
  private warmedAtMs = 0;
  /** Sentences are asked for one at a time: two at once would wake two sleeping servers. */
  private lastFetch: Promise<unknown> = Promise.resolve();
  /** Counts stop() calls, so a sentence still waiting its turn is dropped after an interruption. */
  private stops = 0;
  private blobCache = new Map<string, CachedBlobEntry>();
  private hdCapListeners = new Set<() => void>();
  private speakingListeners = new Set<(speaking: boolean) => void>();

  subscribeSpeaking(cb: (speaking: boolean) => void): () => void {
    this.speakingListeners.add(cb);
    return () => {
      this.speakingListeners.delete(cb);
    };
  }

  private setSpeakingState(next: boolean): void {
    if (this.speaking === next) return;
    this.speaking = next;
    this.speakingListeners.forEach((cb) => cb(next));
  }

  subscribeHdCapReached(cb: () => void): () => void {
    this.hdCapListeners.add(cb);
    return () => {
      this.hdCapListeners.delete(cb);
    };
  }

  private notifyHdCap(): void {
    this.hdCapListeners.forEach((cb) => cb());
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  isPaused(): boolean {
    return this.paused;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stop();
    }
  }

  /** Direct DOM audio clock read for rAF subtitle sync (zero React re-renders). */
  getPlaybackClock(): PlaybackClockSnapshot {
    const audio = this.activeAudio;
    const duration =
      audio && Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : this.activeDurationHint;
    const currentTime = audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    return {
      playing: this.speaking && !this.paused && Boolean(audio),
      paused: this.paused,
      currentTime,
      duration,
      segmentId: this.activeSegmentId,
    };
  }

  /** How loud he is right now, 0..1: read from the clip itself, or a speech-like stand-in without one. */
  amplitude(): number {
    if (!this.speaking || this.paused || this.muted || !this.activeAudio) return 0;
    const loudness = this.activeEntry?.loudness;
    if (loudness) return loudness[Math.floor(this.activeAudio.currentTime * LOUDNESS_HZ)] ?? 0;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const t = (now - this.startedAt) * 0.001;
    const cadence =
      0.48 +
      0.24 * Math.sin(t * 14.0) * Math.cos(t * 5.1) +
      0.16 * Math.sin(t * 22.5 + 0.7);
    return Math.max(0.2, Math.min(1, cadence));
  }

  private cacheGet(key: string): CachedBlobEntry | null {
    const hit = this.blobCache.get(key);
    if (!hit) return null;
    this.blobCache.delete(key);
    this.blobCache.set(key, hit);
    return hit;
  }

  private cacheSet(key: string, entry: CachedBlobEntry): void {
    if (this.blobCache.has(key)) this.blobCache.delete(key);
    this.blobCache.set(key, entry);
    while (this.blobCache.size > MAX_BLOB_CACHE) {
      const oldestKey = this.blobCache.keys().next().value;
      if (!oldestKey) break;
      const oldEntry = this.blobCache.get(oldestKey);
      this.blobCache.delete(oldestKey);
      if (oldEntry && oldEntry.url !== this.activeEphemeralUrl) {
        try {
          URL.revokeObjectURL(oldEntry.url);
        } catch {
          // ignore
        }
      }
    }
  }

  private cleanupAudio(): void {
    if (this.activeAudio) {
      try {
        this.activeAudio.onloadedmetadata = null;
        this.activeAudio.onended = null;
        this.activeAudio.onerror = null;
        this.activeAudio.pause();
        this.activeAudio.src = '';
      } catch {
        // ignore audio teardown errors
      }
      this.activeAudio = null;
    }
    this.activeEphemeralUrl = null;
    this.activeDurationHint = 0;
  }

  /** Pause current audio element in place without discarding queue or position. */
  pause(): void {
    if (!this.speaking || this.paused) return;
    this.paused = true;
    try {
      this.activeAudio?.pause();
    } catch {
      // ignore pause quirks
    }
  }

  /** Resume previously paused audio element cleanly from currentTime. */
  async resume(): Promise<void> {
    if (!this.paused || !this.activeAudio || this.muted) return;
    this.paused = false;
    try {
      await this.activeAudio.play();
    } catch {
      // silent clock handles fallback smoothly
    }
  }

  /** Instant barge-in stop: cancels in-flight fetch, queued clips, and active playback. */
  stop(): void {
    this.token++;
    this.stops++;
    this.setSpeakingState(false);
    this.paused = false;
    this.activeSegmentId = null;
    this.queue = [];
    for (const ctrl of this.pendingAborts) {
      ctrl.abort();
    }
    this.pendingAborts.clear();
    this.cleanupAudio();
  }

  /** Play a prerecorded static WAV URL directly (0 API calls, 0 quota), optionally part-way in. */
  playStaticUrl(url: string, cb?: SpeakCallbacks, startAtSec = 0): void {
    if (this.muted || !url.trim()) {
      cb?.onAudioUnavailable?.(this.muted ? 'muted' : 'empty_url');
      return;
    }
    this.stop();
    this.queue.push({
      kind: 'static',
      url,
      segmentId: cb?.segmentId ?? url,
      startAtSec: Math.max(0, startAtSec),
      cb,
    });
    void this.pumpQueue();
  }

  /** Enqueue live spoken text via `/api/tts` (prefetched immediately while prior clip plays). */
  enqueueLiveText(text: string, segmentId = 'live', cb?: SpeakCallbacks): void {
    const spoken = toSpoken(text);
    if (!spoken || this.muted) {
      cb?.onAudioUnavailable?.(this.muted ? 'muted' : 'empty_text');
      cb?.onEnd?.();
      return;
    }
    if (getQuotaSnapshot().hdRemaining <= 0 && !this.cacheGet(spoken)) {
      this.notifyHdCap();
      cb?.onAudioUnavailable?.('quota_capped');
      cb?.onEnd?.();
      return;
    }

    const asked = this.stops;
    const prefetch = this.lastFetch.then(() => (asked === this.stops ? this.fetchTtsBlob(spoken) : null));
    this.lastFetch = prefetch;
    this.queue.push({
      kind: 'tts',
      spoken,
      segmentId,
      prefetch,
      cb,
    });
    if (!this.speaking) {
      void this.pumpQueue();
    }
  }

  /** Plays a clip that came with his answer. Null bytes mean the voice failed. */
  enqueueClip(mp3Base64: string | null, durationSec: number, segmentId: string, cb?: SpeakCallbacks): void {
    if (this.muted || !mp3Base64) {
      cb?.onAudioUnavailable?.(this.muted ? 'muted' : 'tts_unavailable');
      cb?.onEnd?.();
      return;
    }
    recordHdTtsClip();
    const bytes = Uint8Array.from(atob(mp3Base64), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: 'audio/mpeg' });
    const entry: CachedBlobEntry = { url: URL.createObjectURL(blob), durationSec };
    void readLoudness(blob).then((l) => (entry.loudness = l), () => {});
    this.cacheSet(`clip:${segmentId}`, entry);
    this.queue.push({ kind: 'tts', spoken: '', segmentId, prefetch: Promise.resolve(entry), cb });
    if (!this.speaking) void this.pumpQueue();
  }

  /** Speak immediate short action acknowledgement (cancels prior speech). */
  speakAck(narration: string, cb?: SpeakCallbacks): void {
    if (this.muted || !narration.trim()) return;
    this.stop();
    this.enqueueLiveText(narration, cb?.segmentId ?? 'ack', cb);
  }

  /** Speak final reply (queues behind active speech if already speaking). */
  speakReply(text: string, cb?: SpeakCallbacks): void {
    if (!text.trim() || this.muted) {
      if (this.muted && text.trim()) cb?.onAudioUnavailable?.('muted');
      cb?.onEnd?.();
      return;
    }
    if (!this.speaking) {
      this.stop();
    }
    this.enqueueLiveText(text, cb?.segmentId ?? 'reply', cb);
  }

  /** Wakes the live voice when a question is likely, so the first answer is not the slow one. */
  warmUp(route: '/api/tts' | '/api/talk' = '/api/tts'): void {
    const now = Date.now();
    if (this.muted || now - this.warmedAtMs < 20_000) return;
    this.warmedAtMs = now;
    void fetch(route).catch(() => {});
  }

  private async fetchTtsBlob(spoken: string): Promise<CachedBlobEntry | null> {
    const cached = this.cacheGet(spoken);
    if (cached) return cached;

    if (getQuotaSnapshot().hdRemaining <= 0) {
      this.notifyHdCap();
      return null;
    }

    const ctrl = new AbortController();
    this.pendingAborts.add(ctrl);
    recordHdTtsClip();

    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: spoken }),
        signal: ctrl.signal,
      });

      if (res.status === 429) {
        exhaustHdTtsQuota();
        this.notifyHdCap();
        return null;
      }
      if (!res.ok) return null;

      const durHeader = Number.parseFloat(res.headers.get('X-Audio-Duration') ?? '');
      const durationSec = Number.isFinite(durHeader) && durHeader > 0 ? durHeader : Math.max(1.2, spoken.length / 15.5);

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const entry: CachedBlobEntry = { url, durationSec };
      void readLoudness(blob).then((l) => (entry.loudness = l), () => {});
      this.cacheSet(spoken, entry);
      return entry;
    } catch {
      return null;
    } finally {
      this.pendingAborts.delete(ctrl);
    }
  }

  private async pumpQueue(): Promise<void> {
    if (this.muted) {
      this.stop();
      return;
    }
    const next = this.queue.shift();
    if (!next) {
      this.setSpeakingState(false);
      this.paused = false;
      this.activeSegmentId = null;
      return;
    }

    const myToken = ++this.token;
    this.setSpeakingState(true);
    this.paused = false;
    this.activeSegmentId = next.segmentId;

    let audioUrl: string | null = null;
    this.activeEntry = null;
    let initialDuration = 0;

    if (next.kind === 'static') {
      audioUrl = next.url;
    } else {
      const entry = await next.prefetch;
      if (myToken !== this.token) return;
      if (!entry) {
        next.cb?.onAudioUnavailable?.('tts_unavailable');
        next.cb?.onEnd?.();
        void this.pumpQueue();
        return;
      }
      audioUrl = entry.url;
      this.activeEntry = entry;
      initialDuration = entry.durationSec;
    }

    if (myToken !== this.token || !audioUrl) return;

    this.cleanupAudio();
    this.activeEphemeralUrl = audioUrl;
    this.activeDurationHint = initialDuration;
    this.startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const audio = new Audio(audioUrl);
    audio.preload = 'auto';
    // Resuming after Ask Gibbs: start where the student stopped. Setting this before load sets the
    // default start position, which every current browser honours.
    // Safari can throw or ignore the seek before metadata, so it is re-applied once metadata loads.
    const resumeAtSec = next.kind === 'static' ? next.startAtSec : 0;
    if (resumeAtSec > 0) {
      try {
        audio.currentTime = resumeAtSec;
      } catch {
        // Re-applied in onloadedmetadata.
      }
    }
    this.activeAudio = audio;

    audio.onloadedmetadata = () => {
      if (myToken !== this.token) return;
      if (resumeAtSec > 0 && audio.currentTime < resumeAtSec - 0.05) {
        try {
          audio.currentTime = resumeAtSec;
        } catch {
          // Leave playback where the browser put it.
        }
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        this.activeDurationHint = audio.duration;
        next.cb?.onDurationKnown?.(audio.duration);
      }
    };

    try {
      await new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error('Audio element playback error'));
        audio
          .play()
          .then(() => {
            if (myToken === this.token) {
              const dur =
                Number.isFinite(audio.duration) && audio.duration > 0
                  ? audio.duration
                  : initialDuration;
              next.cb?.onStart?.(dur);
            }
          })
          .catch(reject);
      });

      if (myToken !== this.token) return;
      this.cleanupAudio();
      next.cb?.onEnd?.();
      if (this.queue.length > 0) {
        void this.pumpQueue();
      } else {
        this.setSpeakingState(false);
        this.paused = false;
        this.activeSegmentId = null;
      }
    } catch {
      this.cleanupAudio();
      if (myToken !== this.token) return;
      next.cb?.onAudioUnavailable?.('playback_blocked');
      if (this.queue.length > 0) {
        void this.pumpQueue();
      } else {
        this.setSpeakingState(false);
        this.paused = false;
        this.activeSegmentId = null;
      }
    }
  }
}

export const gibbsVoice = new GibbsVoiceController();
