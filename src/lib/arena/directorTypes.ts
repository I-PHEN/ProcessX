import type { SubtitleCue } from '@/lib/audio/subtitleCues';
import type { ColorMode3D, ShellMode, StageOverlays3D } from '@/lib/three/types';

export type DirectorViewMode = 'callout' | 'ghost' | 'isolate' | 'overview';

export type DirectorPlaybackStatus = 'idle' | 'playing' | 'paused' | 'completed';

/**
 * The names a lab's stage understands: its readout keys, its part ids and its chemical streams.
 * Each lab narrows these to its own unions; the defaults keep untyped scripts compiling.
 */
export interface StageVocabulary {
  readout: string;
  part: string;
  stream: string;
}

/** pinLabel: a tag on a part showing a live solver readout (never typed text). */
export interface LabelSpec<V extends StageVocabulary = StageVocabulary> {
  at: V['part'];
  readout: V['readout'];
}

/** showChemicals: coloured particles by chemical along these streams; the mix follows the solver. */
export interface ChemicalFlowSpec<V extends StageVocabulary = StageVocabulary> {
  streams: Array<V['stream']>;
  /** Share of each chemical by mass (default) or by moles. */
  basis?: 'mass' | 'mole';
}

/** One step = one idea: at most this many labels, and one highlighted part. */
export const MAX_STAGE_LABELS = 3;

export interface DirectorBeat<TInput, TResult, V extends StageVocabulary = StageVocabulary> {
  id: string;
  title: string;
  targetPartId?: string | null;
  cameraPreset?: string;
  viewMode?: DirectorViewMode;
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  overlays?: Partial<StageOverlays3D>;
  workbenchTab?: string;
  inputPatch?: Partial<TInput>;
  pinBaselineBeforePatch?: boolean;
  audioKey?: string;
  fallbackDurationSec?: number;
  /** Up to MAX_STAGE_LABELS live-value labels; cleared when the step ends. */
  labels?: Array<LabelSpec<V>>;
  /** Parts to light up one by one, each at the moment its phrase is spoken. */
  spotlights?: Array<{ phrase: string; part: V['part']; name: string }>;
  /** Chemical particles for this step; fade away when the step ends. */
  chemicals?: ChemicalFlowSpec<V>;
  buildNarration: (ctx: { result: TResult; prevResult: TResult | null }) => string;
}

export interface DirectorScript<TInput, TResult, V extends StageVocabulary = StageVocabulary> {
  id: string;
  chapterIndex?: number;
  title: string;
  source: 'guide' | 'live_demo';
  beats: Array<DirectorBeat<TInput, TResult, V>>;
}

export interface GuideAudioManifestEntry {
  audioUrl: string | null;
  durationSec: number;
  textHash: string;
  narration: string;
  cues: SubtitleCue[];
  /** When each spotlight's phrase starts in the recording. */
  spotSec?: number[];
}

export interface GuideAudioManifest {
  generatedAt: string;
  voice: string;
  model: string;
  beats: Record<string, GuideAudioManifestEntry>;
}
