'use client';

/** Picks the 3D model of a power station machine's own lab. The stage hands over the solved machine as it is. */
import type { TurbineResult } from '@/lib/turbine/schema';
import type { LabModelProps } from './labKit';
import { SteamTurbineModel } from './SteamTurbine';

export type PowerLabMachine = 'steam-turbine' | 'electric-generator' | 'cooling-tower';

export function PowerLabModel({ machine, result, ...rest }: Omit<LabModelProps<unknown>, 'result'> & { machine: PowerLabMachine; result: unknown }) {
  // Another lab's last frame may still be on its way out when the model changes.
  if (!result) return null;
  if (machine === 'steam-turbine' && 'rows' in (result as object)) return <SteamTurbineModel {...rest} result={result as TurbineResult} />;
  return null;
}
