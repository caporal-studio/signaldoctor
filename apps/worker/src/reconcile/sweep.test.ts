import { describe, it, expect } from 'vitest';
import { runSweep } from './sweep.js';
import type { ReconRecord, ReconStatus, IncidentInput } from './sweep.js';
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
  },
  webhooks: {},
};

const baseSettings = { backendIsSourceOfTruth: false, reconciliationWindowMinutes: 60 };

function makeStore(records: { rec: ReconRecord; eventName: string }[]) {
  const incidents: IncidentInput[] = [];
  const statuses: { key: string; status: ReconStatus }[] = [];
  const store = {
    getProjectSettings: async () => baseSettings,
    listUnresolvedReconciliations: async () => records,
    setReconciliationStatus: async (_p: string, key: string, status: ReconStatus) => {
      statuses.push({ key, status });
    },
    insertReconIncident: async (i: IncidentInput) => { incidents.push(i); },
  };
  return { store, incidents, statuses };
}

const backendOnly: ReconRecord = {
  matchKey: 'o1', backendFields: { value: 249.9, currency: 'BRL' }, browserFields: null,
  hasBackend: true, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z',
};

describe('runSweep', () => {
  it('flags a backend orphan after the window and sets terminal status', async () => {
    const { store, incidents, statuses } = makeStore([{ rec: backendOnly, eventName: 'purchase_completed' }]);
    const r = await runSweep('project_local', store, plan, '2026-07-08T11:30:00.000Z'); // 90m later
    expect(r.flagged).toBe(1);
    expect(incidents[0].checkName).toBe('reconcile_orphan_backend');
    expect(statuses.at(-1)).toEqual({ key: 'o1', status: 'orphan_backend' });
  });

  it('does not flag within the window', async () => {
    const { store, incidents } = makeStore([{ rec: backendOnly, eventName: 'purchase_completed' }]);
    const r = await runSweep('project_local', store, plan, '2026-07-08T10:30:00.000Z'); // 30m later
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
  });

  it('does not flag a browser orphan when the lock is off', async () => {
    const browserOnly: ReconRecord = { ...backendOnly, hasBackend: false, hasBrowser: true, backendFields: null, browserFields: { value: 249.9, currency: 'BRL' } };
    const { store, incidents } = makeStore([{ rec: browserOnly, eventName: 'purchase_completed' }]);
    const r = await runSweep('project_local', store, plan, '2026-07-08T11:30:00.000Z');
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
  });

  it('skips records whose event is no longer in the plan', async () => {
    const { store, incidents } = makeStore([{ rec: backendOnly, eventName: 'removed_event' }]);
    const r = await runSweep('project_local', store, plan, '2026-07-08T11:30:00.000Z');
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
  });
});
