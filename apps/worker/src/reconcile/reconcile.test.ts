import { describe, it, expect } from 'vitest';
import { reconcileArrival } from './reconcile.js';
import { runSweep } from './sweep.js';
import type { ReconRecord, ReconSettings, PersistedStatus } from './types.js';
import type { EventJob } from '../process.js';

const settings: ReconSettings = {
  backendIsSourceOfTruth: false,
  reconciliationWindowMinutes: 60,
  valueMismatchTolerance: 0.01,
};

function makeStore(mergedAfterUpsert: ReconRecord) {
  const statuses: { orderId: string; status: PersistedStatus }[] = [];
  const store = {
    getProjectSettings: async () => settings,
    upsertReconciliationSide: async () => mergedAfterUpsert,
    setReconciliationStatus: async (_p: string, orderId: string, status: PersistedStatus) => {
      statuses.push({ orderId, status });
    },
  };
  return { store, statuses };
}

function purchaseJob(source: 'backend' | 'browser', value: number): EventJob {
  return {
    projectId: 'project_local',
    receivedAt: '2026-07-08T10:00:00.000Z',
    event: {
      event_name: 'purchase_completed',
      event_type: 'conversion',
      timestamp: '2026-07-08T10:00:00.000Z',
      order_id: 'o1',
      value,
      currency: 'BRL',
      source,
    },
  };
}

describe('reconcileArrival', () => {
  it('when both sides present with mismatch, returns value_mismatch and persists status', async () => {
    const merged: ReconRecord = {
      orderId: 'o1', backendValue: 249.9, browserValue: 199.9,
      hasBackend: true, hasBrowser: true, firstSeenAt: '2026-07-08T10:00:00.000Z',
    };
    const { store, statuses } = makeStore(merged);
    const r = await reconcileArrival(purchaseJob('browser', 199.9), 'evt-1', store, '2026-07-08T10:00:01.000Z');
    expect(r?.checkName).toBe('reconcile_value_mismatch');
    expect(statuses.at(-1)).toEqual({ orderId: 'o1', status: 'value_mismatch' });
  });

  it('backend-only within window returns null and persists PENDING (not a terminal status)', async () => {
    const merged: ReconRecord = {
      orderId: 'o1', backendValue: 249.9, browserValue: null,
      hasBackend: true, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z',
    };
    const { store, statuses } = makeStore(merged);
    const r = await reconcileArrival(purchaseJob('backend', 249.9), 'evt-1', store, '2026-07-08T10:05:00.000Z');
    expect(r).toBeNull();
    // Must be 'pending', NOT 'orphan_backend'. Persisting a terminal status here would
    // hide the row from the sweep's listUnresolvedReconciliations and the orphan would
    // silently never be flagged.
    expect(statuses.at(-1)).toEqual({ orderId: 'o1', status: 'pending' });
  });

  it('regression: a backend orphan that arrives within window IS flagged by a later sweep', async () => {
    // 1. Backend order arrives within the window → arrival persists 'pending', no incident yet.
    const merged: ReconRecord = {
      orderId: 'o1', backendValue: 249.9, browserValue: null,
      hasBackend: true, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z',
    };
    const persisted: { orderId: string; status: PersistedStatus }[] = [];
    const incidents: { checkName: string }[] = [];
    let currentStatus: PersistedStatus = 'pending';
    const store = {
      getProjectSettings: async () => settings,
      upsertReconciliationSide: async () => merged,
      setReconciliationStatus: async (_p: string, orderId: string, status: PersistedStatus) => {
        currentStatus = status;
        persisted.push({ orderId, status });
      },
      // Sweep sees the row only while it is non-terminal (i.e. 'pending').
      listUnresolvedReconciliations: async () =>
        currentStatus === 'pending' ? [merged] : [],
      insertReconIncident: async (i: { checkName: string }) => { incidents.push(i); },
    };

    const arrival = await reconcileArrival(purchaseJob('backend', 249.9), 'evt-1', store, '2026-07-08T10:05:00.000Z');
    expect(arrival).toBeNull();
    expect(currentStatus).toBe('pending');
    expect(incidents).toHaveLength(0);

    // 2. Window elapses; sweep runs 90m after first_seen → must flag the orphan.
    const sweep = await runSweep('project_local', store, '2026-07-08T11:30:00.000Z');
    expect(sweep.flagged).toBe(1);
    expect(incidents[0].checkName).toBe('reconcile_orphan_backend');
    expect(currentStatus).toBe('orphan_backend');
  });

  it('ignores non-purchase events (no order to reconcile)', async () => {
    const merged: ReconRecord = {
      orderId: 'o1', backendValue: null, browserValue: null,
      hasBackend: false, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z',
    };
    const { store } = makeStore(merged);
    const pageView: EventJob = {
      projectId: 'project_local', receivedAt: '2026-07-08T10:00:00.000Z',
      event: { event_name: 'page_view', event_type: 'navigation', timestamp: '2026-07-08T10:00:00.000Z', source: 'browser' },
    };
    const r = await reconcileArrival(pageView, 'evt-1', store, '2026-07-08T10:00:01.000Z');
    expect(r).toBeNull();
  });
});
