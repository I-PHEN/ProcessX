/**
 * After a student pauses a recorded walkthrough to ask Gibbs something, where does the voice pick
 * up? Half a second before it stopped, so the first word back is heard whole. Muted playback, live
 * demos (spoken on the fly), steps without a recording, and the last moments of a clip carry on
 * with captions only.
 */
export type ResumePlan = { kind: 'audio'; url: string; startAtSec: number } | { kind: 'silent' };

const BACKUP_SEC = 0.5;
const TOO_CLOSE_TO_END_SEC = 0.3;

export function planDirectorResume(args: {
  muted: boolean;
  source: 'guide' | 'live_demo';
  audioUrl: string | null | undefined;
  elapsedSec: number;
  durationSec: number;
}): ResumePlan {
  if (args.muted || args.source !== 'guide' || !args.audioUrl) return { kind: 'silent' };
  if (args.elapsedSec >= args.durationSec - TOO_CLOSE_TO_END_SEC) return { kind: 'silent' };
  const startAtSec = Math.max(0, Math.round((args.elapsedSec - BACKUP_SEC) * 1000) / 1000);
  return { kind: 'audio', url: args.audioUrl, startAtSec };
}
