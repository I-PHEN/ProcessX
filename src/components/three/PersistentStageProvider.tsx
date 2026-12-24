'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import type { ModelStageProps } from '@/components/three/ModelStage';
import type { ProbeStageEvent } from '@/lib/three/probe';
import type { SpatialTarget } from '@/lib/three/spatialRegistry';
import { DISTILLATION_MODEL_ENTRY } from '@/lib/three/types';

const ModelStage = dynamic(() => import('@/components/three/ModelStage'), {
  ssr: false,
  loading: () => null,
});

interface PersistentStageActionsValue {
  mountSlot: (slotId: string, container: HTMLDivElement, props: ModelStageProps) => void;
  updateSlotProps: (slotId: string, props: ModelStageProps) => void;
  unmountSlot: (slotId: string) => void;
  getStageEverReady: () => boolean;
}

const PersistentStageActionsContext = createContext<PersistentStageActionsValue | null>(null);
const PersistentStageReadyContext = createContext<boolean>(false);

const INITIAL_STAGE_PROPS: ModelStageProps = {
  model: DISTILLATION_MODEL_ENTRY,
  preview: true,
  paused: true,
};

function areSpatialTargetsEqual(
  a?: SpatialTarget | null,
  b?: SpatialTarget | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.tag === b.tag &&
    a.title === b.title &&
    a.anchor[0] === b.anchor[0] &&
    a.anchor[1] === b.anchor[1] &&
    a.anchor[2] === b.anchor[2] &&
    a.calloutOffset[0] === b.calloutOffset[0] &&
    a.calloutOffset[1] === b.calloutOffset[1] &&
    a.calloutOffset[2] === b.calloutOffset[2]
  );
}

function areStagePropsEqual(a: ModelStageProps, b: ModelStageProps): boolean {
  if (
    a.model !== b.model ||
    a.cutaway !== b.cutaway ||
    a.shellMode !== b.shellMode ||
    a.colorMode !== b.colorMode ||
    a.distillState !== b.distillState ||
    a.hxState !== b.hxState ||
    a.cstrState !== b.cstrState ||
    a.pumpState !== b.pumpState ||
    a.flashState !== b.flashState ||
    a.decanterState !== b.decanterState ||
    a.boilerState !== b.boilerState ||
    a.plantState !== b.plantState ||
    a.trayExtractEnabled !== b.trayExtractEnabled ||
    a.lowPower !== b.lowPower ||
    a.preview !== b.preview ||
    a.paused !== b.paused ||
    a.hideDefaultLoader !== b.hideDefaultLoader ||
    a.cameraPresets !== b.cameraPresets ||
    a.activePresetId !== b.activePresetId ||
    a.focusNonce !== b.focusNonce ||
    a.cameraProgressRef !== b.cameraProgressRef ||
    a.selectedPartId !== b.selectedPartId ||
    a.highlightedPartId !== b.highlightedPartId ||
    a.useTargetCamera !== b.useTargetCamera ||
    a.spatialTargets !== b.spatialTargets ||
    a.calloutTelemetry !== b.calloutTelemetry ||
    !areSpatialTargetsEqual(a.focusTarget, b.focusTarget) ||
    a.spin !== b.spin ||
    a.drawerOffsetPx !== b.drawerOffsetPx ||
    Boolean(a.inspectorOpen) !== Boolean(b.inspectorOpen) ||
    Boolean(a.storyFrame) !== Boolean(b.storyFrame) ||
    a.frameContentAspect !== b.frameContentAspect ||
    a.frameLongAxis !== b.frameLongAxis ||
    a.frameAxisMaxDeg !== b.frameAxisMaxDeg ||
    Boolean(a.probeMode) !== Boolean(b.probeMode) ||
    a.probePins !== b.probePins ||
    a.probeVolume !== b.probeVolume ||
    a.stageLabels !== b.stageLabels ||
    a.chemicalTracks !== b.chemicalTracks ||
    Boolean(a.cinemaMode) !== Boolean(b.cinemaMode)
  ) {
    return false;
  }

  if (a.overlays === b.overlays) return true;
  if (!a.overlays || !b.overlays) return false;
  return (
    a.overlays.flowPath === b.overlays.flowPath &&
    a.overlays.heatPath === b.overlays.heatPath &&
    a.overlays.isolate === b.overlays.isolate &&
    Boolean(a.overlays.ghost) === Boolean(b.overlays.ghost) &&
    Boolean(a.overlays.pidTags) === Boolean(b.overlays.pidTags) &&
    a.overlays.explode === b.overlays.explode
  );
}

export function usePersistentStageReady(): boolean {
  return useContext(PersistentStageReadyContext);
}

