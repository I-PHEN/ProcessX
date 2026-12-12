/** Window event a 3D scene fires to ask the page to open a unit's own lab (the canvas has no router). */
export const OPEN_LAB_EVENT = 'processx:open-lab';

export interface OpenLabDetail {
  slug: string;
}
