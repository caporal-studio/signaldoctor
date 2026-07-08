import { describe, it, expect } from 'vitest';
import { runSweep } from './sweep.js';
import type { ReconRecord, ReconSettings, ReconStatus, IncidentInput } from './sweep.js';

const settings: ReconSettings = {
  backendIsSourceOfTruth: false,
  reconciliationWindowMinutes: 60,
  valueMismatchTolerance: 0.01,
};

function makeStore(records: ReconRecord[]) {
  const incidents: IncidentInput[] = [];
  const statuses: { orderId: string; status: ReconStatus }[] = [];
  const store = {
    getProjectSettings: async () => settings,
    listUnresolvedReconciliations: async () => records,
    setReconciliationStatus: async (_p: string, orderId: string, status: ReconStatus) => {
      statuses.push({ orderId, status });
    },
    insertReconIncident: async (i: IncidentInput) => { incidents.push(i); },
  };
  return { store, incidents, statuses };
}

const backendOnly: ReconRecord = {
  orderId: 'o1', backendValue: 249.9, browserValue: null,
  hasBackend: true, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z',
};

describe('runSweep', () => {
  it('flags a backend orphan after the window and sets terminal status', async () => {
    const { store, incidents, statuses } = makeStore([backendOnly]);
    const r = await runSweep('project_local', store, '2026-07-08T11:30:00.000Z'); // 90m later
    expect(r.flagged).toBe(1);
    expect(incidents[0].checkName).toBe('reconcile_orphan_backend');
    expect(statuses.at(-1)).toEqual({ orderId: 'o1', status: 'orphan_backend' });
  });

  it('does not flag within the window', async () => {
    const { store, incidents } = makeStore([backendOnly]);
    const r = await runSweep('project_local', store, '2026-07-08T10:30:00.000Z'); // 30m later
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
  });

  it('does not flag a browser orphan when the lock is off', async () => {
    const browserOnly: ReconRecord = { ...backendOnly, hasBackend: false, hasBrowser: true, backendValue: null, browserValue: 249.9 };
    const { store, incidents } = makeStore([browserOnly]);
    const r = await runSweep('project_local', store, '2026-07-08T11:30:00.000Z');
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
  });
});
