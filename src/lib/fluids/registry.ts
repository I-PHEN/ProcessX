/** Every fluid a pipe can carry. A new one (natural gas next) is one file and one line here. */
import { AROMATICS } from './aromatics';
import { PO_MIXTURE } from './poMixture';
import type { Fluid } from './types';
import { WATER } from './water';

export const FLUIDS: readonly Fluid[] = [WATER, PO_MIXTURE, AROMATICS];

const BY_ID = new Map(FLUIDS.map((f) => [f.id, f]));

export function getFluid(id: string): Fluid {
  const f = BY_ID.get(id);
  if (!f) throw new Error(`There is no fluid called "${id}". Known: ${FLUIDS.map((x) => x.id).join(', ')}.`);
  return f;
}
