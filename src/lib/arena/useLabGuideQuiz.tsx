'use client';

/**
 * Guide and Quiz modes for a lab whose catalogue is written in code (see `labGuide.ts`).
 *
 * Owns the chapter and quiz state and the narrated-tour director, and turns each tour step into
 * the lab's own setters (inputs, camera, view, overlays, workbench tab). The lab keeps its own 3D
 * and workbench; it only renders the cards and the caption this hook hands back.
 */

import { useCallback, useState, type Dispatch, type MutableRefObject, type ReactNode, type SetStateAction } from 'react';
import { CinematicCaptionOverlay } from '@/components/arena/CinematicCaptionOverlay';
import type { DirectorBeat, GuideAudioManifest } from '@/lib/arena/directorTypes';
import { scriptForChapter, type LabGuideCatalog, type LabGuideChapter, type LabQuizItem } from '@/lib/arena/labGuide';
import type { ArenaMode } from '@/lib/arena/types';
import { useDirectorEngine } from '@/lib/arena/useDirectorEngine';
import type { ColorMode3D, ShellMode, StageOverlays3D } from '@/lib/three/types';

export interface LabGuideQuizHost<TInput, TTab extends string> {
  baseline: TInput;
  inputRef: MutableRefObject<TInput>;
  isMobileRef: MutableRefObject<boolean>;
  muted: boolean;
  animateInputsTo: (target: TInput) => void;
  isWorkbenchTab: (tab: string) => tab is TTab;
  setWorkbenchTab: (tab: TTab) => void;
  setShellMode: (m: ShellMode) => void;
  setColorMode: (m: ColorMode3D) => void;
  setOverlays: Dispatch<SetStateAction<StageOverlays3D>>;
  setMode: (m: ArenaMode) => void;
  setDrawerOverride: (open: boolean | null) => void;
  setInspectorOpen: (open: boolean) => void;
  setViewingBaseline: (v: boolean) => void;
  /** Selects a part and points the camera at it (the lab's own part-select handler). */
  selectPart: (partId: string | null) => void;
  setSelectedPartId: (id: string | null) => void;
  setUseTargetCamera: (v: boolean) => void;
  setActivePresetId: (id: string) => void;
  bumpFocus: () => void;
}

/** The lab's "Start with Gibbs", which plays through this hook's director. */
export interface GuideOverviewHooks<TInput, TResult> {
  manifest: GuideAudioManifest;
  end: () => void;
  ownsBeat: (beat: { audioKey?: string }) => boolean;
  applyBeat: (p: { beat: DirectorBeat<TInput, TResult>; resolvedInput: TInput }) => void;
  handleComplete: (script: { id: string }) => void;
  handleSpotlight: (beat: DirectorBeat<TInput, TResult>, index: number) => void;
}

