'use client';
import { useEffect, useState } from 'react';
import { PersistentStageViewport } from '@/components/three/PersistentStageProvider';
import { POWER_STATION_MODEL_ENTRY } from '@/lib/three/types';
import { createPowerLive, liveFromStation } from '@/lib/power/live';
import { solveStation } from '@/lib/power/station';
import { POWER_VIEWS, GAME_VIEW, INSIDE_VIEWS } from '@/lib/power/layout';
const VIEWS = [...POWER_VIEWS, GAME_VIEW, ...INSIDE_VIEWS];
export default function P() {
  const [live] = useState(() => { const l = createPowerLive(); liveFromStation(l, solveStation({ firePct: 100, airC: 27 })); return l; });
  const [v, setV] = useState('overview');
  const [flow, setFlow] = useState(false);
  useEffect(() => { Object.assign(window, { __live: live, __view: setV, __flow: setFlow }); }, [live]);
  return <div className="h-dvh w-full"><PersistentStageViewport model={POWER_STATION_MODEL_ENTRY} powerLive={live} cameraPresets={VIEWS} activePresetId={v} overlays={{ flowPath: flow, heatPath: false, isolate: false, explode: 0 }} frameContentAspect={2.2} frameLongAxis="x" /></div>;
}