export function PersistentStageProvider({ children }: { children: ReactNode }) {
  const parkingRef = useRef<HTMLDivElement | null>(null);
  const hostElRef = useRef<HTMLDivElement | null>(null);
  const activeSlotIdRef = useRef<string | null>(null);
  const onReadyCallbackRef = useRef<(() => void) | undefined>(undefined);
  const onPartSelectCallbackRef = useRef<((partId: string | null) => void) | undefined>(undefined);
  const onToggleGhostCallbackRef = useRef<(() => void) | undefined>(undefined);
  const onToggleIsolateCallbackRef = useRef<(() => void) | undefined>(undefined);
  const onAskGibbsCallbackRef = useRef<((prompt: string) => void) | undefined>(undefined);
  const onPlantFocusUnitCallbackRef = useRef<
    ((unit: 'overview' | 'r100' | 'e100' | 't101') => void) | undefined
  >(undefined);
  const onProbeEventCallbackRef = useRef<((ev: ProbeStageEvent) => void) | undefined>(undefined);

  const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);
  const [isParked, setIsParked] = useState(true);
  const [stageEverReady, setStageEverReady] = useState(false);
  const stageEverReadyRef = useRef(false);
  const [activeProps, setActiveProps] = useState<ModelStageProps>(INITIAL_STAGE_PROPS);

  const ensureHost = useCallback(() => {
    if (typeof document === 'undefined') return null;
    if (!hostElRef.current) {
      const el = document.createElement('div');
      el.style.width = '100%';
      el.style.height = '100%';
      el.style.position = 'relative';
      hostElRef.current = el;
    }
    return hostElRef.current;
  }, []);

  const syncCallbacks = (props: ModelStageProps) => {
    onReadyCallbackRef.current = props.onReady;
    onPartSelectCallbackRef.current = props.onPartSelect;
    onToggleGhostCallbackRef.current = props.onToggleGhost;
    onToggleIsolateCallbackRef.current = props.onToggleIsolate;
    onAskGibbsCallbackRef.current = props.onAskGibbs;
    onPlantFocusUnitCallbackRef.current = props.onPlantFocusUnit;
    onProbeEventCallbackRef.current = props.onProbeEvent;
  };

  const mountSlot = useCallback(
    (slotId: string, container: HTMLDivElement, props: ModelStageProps) => {
      const el = ensureHost();
      if (!el) return;

      activeSlotIdRef.current = slotId;
      syncCallbacks(props);

      if (el.parentElement !== container) {
        container.appendChild(el);
      }

      window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });

      queueMicrotask(() => {
        if (activeSlotIdRef.current !== slotId) return;
        setPortalTarget(el);
        setIsParked(false);
        setActiveProps(props);
        if (stageEverReadyRef.current) {
          onReadyCallbackRef.current?.();
        }
      });
    },
    [ensureHost],
  );

  const updateSlotProps = useCallback((slotId: string, props: ModelStageProps) => {
    if (activeSlotIdRef.current !== slotId) return;
    syncCallbacks(props);
    queueMicrotask(() => {
      if (activeSlotIdRef.current !== slotId) return;
      setActiveProps(props);
    });
  }, []);

  const unmountSlot = useCallback((slotId: string) => {
    if (activeSlotIdRef.current !== slotId) return;
    activeSlotIdRef.current = null;
    const el = hostElRef.current;
    const park = parkingRef.current;
    if (el && park && el.parentElement !== park) {
      park.appendChild(el);
    }
    queueMicrotask(() => {
      if (activeSlotIdRef.current !== null) return;
      setIsParked(true);
    });
  }, []);

  const getStageEverReady = useCallback(() => stageEverReadyRef.current, []);

  const handleStageReady = useCallback(() => {
    stageEverReadyRef.current = true;
    setStageEverReady(true);
    onReadyCallbackRef.current?.();
  }, []);

  const handlePartSelect = useCallback((partId: string | null) => {
    onPartSelectCallbackRef.current?.(partId);
  }, []);

  const handleToggleGhost = useCallback(() => {
    onToggleGhostCallbackRef.current?.();
  }, []);

  const handleToggleIsolate = useCallback(() => {
    onToggleIsolateCallbackRef.current?.();
  }, []);

  const handleAskGibbs = useCallback((prompt: string) => {
    onAskGibbsCallbackRef.current?.(prompt);
  }, []);

  const handlePlantFocusUnit = useCallback(
    (unit: 'overview' | 'r100' | 'e100' | 't101') => {
      onPlantFocusUnitCallbackRef.current?.(unit);
    },
    [],
  );

  const handleProbeEvent = useCallback((ev: ProbeStageEvent) => {
    onProbeEventCallbackRef.current?.(ev);
  }, []);

  const actionsValue = useMemo<PersistentStageActionsValue>(
    () => ({
      mountSlot,
      updateSlotProps,
      unmountSlot,
      getStageEverReady,
    }),
    [mountSlot, updateSlotProps, unmountSlot, getStageEverReady],
  );

  return (
    <PersistentStageActionsContext.Provider value={actionsValue}>
      <PersistentStageReadyContext.Provider value={stageEverReady}>
        {children}
      </PersistentStageReadyContext.Provider>

      {/* Hidden off-DOM parking bay when user navigates to non-3D spec routes */}
      <div
        ref={parkingRef}
        className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px overflow-hidden opacity-0"
        aria-hidden="true"
      />

      {portalTarget &&
        createPortal(
          <ModelStage
            {...activeProps}
            paused={isParked || Boolean(activeProps.paused)}
            onReady={handleStageReady}
            onPartSelect={handlePartSelect}
            onToggleGhost={handleToggleGhost}
            onToggleIsolate={handleToggleIsolate}
            onAskGibbs={handleAskGibbs}
            onPlantFocusUnit={handlePlantFocusUnit}
            onProbeEvent={handleProbeEvent}
          />,
          portalTarget,
        )}
    </PersistentStageActionsContext.Provider>
  );
}

