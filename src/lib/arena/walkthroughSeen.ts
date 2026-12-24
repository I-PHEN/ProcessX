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

/** When it was offered, which is when the lab was first opened here. */
export function walkthroughOfferedAt(id: string): number | null {
  const at = read()[id];
  return typeof at === 'number' ? at : null;
}

export function walkthroughOffered(id: string): boolean {
  return walkthroughOfferedAt(id) !== null;
}

export function markWalkthroughOffered(id: string): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: Date.now() }));
  } catch {
    // storage blocked: the invite may show again next time, which is harmless
  }
}
