/** What this device remembers about the front-door asks. Never throws: blocked storage just asks again. */
import { EMPTY_INSTALL_ASK, type InstallAskState, type WinAskState } from './rules';

const WIN_KEY = 'processx.winAsk.v1';
const INSTALL_KEY = 'processx.installAsk.v1';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? { ...fallback, ...(JSON.parse(raw) as Partial<T>) } : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked: nothing to remember
  }
}

export const readWinAsk = (): WinAskState => read(WIN_KEY, { asks: 0 });
export const writeWinAsk = (s: WinAskState): void => write(WIN_KEY, s);
export const readInstallAsk = (): InstallAskState => read(INSTALL_KEY, EMPTY_INSTALL_ASK);
export const writeInstallAsk = (s: InstallAskState): void => write(INSTALL_KEY, s);

/** UTC calendar day, e.g. "2026-12-16". */
export function todayKey(ms: number = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}
