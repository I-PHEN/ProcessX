/** Phone, tablet or laptop. On its own, so that counting a visit brings nothing else to every page. */
export const DEVICES = ['phone', 'tablet', 'laptop'] as const;
export type Device = (typeof DEVICES)[number];

export function deviceOf(userAgent: string, touchPoints = 0): Device {
  // An iPad says it is a Mac; only an iPad has a touch screen.
  if (/iPad|Tablet/i.test(userAgent) || (/Macintosh/i.test(userAgent) && touchPoints > 1)) return 'tablet';
  if (/Android/i.test(userAgent) && !/Mobile/i.test(userAgent)) return 'tablet';
  return /Android|iPhone|iPod|Mobile/i.test(userAgent) ? 'phone' : 'laptop';
}
