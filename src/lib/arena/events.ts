/** Window event the 3D plant fires when a machine is tapped: the page flies the camera to it and names it. */
export const FOCUS_MACHINE_EVENT = 'processx:focus-machine';

export interface FocusMachineDetail {
  machine: 'p100' | 'v102' | 't100' | 't102';
}