/**
 * Viewport slot that reparents the persistent WebGL canvas host directly into
 * the current route (Hero cover or full-screen Lab) without recreating WebGL.
 */
export function PersistentStageViewport(props: ModelStageProps) {
  const actions = useContext(PersistentStageActionsContext);
  const slotId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  const lastSentPropsRef = useRef<ModelStageProps | null>(null);
  const onReadyRef = useRef(props.onReady);
  const onPartSelectRef = useRef(props.onPartSelect);
  const onToggleGhostRef = useRef(props.onToggleGhost);
  const onToggleIsolateRef = useRef(props.onToggleIsolate);
  const onAskGibbsRef = useRef(props.onAskGibbs);
  const onPlantFocusUnitRef = useRef(props.onPlantFocusUnit);
  const onProbeEventRef = useRef(props.onProbeEvent);

  useEffect(() => {
    onReadyRef.current = props.onReady;
    onPartSelectRef.current = props.onPartSelect;
    onToggleGhostRef.current = props.onToggleGhost;
    onToggleIsolateRef.current = props.onToggleIsolate;
    onAskGibbsRef.current = props.onAskGibbs;
    onPlantFocusUnitRef.current = props.onPlantFocusUnit;
    onProbeEventRef.current = props.onProbeEvent;
  }, [
    props.onReady,
    props.onPartSelect,
    props.onToggleGhost,
    props.onToggleIsolate,
    props.onAskGibbs,
    props.onPlantFocusUnit,
    props.onProbeEvent,
  ]);

  const stableOnReady = useCallback(() => {
    onReadyRef.current?.();
  }, []);

  const stableOnPartSelect = useCallback((partId: string | null) => {
    onPartSelectRef.current?.(partId);
  }, []);

  const stableOnToggleGhost = useCallback(() => {
    onToggleGhostRef.current?.();
  }, []);

  const stableOnToggleIsolate = useCallback(() => {
    onToggleIsolateRef.current?.();
  }, []);

  const stableOnAskGibbs = useCallback((prompt: string) => {
    onAskGibbsRef.current?.(prompt);
  }, []);

  const stableOnPlantFocusUnit = useCallback(
    (unit: 'overview' | 'r100' | 'e100' | 't101') => {
      onPlantFocusUnitRef.current?.(unit);
    },
    [],
  );

  const stableOnProbeEvent = useCallback((ev: ProbeStageEvent) => {
    onProbeEventRef.current?.(ev);
  }, []);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!actions || !el) return;
    const initialWrapped: ModelStageProps = {
      ...propsRef.current,
      onReady: stableOnReady,
      onPartSelect: stableOnPartSelect,
      onToggleGhost: stableOnToggleGhost,
      onToggleIsolate: stableOnToggleIsolate,
      onAskGibbs: stableOnAskGibbs,
      onPlantFocusUnit: stableOnPlantFocusUnit,
      onProbeEvent: stableOnProbeEvent,
    };
    lastSentPropsRef.current = initialWrapped;
    actions.mountSlot(slotId, el, initialWrapped);
    return () => {
      lastSentPropsRef.current = null;
      actions.unmountSlot(slotId);
    };
  }, [
    actions,
    slotId,
    stableOnReady,
    stableOnPartSelect,
    stableOnToggleGhost,
    stableOnToggleIsolate,
    stableOnAskGibbs,
    stableOnPlantFocusUnit,
    stableOnProbeEvent,
  ]);

  useEffect(() => {
    propsRef.current = props;
    if (!actions) return;
    const wrapped: ModelStageProps = {
      ...props,
      onReady: stableOnReady,
      onPartSelect: stableOnPartSelect,
      onToggleGhost: stableOnToggleGhost,
      onToggleIsolate: stableOnToggleIsolate,
      onAskGibbs: stableOnAskGibbs,
      onPlantFocusUnit: stableOnPlantFocusUnit,
      onProbeEvent: stableOnProbeEvent,
    };
    const prev = lastSentPropsRef.current;
    if (prev && areStagePropsEqual(prev, wrapped)) {
      return;
    }
    lastSentPropsRef.current = wrapped;
    actions.updateSlotProps(slotId, wrapped);
  });

  return <div ref={containerRef} className="relative h-full w-full" />;
}
