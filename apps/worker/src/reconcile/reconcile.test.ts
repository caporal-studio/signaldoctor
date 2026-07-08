import { describe, it, expect } from 'vitest';
import { reconcileArrival } from './reconcile.js';
import type { ReconRecord, ReconSettings, ReconStatus } from './types.js';
import type { EventJob } from '../process.js';

const settings: ReconSettings = {
  backendIsSourceOfTruth: false,
  reconciliationWindowMinutes: 60,
  valueMismatchTolerance: 0.01,
};

function makeStore(mergedAfterUpsert: ReconRecord) {
  const statuses: { orderId: string; status: ReconStatus }[] = [];
  const store = {
    getProjectSettings: async () => settings,
    upsertReconciliationSide: async () => mergedAfterUpsert,
    setReconciliationStatus: async (_p: string, orderId: string, status: ReconStatus) => {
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

  it('when only this side present within window, returns null but still records status', async () => {
    const merged: ReconRecord = {
      orderId: 'o1', backendValue: 249.9, browserValue: null,
      hasBackend: true, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z',
    };
    const { store, statuses } = makeStore(merged);
    const r = await reconcileArrival(purchaseJob('backend', 249.9), 'evt-1', store, '2026-07-08T10:05:00.000Z');
    expect(r).toBeNull();
    // status persisted reflects the current (pending) classification derivation
    expect(statuses.length).toBe(1);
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
