/** Window event a 3D scene fires to ask the page to open a unit's own lab (the canvas has no router). */
export const OPEN_LAB_EVENT = 'processx:open-lab';

export interface OpenLabDetail {
  slug: string;
}

/** Window event the 3D plant fires when a tank is clicked: the page flies the camera to it. */
export const FOCUS_TANK_EVENT = 'processx:focus-tank';

export interface FocusTankDetail {
  tank: 't100' | 't102';
}
