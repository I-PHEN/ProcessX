'use client';

/** The Flow view of the whole plant: every line from the feed tank to the product tank, and the cooling water. */
import { useMemo } from 'react';
import { plantFlowRoutes } from '@/lib/plant/flowRoutes';
import type { FlowKind, FlowNow, SteadyFlow } from '@/lib/plant/flows';
import { FLOW_COLORS, heatColor, shownSpeed } from '@/lib/three/flowLines';
import type { PlantBay3dState } from '@/lib/three/types';
import { FlowArrows } from './FlowArrows';

const FROM_TANK: ReadonlySet<FlowKind> = new Set(['fill', 'sendout', 's5_cooled', 's5_bypass', 'cw_e104']);

export interface PlantFlowArrowsProps {
  state?: PlantBay3dState;
  on: boolean;
  /** Just these lines; all of them when left out. */
  only?: ReadonlySet<string>;
  inside?: boolean;
}

export function PlantFlowArrows({ state, on, only, inside }: PlantFlowArrowsProps) {
  const stages = state?.distillState.stages ?? 12;
  const feedStage = state?.distillState.feedStage ?? 6;
  const tubePasses = state?.hxState.tubePasses === 1 ? 1 : 2;
  const routes = useMemo(() => plantFlowRoutes({ stages, feedStage, tubePasses }), [stages, feedStage, tubePasses]);
  return (
    <FlowArrows
      lines={routes}
      on={on && Boolean(state?.flows)}
      inside={inside}
      read={(i, out) => {
        const route = routes[i];
        const now = FROM_TANK.has(route.kind) ? tankFlow(route.kind, state!) : state!.flows![route.kind as SteadyFlow];
        out.speed = only && !only.has(route.id) ? 0 : shownSpeed(now.m3s, route.radius);
        out.color = route.water ? (route.water === 'in' ? FLOW_COLORS.waterIn : FLOW_COLORS.waterOut) : now.vapour ? FLOW_COLORS.vapour : heatColor(now.tempC);
      }}
    />
  );
}

const tankNow: FlowNow = { m3s: 0, tempC: 25, vapour: false };

/** Flows of the running tank farm, read live. Fills one shared object: called every frame. */
function tankFlow(kind: FlowKind, state: PlantBay3dState): FlowNow {
  const sim = state.tankSim;
  const cooler = state.productCooler?.cooler;
  const s5 = state.flows!.s5;
  tankNow.m3s = 0;
  tankNow.tempC = 25;
  if (kind === 'fill' && sim) {
    tankNow.m3s = sim.tanks.t100.inM3h / 3600;
    tankNow.tempC = sim.tanks.t100.tempC;
  } else if (kind === 'sendout' && sim) {
    tankNow.m3s = sim.tanks.t102.outM3h / 3600;
    tankNow.tempC = sim.tanks.t102.tempC;
  } else if (kind === 's5_cooled') {
    tankNow.m3s = s5.m3s;
    tankNow.tempC = cooler?.hotOutC ?? s5.tempC;
  } else if (kind === 's5_bypass') {
    tankNow.m3s = cooler ? s5.m3s * (1 - cooler.throughFrac) : 0;
    tankNow.tempC = s5.tempC;
  } else if (kind === 'cw_e104') tankNow.m3s = (cooler?.cwKgS ?? 0) / 1000;
  return tankNow;
}
