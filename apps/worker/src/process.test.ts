import { describe, it, expect } from 'vitest';
import { processEvent, type Store, type IncidentRow } from './process.js';
import type { EventJob } from '../../collector/src/queue.js';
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

function fakeStore(prior: { order_id: string; received_at: string } | null): {
  store: Store;
  incidents: IncidentRow[];
  lookups: Parameters<Store['findRecentByOrderId']>[];
} {
  const incidents: IncidentRow[] = [];
  const lookups: Parameters<Store['findRecentByOrderId']>[] = [];
  const store: Store = {
    insertEvent: async () => 'evt-1',
    findRecentByOrderId: async (...args) => { lookups.push(args); return prior; },
    insertIncident: async (i) => { incidents.push(i); },
    getProjectSettings: async () => ({
      backendIsSourceOfTruth: false,
      reconciliationWindowMinutes: 60,
    }),
    upsertReconciliationSide: async ({ matchKey, side, fields }) => ({
      matchKey,
      backendFields: side === 'backend' ? fields : null,
      browserFields: side === 'browser' ? fields : null,
      hasBackend: side === 'backend',
      hasBrowser: side === 'browser',
      firstSeenAt: '2026-07-07T10:00:00.000Z',
    }),
    setReconciliationStatus: async () => {},
    resolveReconIncident: async () => {},
    recordDiscovery: async () => {},
    recordFieldStats: async () => {},
    pruneFieldStats: async () => {},
    recordHourlyEvent: async () => {},
    pruneVolumeData: async () => {},
    recordEventDestinations: async () => {},
    recordDestinationWindow: async () => {},
    pruneEventDestinations: async () => {},
    upsertDestinationBase: async () => null,
    upsertDestinationComplement: async () => { throw new Error('not used'); },
    settleDestinationEvent: async () => false,
  };
  return { store, incidents, lookups };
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
    const r = await processEvent(job, store, plan);
    expect(r.eventId).toBe('evt-1');
    expect(incidents).toHaveLength(0);
  });

  it('creates a duplicate incident when a prior order exists in-window', async () => {
    const { store, incidents } = fakeStore({ order_id: 'o1', received_at: '2026-07-07T10:00:00.000Z' });
    const r = await processEvent(job, store, plan);
    expect(r.incidents).toBe(1);
    expect(incidents[0].checkName).toBe('duplicate_event');
  });

  it('looks up prior events of the same source and event name only', async () => {
    const { store, lookups } = fakeStore(null);
    await processEvent({ ...job, event: { ...job.event, source: 'backend' } }, store, plan);
    expect(lookups[0][3]).toEqual({ eventName: 'purchase_completed', source: 'backend' });
  });

  it('creates a missing-field incident when a required field is absent per the plan', async () => {
    const { store, incidents } = fakeStore(null);
    const bad: EventJob = { ...job, event: { ...job.event, value: undefined } };
    await processEvent(bad, store, plan);
    expect(incidents.some((i) => i.checkName === 'missing_required_field')).toBe(true);
  });

  it('counts browser events of an event with expected_destinations, not backend ones', async () => {
    const windows: string[] = [];
    const { store } = fakeStore(null);
    store.recordDestinationWindow = async (i) => { windows.push(i.eventName); };
    const withExpected: TrackingPlan = { ...plan, events: { ...plan.events, purchase_completed: {
      ...plan.events.purchase_completed, expected_destinations: { destinations: ['ga4'], max_missing_rate: 0.3, min_events: 20 } } } };
    await processEvent({ ...job, event: { ...job.event, source: 'browser' } }, store, withExpected);
    await processEvent({ ...job, event: { ...job.event, source: 'backend' } }, store, withExpected);
    await processEvent({ ...job, event: { ...job.event, source: 'browser' } }, store, plan);
    expect(windows).toEqual(['purchase_completed']);
  });

  it('records sanitized destinations when the event carries them', async () => {
    const calls: { destinations: string[] }[] = [];
    const { store } = fakeStore(null);
    store.recordEventDestinations = async (input) => { calls.push({ destinations: input.destinations }); };
    const job: EventJob = {
      projectId: 'project_local',
      receivedAt: '2026-07-13T10:00:00.500Z',
      event: { event_name: 'purchase', event_type: 'conversion', timestamp: '2026-07-13T10:00:00.000Z', destination: ['ga4', 'meta', 'ga4', 42] } as unknown as EventJob['event'],
    };
    await processEvent(job, store, { events: {}, webhooks: {} });
    expect(calls).toHaveLength(1);
    expect(calls[0].destinations.sort()).toEqual(['ga4', 'meta']);
  });

  it('hands a browser event with an event_id to the complement pairing, not to the legacy count', async () => {
    const bases: string[] = [];
    const windows: { correlated?: boolean }[] = [];
    const legacy: string[][] = [];
    const { store } = fakeStore(null);
    let seen = false;
    store.upsertDestinationBase = async (i) => {
      bases.push(i.eventId);
      if (seen) return null; // a replay of the same event_id
      seen = true;
      return { eventName: i.eventName, hourStart: i.hourStart, baseReceivedAt: i.receivedAt, baseOrigin: i.origin ?? null,
        complementReceivedAt: null, complementOrigin: null, observed: [], state: 'pending' };
    };
    store.recordDestinationWindow = async (i) => { windows.push({ correlated: i.correlated }); };
    store.recordEventDestinations = async (i) => { legacy.push(i.destinations); };
    const withExpected: TrackingPlan = { ...plan, events: { ...plan.events, purchase_completed: {
      ...plan.events.purchase_completed, expected_destinations: { destinations: ['ga4'], max_missing_rate: 0.3, min_events: 20 } } } };
    const id = '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
    const ev = { ...job, origin: 'https://shop-a.com', event: { ...job.event, source: 'browser', event_id: id, destination: ['ga4'] } } as EventJob;
    await processEvent(ev, store, withExpected);
    await processEvent(ev, store, withExpected);
    expect(bases).toEqual([id, id]);
    expect(windows).toEqual([{ correlated: true }]); // the replay is not counted
    expect(legacy).toEqual([]); // destinations come from the complement, never from the event body
  });
});
