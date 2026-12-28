import type { DestinationComplement } from '@signaldoctor/schema';
import { hourStart } from '../volume/slice.js';

// The SDK decides 2 x its 2 s window after track() (a later event could still own a hit before
// then) and sends the complement; the server allows MARGIN more for the request to arrive. Both
// are counted between the server's own reception times, never browser clocks, so a queue that
// processes jobs late or out of order gives the same answer.
export const COMPLEMENT_WINDOW_MS = 4_000;
export const COMPLEMENT_MARGIN_MS = 30_000;
export const MAX_SKEW_MS = COMPLEMENT_WINDOW_MS + COMPLEMENT_MARGIN_MS;

export type DestinationRow = {
  eventName: string | null;
  hourStart: string | null;
  baseReceivedAt: string | null;
  baseOrigin: string | null;
  complementReceivedAt: string | null;
  complementOrigin: string | null;
  observed: string[];
  state: 'pending' | 'applied' | 'ignored';
};

export type Decision = { kind: 'wait' } | { kind: 'apply' } | { kind: 'ignore'; reason: 'late' | 'base_late' | 'origin_mismatch' };

// Pure: what to do with a base event and its complement once both sides are known.
export function decideComplement(row: DestinationRow): Decision {
  if (!row.baseReceivedAt || !row.complementReceivedAt) return { kind: 'wait' };
  const diff = new Date(row.complementReceivedAt).getTime() - new Date(row.baseReceivedAt).getTime();
  if (diff > MAX_SKEW_MS) return { kind: 'ignore', reason: 'late' };
  if (diff < -MAX_SKEW_MS) return { kind: 'ignore', reason: 'base_late' };
  // Not authentication (the token and the random event_id are): it only stops a complement sent
  // from another site, or with no Origin at all, from changing a page's event.
  if (row.baseOrigin && row.complementOrigin !== row.baseOrigin) return { kind: 'ignore', reason: 'origin_mismatch' };
  return { kind: 'apply' };
}

export type ComplementStore = {
  // Records the base side. Returns null when this event_id already had a base (a replay).
  upsertDestinationBase(i: {
    projectId: string; eventId: string; eventName: string; hourStart: string; receivedAt: string; origin?: string;
  }): Promise<DestinationRow | null>;
  // Records the complement side. first=false when one had already arrived: only the first counts.
  upsertDestinationComplement(i: {
    projectId: string; complement: DestinationComplement; receivedAt: string; origin?: string;
  }): Promise<{ row: DestinationRow; first: boolean }>;
  // Moves a pending row to applied or ignored; false if it was no longer pending.
  settleDestinationEvent(projectId: string, eventId: string, state: 'applied' | 'ignored', reason?: string): Promise<boolean>;
  recordEventDestinations(input: { projectId: string; eventName: string; hourStart: string; destinations: string[] }): Promise<void>;
};

async function settle(projectId: string, eventId: string, row: DestinationRow, store: ComplementStore): Promise<string> {
  if (row.state !== 'pending') return row.state;
  const d = decideComplement(row);
  if (d.kind === 'wait') return 'pending';
  if (d.kind === 'ignore') {
    await store.settleDestinationEvent(projectId, eventId, 'ignored', d.reason);
    return `ignored:${d.reason}`;
  }
  if (await store.settleDestinationEvent(projectId, eventId, 'applied')) {
    if (row.observed.length > 0 && row.eventName && row.hourStart) {
      await store.recordEventDestinations({ projectId, eventName: row.eventName, hourStart: row.hourStart, destinations: row.observed });
    }
    return 'applied';
  }
  return 'pending';
}

export async function processComplement(
  job: { projectId: string; complement: DestinationComplement; receivedAt: string; origin?: string },
  store: ComplementStore,
): Promise<{ result: string }> {
  const { row, first } = await store.upsertDestinationComplement(job);
  if (!first) return { result: 'ignored:duplicate' };
  return { result: await settle(job.projectId, job.complement.event_id, row, store) };
}

// Called for a browser event that carries an event_id. Returns false for a replayed event_id.
export async function recordComplementBase(
  job: { projectId: string; eventId: string; eventName: string; receivedAt: string; origin?: string },
  store: ComplementStore,
): Promise<{ recorded: boolean; result: string }> {
  const row = await store.upsertDestinationBase({ ...job, hourStart: hourStart(job.receivedAt) });
  if (!row) return { recorded: false, result: 'ignored:replayed_event_id' };
  return { recorded: true, result: await settle(job.projectId, job.eventId, row, store) };
}
