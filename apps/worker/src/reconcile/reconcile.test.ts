import { describe, it, expect } from 'vitest';
import { reconcileArrival } from './reconcile.js';
import { runSweep } from './sweep.js';
import type { ReconRecord, PersistedStatus } from './types.js';
import type { EventJob } from '../process.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

const plan: TrackingPlan = {
  events: {
    purchase_completed: {
      required: ['order_id', 'value', 'currency'],
      window_minutes: 15,
      reconcile: { match_key: 'order_id', web_originated: true, compare: [
        { field: 'value', mode: 'numeric', tolerance: 0.01 },
        { field: 'currency', mode: 'normalized' },
      ] },
    },
    page_view: { window_minutes: 15 },
  },
  webhooks: {},
};

const baseSettings = { backendIsSourceOfTruth: false, reconciliationWindowMinutes: 60 };

function purchaseJob(source: 'backend' | 'browser', value: number): EventJob {
  return {
    projectId: 'project_local', receivedAt: '2026-07-08T10:00:00.000Z',
    event: { event_name: 'purchase_completed', event_type: 'conversion', timestamp: '2026-07-08T10:00:00.000Z',
      order_id: 'o1', value, currency: 'BRL', source },
  };
}

function makeStore(merged: ReconRecord) {
  const statuses: { key: string; status: PersistedStatus }[] = [];
  const store = {
    getProjectSettings: async () => baseSettings,
    upsertReconciliationSide: async () => merged,
    setReconciliationStatus: async (_p: string, key: string, status: PersistedStatus) => { statuses.push({ key, status }); },
  };
  return { store, statuses };
}

describe('reconcileArrival (plan-driven)', () => {
  it('field_mismatch when both sides present and a compared field differs', async () => {
    const merged: ReconRecord = { matchKey: 'o1',
      backendFields: { value: 249.9, currency: 'BRL' }, browserFields: { value: 249.9, currency: 'USD' },
      hasBackend: true, hasBrowser: true, firstSeenAt: '2026-07-08T10:00:00.000Z' };
    const { store, statuses } = makeStore(merged);
    const r = await reconcileArrival(purchaseJob('browser', 249.9), 'evt-1', store, plan, '2026-07-08T10:00:01.000Z');
    expect(r?.checkName).toBe('reconcile_field_mismatch');
    expect(statuses.at(-1)).toEqual({ key: 'o1', status: 'field_mismatch' });
  });

  it('backend-only within window persists PENDING (regression: sweep must still find it)', async () => {
    const merged: ReconRecord = { matchKey: 'o1',
      backendFields: { value: 249.9, currency: 'BRL' }, browserFields: null,
      hasBackend: true, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z' };
    const { store, statuses } = makeStore(merged);
    const r = await reconcileArrival(purchaseJob('backend', 249.9), 'evt-1', store, plan, '2026-07-08T10:05:00.000Z');
    expect(r).toBeNull();
    expect(statuses.at(-1)).toEqual({ key: 'o1', status: 'pending' });
  });

  it('ignores events without a reconcile block in the plan', async () => {
    const merged: ReconRecord = { matchKey: '', backendFields: null, browserFields: null,
      hasBackend: false, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z' };
    const { store } = makeStore(merged);
    const pv: EventJob = { projectId: 'project_local', receivedAt: '2026-07-08T10:00:00.000Z',
      event: { event_name: 'page_view', event_type: 'navigation', timestamp: '2026-07-08T10:00:00.000Z', source: 'browser' } };
    expect(await reconcileArrival(pv, 'evt-1', store, plan, '2026-07-08T10:00:01.000Z')).toBeNull();
  });

  it('ignores an event whose match_key value is absent', async () => {
    const merged: ReconRecord = { matchKey: '', backendFields: null, browserFields: null,
      hasBackend: false, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z' };
    const { store } = makeStore(merged);
    const noOrder: EventJob = { projectId: 'project_local', receivedAt: '2026-07-08T10:00:00.000Z',
      event: { event_name: 'purchase_completed', event_type: 'conversion', timestamp: '2026-07-08T10:00:00.000Z', value: 10, currency: 'BRL', source: 'backend' } };
    expect(await reconcileArrival(noOrder, 'evt-1', store, plan, '2026-07-08T10:00:01.000Z')).toBeNull();
  });

  it('regression: a backend orphan that arrives within window IS flagged by a later sweep (persists pending, not terminal)', async () => {
    // 1. Backend order arrives within the window -> arrival persists 'pending', no incident yet.
    const merged: ReconRecord = { matchKey: 'o1',
      backendFields: { value: 249.9, currency: 'BRL' }, browserFields: null,
      hasBackend: true, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z' };
    const persisted: { key: string; status: PersistedStatus }[] = [];
    const incidents: { checkName: string }[] = [];
    let currentStatus: PersistedStatus = 'pending';
    const store = {
      getProjectSettings: async () => baseSettings,
      upsertReconciliationSide: async () => merged,
      setReconciliationStatus: async (_p: string, key: string, status: PersistedStatus) => {
        currentStatus = status;
        persisted.push({ key, status });
      },
      // Sweep sees the row only while it is non-terminal (i.e. 'pending').
      listUnresolvedReconciliations: async () =>
        currentStatus === 'pending' ? [{ rec: merged, eventName: 'purchase_completed' }] : [],
      insertReconIncident: async (i: { checkName: string }) => { incidents.push(i); },
    };

    const arrival = await reconcileArrival(purchaseJob('backend', 249.9), 'evt-1', store, plan, '2026-07-08T10:05:00.000Z');
    expect(arrival).toBeNull();
    expect(currentStatus).toBe('pending');
    expect(incidents).toHaveLength(0);

    // 2. Window elapses; sweep runs 90m after first_seen -> must flag the orphan.
    const sweep = await runSweep('project_local', store, plan, '2026-07-08T11:30:00.000Z');
    expect(sweep.flagged).toBe(1);
    expect(incidents[0].checkName).toBe('reconcile_orphan_backend');
    expect(currentStatus).toBe('orphan_backend');
    expect(persisted.some((p) => p.status === 'pending')).toBe(true);
  });
});
