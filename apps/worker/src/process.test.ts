import { describe, it, expect } from 'vitest';
import { processEvent, type Store, type IncidentRow } from './process.js';
import type { EventJob } from '../../collector/src/queue.js';

function fakeStore(prior: { order_id: string; received_at: string } | null): {
  store: Store;
  incidents: IncidentRow[];
} {
  const incidents: IncidentRow[] = [];
  const store: Store = {
    insertEvent: async () => 'evt-1',
    findRecentByOrderId: async () => prior,
    insertIncident: async (i) => { incidents.push(i); },
    getProjectSettings: async () => ({
      backendIsSourceOfTruth: false,
      reconciliationWindowMinutes: 60,
      valueMismatchTolerance: 0.01,
    }),
    upsertReconciliationSide: async ({ orderId, side, value }) => ({
      orderId,
      backendValue: side === 'backend' ? value : null,
      browserValue: side === 'browser' ? value : null,
      hasBackend: side === 'backend',
      hasBrowser: side === 'browser',
      firstSeenAt: '2026-07-07T10:00:00.000Z',
    }),
    setReconciliationStatus: async () => {},
  };
  return { store, incidents };
}

const job: EventJob = {
  projectId: 'project_local',
  receivedAt: '2026-07-07T10:00:00.500Z',
  event: {
    event_name: 'purchase_completed',
    event_type: 'conversion',
    timestamp: '2026-07-07T10:00:00.500Z',
    order_id: 'o1',
    value: 10,
    currency: 'BRL',
    source: 'browser',
  },
};

describe('processEvent', () => {
  it('persists the event and creates no incident for a clean event', async () => {
    const { store, incidents } = fakeStore(null);
    const r = await processEvent(job, store);
    expect(r.eventId).toBe('evt-1');
    expect(incidents).toHaveLength(0);
  });

  it('creates a duplicate incident when a prior order exists in-window', async () => {
    const { store, incidents } = fakeStore({ order_id: 'o1', received_at: '2026-07-07T10:00:00.000Z' });
    const r = await processEvent(job, store);
    expect(r.incidents).toBe(1);
    expect(incidents[0].checkName).toBe('duplicate_event');
  });

  it('does not create a missing-field incident without a plan (undefined requiredFields)', async () => {
    const { store, incidents } = fakeStore(null);
    const bad: EventJob = { ...job, event: { ...job.event, value: undefined } };
    await processEvent(bad, store);
    expect(incidents.some((i) => i.checkName === 'missing_required_field')).toBe(false);
  });
});
