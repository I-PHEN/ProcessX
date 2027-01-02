'use client';

/**
 * The parts bar and tapping a part, the same in every lab: the part lights up, the rest ghosts, one
 * card names it, and for a few seconds Gibbs offers to tell you about it. The lab lends its setters.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { trackOnce } from '@/lib/analytics/track';
import type { AskPartBubble } from '@/components/three/PartMarker';
import { closeGibbsPanel, useGibbsPanelOpen, useTalking } from '@/lib/gibbs/talkSession';
import type { SpatialTarget } from '@/lib/three/spatialRegistry';
import type { CameraPreset, ShellMode, StageOverlays3D } from '@/lib/three/types';
import { askBubbleAllowed, askBubbleUses, countAskBubbleUse } from './askBubble';
import { spokenNote, theName, WHOLE_MACHINE_VIEWS, type PartNotes } from './partNotes';
import type { ArenaMode } from './types';

export interface PartSpotlightHost<R> {
  /** Which lab this is, for counting the parts people open. */
  lab: string;
  parts: PartNotes<R>;
  result: R;
  views: readonly CameraPreset[];
  targets: readonly SpatialTarget[];
  mode: ArenaMode;
  /** A story, a guided chapter or full view is on: no card and no bubble. */
  quiet: boolean;
  /** The first-visit welcome, while it is up: tapping a part or a mode is an answer to it. */
  closeWelcome: (() => void) | null;
  activeViewId: string;
  selectedPartId: string | null;
  /** The part Gibbs is pointing at in answer to a question. */
  pointedPartId: string | null;
  inspectorOpen: boolean;
  shellMode: ShellMode;
  /** The lab's own way to select a part and to go to a view; each clears what the other set. */
  selectPart: (partId: string | null) => void;
  selectView: (viewId: string) => void;
  setSelectedPartId: (partId: string | null) => void;
  setInspectorOpen: (open: boolean) => void;
  setShellMode: (mode: ShellMode) => void;
  setOverlays: Dispatch<SetStateAction<StageOverlays3D>>;
  /** Gibbs says these exact words; no AI. */
  say: (question: string, words: string) => void;
}

export function usePartSpotlight<R>(host: PartSpotlightHost<R>) {
  const { activeViewId, inspectorOpen, mode, parts, pointedPartId, quiet, result, selectedPartId, views } = host;
  const talking = useTalking();
  const gibbsPanelOpen = useGibbsPanelOpen();
  const [litPartIds, setLitPartIds] = useState<readonly string[] | null>(null);
  const [offer, setOffer] = useState<{ partId: string; nth: number } | null>(null);
  const [uses, setUses] = useState(askBubbleUses);
  const nthRef = useRef(0);
  /** We opened a closed machine to show a part inside it, so we close it again afterwards. */
  const openedRef = useRef(false);
  const hostRef = useRef(host);
  useEffect(() => {
    hostRef.current = host;
  });

  const letGo = useCallback(() => {
    setLitPartIds(null);
    setOffer(null);
    if (openedRef.current && hostRef.current.shellMode === 'cutaway') hostRef.current.setShellMode('assembled');
    openedRef.current = false;
  }, []);

  const light = useCallback((partId: string, set: readonly string[] | null) => {
    const h = hostRef.current;
    trackOnce('part_opened', { lab: h.lab, part: partId.slice(0, 60) });
    h.closeWelcome?.();
    h.setInspectorOpen(false);
    h.setOverlays((p) => ({ ...p, ghost: true, isolate: false, pidTags: false }));
    if (h.shellMode === 'assembled' && h.targets.find((t) => t.id === partId)?.category === 'internal') {
      h.setShellMode('cutaway');
      openedRef.current = true;
    }
    setLitPartIds(set);
    nthRef.current += 1;
    setOffer({ partId, nth: nthRef.current });
    closeGibbsPanel();
  }, []);

  /** A tap on the machine or in the parts list; null is a tap beside it. */
  const pickPart = useCallback(
    (partId: string | null) => {
      const h = hostRef.current;
      h.selectPart(partId);
      if (partId) light(partId, h.views.find((v) => v.partIds?.[0] === partId)?.partIds ?? null);
      else letGo();
    },
    [letGo, light],
  );

  /** A tap on the bar. The same button again brings the machine back. */
  const pickView = useCallback(
    (viewId: string) => {
      const h = hostRef.current;
      h.closeWelcome?.();
      const partIds = h.views.find((v) => v.id === viewId)?.partIds;
      if (!partIds || h.selectedPartId === partIds[0]) {
        h.selectView(partIds ? 'overview' : viewId);
        letGo();
        return;
      }
      h.selectView(viewId);
      h.setSelectedPartId(partIds[0]);
      light(partIds[0], partIds);
    },
    [letGo, light],
  );

  /** The whole machine again, closed up and with nothing lit: how every mode and Prove item starts. */
  const bringBack = useCallback(() => {
    const h = hostRef.current;
    h.closeWelcome?.();
    h.selectView('overview');
    h.setOverlays((p) => ({ ...p, explode: 0 }));
    letGo();
  }, [letGo]);

  const closeInspector = useCallback(() => {
    if (hostRef.current.selectedPartId) pickPart(null);
    hostRef.current.setInspectorOpen(false);
  }, [pickPart]);

  const openInspector = useCallback(() => {
    const h = hostRef.current;
    if (h.pointedPartId) h.setSelectedPartId(h.pointedPartId);
    h.setInspectorOpen(true);
    setOffer(null);
  }, []);

  const toggleAlone = useCallback(() => {
    hostRef.current.setOverlays((p) => ({ ...p, isolate: !p.isolate, ghost: p.isolate }));
  }, []);

  const card = parts.card(pointedPartId ?? selectedPartId, result);
  const cardOpen = Boolean(card) && !quiet && !inspectorOpen && !talking && !gibbsPanelOpen;

  const fade = useCallback(() => setOffer(null), []);
  const ask = useCallback(() => {
    const h = hostRef.current;
    const now = h.parts.card(h.selectedPartId, h.result);
    setOffer(null);
    if (!now) return;
    countAskBubbleUse();
    setUses((n) => n + 1);
    h.say(`Tell me about ${theName(now.name)}.`, spokenNote(now));
  }, []);
  const askable = offer && !pointedPartId && offer.partId === selectedPartId && card && askBubbleAllowed({ mode, storyOn: quiet, talking, gibbsPanelOpen, inspectorOpen, uses });
  const label = askable ? `Ask Gibbs about ${theName(card.name)}` : null;
  const nth = offer?.nth ?? 0;
  // Only a new offer makes a new object: live readings change many times a second.
  const askPart = useMemo<AskPartBubble | null>(() => (label ? { nth, label, onAsk: ask, onFade: fade } : null), [ask, fade, label, nth]);

  return {
    card: cardOpen ? card : null,
    litPartIds,
    askPart,
    pressedViewId: selectedPartId
      ? views.find((v) => v.partIds?.[0] === selectedPartId)?.id ?? ''
      : WHOLE_MACHINE_VIEWS.has(activeViewId)
        ? activeViewId
        : '',
    pickPart,
    pickView,
    bringBack,
    openInspector,
    closeInspector,
    toggleAlone,
  };
}
