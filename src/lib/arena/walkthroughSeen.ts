/** Whether "Start with Gibbs" has been offered on this device, per plant or lab. Offered once, ever. */
const KEY = 'processx.walkthrough.v1';

function read(): Record<string, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function walkthroughOffered(id: string): boolean {
  return typeof read()[id] === 'number';
}

export function markWalkthroughOffered(id: string): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: Date.now() }));
  } catch {
    // storage blocked: the invite may show again next time, which is harmless
  }
}
