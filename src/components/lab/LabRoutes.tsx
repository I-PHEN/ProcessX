'use client';

import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

/**
 * Every lab in a file of its own, so opening one does not download the other ten. The server still draws it, and names its
 * files in the page, which is how the service worker knows what to keep for a flight.
 */
const LABS: Record<string, ComponentType> = {
  distillation: dynamic(() => import('./DistillationLabArena').then((m) => m.DistillationLabArena)),
  'heat-exchanger': dynamic(() => import('../heatExchanger/HeatExchangerLabArena').then((m) => m.HeatExchangerLabArena)),
  pump: dynamic(() => import('../pump/PumpLabArena').then((m) => m.PumpLabArena)),
  'flash-drum': dynamic(() => import('../flash/FlashLabArena').then((m) => m.FlashLabArena)),
  decanter: dynamic(() => import('../decanter/DecanterLabArena').then((m) => m.DecanterLabArena)),
  cstr: dynamic(() => import('../cstr/CstrLabArena').then((m) => m.CstrLabArena)),
  boiler: dynamic(() => import('../boiler/BoilerLabArena').then((m) => m.BoilerLabArena)),
  compressor: dynamic(() => import('../compressor/CompressorLabArena').then((m) => m.CompressorLabArena)),
  turbine: dynamic(() => import('../turbine/TurbineLabArena').then((m) => m.TurbineLabArena)),
  generator: dynamic(() => import('../generator/GeneratorLabArena').then((m) => m.GeneratorLabArena)),
  'cooling-tower': dynamic(() => import('../coolingTower/CoolingTowerLabArena').then((m) => m.CoolingTowerLabArena)),
};

export function LabRoute({ slug }: { slug: string }) {
  const Lab = LABS[slug];
  return Lab ? <Lab /> : null;
}
