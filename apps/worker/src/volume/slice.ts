import { windowStart } from '../fieldstats/bucket.js';

export function hourStart(iso: string): string {
  return windowStart(iso, 60);
}

export function sliceOf(hourStartIso: string): { dow: number; hour: number } {
  const d = new Date(hourStartIso);
  return { dow: d.getUTCDay(), hour: d.getUTCHours() };
}