export function useLabGuideQuiz<TInput extends object, TResult, TTab extends string>(
  catalog: LabGuideCatalog<TInput, TResult, TTab>,
  solve: (input: TInput) => TResult,
  host: LabGuideQuizHost<TInput, TTab>,
  overview: GuideOverviewHooks<TInput, TResult>,
) {
  const { end: endOverview, ownsBeat: overviewOwnsBeat, applyBeat: applyOverviewBeat } = overview;
  const [chapterIndex, setChapterIndex] = useState(0);
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [quizCompletedIds, setQuizCompletedIds] = useState<string[]>([]);
  const [liveCaptionVisible, setLiveCaptionVisible] = useState(false);
  const [bargeInDismissed, setBargeInDismissed] = useState(false);

  const {
    baseline,
    inputRef,
    isMobileRef,
    muted,
    animateInputsTo,
    isWorkbenchTab,
    setWorkbenchTab,
    setShellMode,
    setColorMode,
    setOverlays,
    setMode,
    setDrawerOverride,
    setInspectorOpen,
    setViewingBaseline,
    selectPart,
    setSelectedPartId,
    setUseTargetCamera,
    setActivePresetId,
    bumpFocus,
  } = host;

  const applyBeat = useCallback(
    ({ beat, resolvedInput }: { beat: DirectorBeat<TInput, TResult>; resolvedInput: TInput }) => {
      if (overviewOwnsBeat(beat)) {
        applyOverviewBeat({ beat, resolvedInput });
        return;
      }
      setViewingBaseline(false);
      animateInputsTo(resolvedInput);
      if (beat.shellMode) setShellMode(beat.shellMode);
      if (beat.colorMode) setColorMode(beat.colorMode);
      if (beat.workbenchTab && isWorkbenchTab(beat.workbenchTab)) setWorkbenchTab(beat.workbenchTab);
      setOverlays((prev) => ({
        ...prev,
        flowPath: beat.overlays?.flowPath ?? prev.flowPath,
        heatPath: beat.overlays?.heatPath ?? prev.heatPath,
        explode: beat.overlays?.explode ?? prev.explode,
        ghost: beat.viewMode === 'ghost',
        isolate: beat.viewMode === 'isolate',
      }));
      if (beat.targetPartId !== undefined) {
        setSelectedPartId(beat.targetPartId);
        setInspectorOpen(Boolean(beat.targetPartId) && !isMobileRef.current);
        setUseTargetCamera(!beat.cameraPreset && Boolean(beat.targetPartId));
        if (beat.cameraPreset) setActivePresetId(beat.cameraPreset);
        bumpFocus();
      } else if (beat.cameraPreset) {
        setUseTargetCamera(false);
        setActivePresetId(beat.cameraPreset);
        bumpFocus();
      }
    },
    [
      animateInputsTo,
      applyOverviewBeat,
      bumpFocus,
      isMobileRef,
      isWorkbenchTab,
      overviewOwnsBeat,
      setActivePresetId,
      setColorMode,
      setInspectorOpen,
      setOverlays,
      setSelectedPartId,
      setShellMode,
      setUseTargetCamera,
      setViewingBaseline,
      setWorkbenchTab,
    ],
  );

  const director = useDirectorEngine<TInput, TResult>({
    manifest: overview.manifest,
    solve,
    getCurrentInput: () => inputRef.current,
    onApplyBeat: applyBeat,
    muted,
    onComplete: overview.handleComplete,
    onSpotlight: overview.handleSpotlight,
  });

  /** Opens a chapter without playing it: sets the plant and the view the chapter starts from. */
  const selectChapter = useCallback(
    (idx: number, ch: LabGuideChapter<TInput, TTab>) => {
      setChapterIndex(idx);
      setViewingBaseline(false);
      setShellMode(ch.shellMode);
      setColorMode(ch.colorMode);
      setWorkbenchTab(ch.workbenchTab);
      setOverlays((p) => ({ ...p, flowPath: ch.flowPath, explode: ch.explode, ghost: false, isolate: false }));
      animateInputsTo({ ...baseline, ...ch.suggestedInput });
      setActivePresetId(ch.cameraPreset);
      selectPart(ch.targetPartId);
    },
    [animateInputsTo, baseline, selectPart, setActivePresetId, setColorMode, setOverlays, setShellMode, setViewingBaseline, setWorkbenchTab],
  );

  const playChapter = useCallback(
    (ch: LabGuideChapter<TInput, TTab>) => {
      endOverview();
      setChapterIndex(Math.max(0, ch.number - 1));
      setMode('guide');
      setBargeInDismissed(false);
      if (isMobileRef.current) {
        setDrawerOverride(false);
        setInspectorOpen(false);
      }
      const script = scriptForChapter(catalog, ch.id);
      if (script) director.playScript(script, 0);
    },
    [catalog, director, endOverview, isMobileRef, setDrawerOverride, setInspectorOpen, setMode],
  );

  const loadQuiz = useCallback(
    (q: LabQuizItem<TInput>) => {
      setActiveQuizId(q.id);
      setViewingBaseline(false);
      animateInputsTo({ ...baseline, ...q.setupInput });
      selectPart(q.focusPartId);
    },
    [animateInputsTo, baseline, selectPart, setViewingBaseline],
  );

  const markQuizCompleted = useCallback((id: string) => {
    setQuizCompletedIds((p) => (p.includes(id) ? p : [...p, id]));
  }, []);

  /** Entering a mode: Quiz loads its first question so the plant matches what is asked. */
  const onEnterMode = useCallback(
    (next: ArenaMode) => {
      endOverview();
      director.stop();
      if (next === 'quiz') {
        const first = catalog.quiz.find((q) => q.id === activeQuizId) ?? catalog.quiz[0];
        if (first) loadQuiz(first);
      }
    },
    [activeQuizId, catalog.quiz, director, endOverview, loadQuiz],
  );

  const directorOverlayVisible =
    director.status !== 'idle' && Boolean(director.script && director.activeBeat) && !liveCaptionVisible;

  const captionSlot: ReactNode = directorOverlayVisible ? (
    <CinematicCaptionOverlay
      variant="director"
      scriptTitle={director.script!.title}
      chapterLabel="GUIDED LAB"
      beatTitle={director.activeBeat!.title}
      beatIndex={director.beatIndex}
      totalBeats={director.totalBeats}
      status={director.status}
      hasAudio={director.hasAudio}
      muted={muted}
      captionsEnabled={director.captionsEnabled}
      activeCue={director.activeCue}
      registerProgressBar={director.registerProgressBar}
      onTogglePlayPause={() => (director.status === 'playing' ? director.pause(false) : director.resume())}
      onPrevBeat={director.prevBeat}
      onNextBeat={director.nextBeat}
      onReplay={director.replay}
      onToggleCaptions={director.toggleCaptions}
      onStop={director.stop}
    />
  ) : undefined;

  const pausedDirectorInfo =
    director.pausedByBargeIn && !bargeInDismissed && director.script && director.status === 'paused'
      ? { title: director.script.title, beatIndex: director.beatIndex, totalBeats: director.totalBeats }
      : null;

  /** Props for GibbsVoiceBar so a question to Gibbs pauses the tour and can resume it. */
  const gibbsDirectorProps = {
    onBargeIn: () => director.pause(true),
    pausedDirectorInfo,
    onResumeDirector: () => {
      setBargeInDismissed(false);
      director.resume();
    },
    onDismissPausedDirector: () => setBargeInDismissed(true),
    onLiveCaptionVisibilityChange: setLiveCaptionVisible,
  };

  return {
    director,
    chapterIndex,
    activeQuizId,
    quizCompletedIds,
    selectChapter,
    playChapter,
    loadQuiz,
    markQuizCompleted,
    onEnterMode,
    captionSlot,
    gibbsDirectorProps,
  };
}
