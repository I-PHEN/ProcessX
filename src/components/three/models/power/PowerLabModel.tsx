'use client';

/** Picks the 3D model of a power station machine's own lab. The stage hands over the solved machine as it is. */
import type { CoolingTowerResult } from '@/lib/coolingTower/schema';
import type { GeneratorResult } from '@/lib/generator/schema';
import type { TurbineResult } from '@/lib/turbine/schema';
import { CoolingTowerModel } from './CoolingTower';
import { ElectricGeneratorModel } from './ElectricGenerator';
import type { LabModelProps } from './labKit';
import { SteamTurbineModel } from './SteamTurbine';

export type PowerLabMachine = 'steam-turbine' | 'electric-generator' | 'cooling-tower';

export function PowerLabModel({ machine, result, ...rest }: Omit<LabModelProps<unknown>, 'result'> & { machine: PowerLabMachine; result: unknown }) {
  // Another lab's last frame may still be on its way out when the model changes.
  if (!result) return null;
  if (machine === 'steam-turbine' && 'rows' in (result as object)) return <SteamTurbineModel {...rest} result={result as TurbineResult} />;
  if (machine === 'electric-generator' && 'leanDeg' in (result as object)) return <ElectricGeneratorModel {...rest} result={result as GeneratorResult} />;
  if (machine === 'cooling-tower' && 'wetBulbC' in (result as object)) return <CoolingTowerModel {...rest} result={result as CoolingTowerResult} />;
  return null;
}
