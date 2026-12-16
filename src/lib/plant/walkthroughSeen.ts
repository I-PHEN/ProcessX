/** Whether "Start with Gibbs" has been offered on this device, per plant. Offered once, ever. */
const KEY = 'processx.walkthrough.v1';

function read(): Record<string, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function walkthroughOffered(plantId: string): boolean {
  return typeof read()[plantId] === 'number';
}

export function markWalkthroughOffered(plantId: string): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...read(), [plantId]: Date.now() }));
  } catch {
    // storage blocked: the invite may show again next time, which is harmless
  }
}
