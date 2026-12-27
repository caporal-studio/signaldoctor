import { describe, it, expect } from 'vitest';
import { classifyMissingDestinations, runDestinationEvaluation, type DestinationEvalStore } from './evaluate.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

const cfg = { destinations: ['ga4', 'meta'], max_missing_rate: 0.3, min_events: 20 };

describe('classifyMissingDestinations', () => {
  it('flags a destination seen on too few events, not one within the tolerance', () => {
    const r = classifyMissingDestinations(100, { ga4: 50, meta: 80 }, cfg);
    expect(r).toEqual([{ destination: 'ga4', total: 100, seen: 50, missingRate: 0.5 }]);
  });
  it('does nothing below min_events', () => {
    expect(classifyMissingDestinations(10, { ga4: 0, meta: 0 }, cfg)).toEqual([]);
  });
  it('treats a destination never observed as 100% missing', () => {
    expect(classifyMissingDestinations(40, {}, cfg).map((m) => m.missingRate)).toEqual([1, 1]);
  });
});

const plan: TrackingPlan = {
  events: { purchase_completed: { window_minutes: 15, expected_destinations: cfg as never } },
  webhooks: {},
};

function store(windows: { eventName: string; hourStart: string; total: number }[], counts: Record<string, number>) {
  const incidents: { title: string; evidence: Record<string, unknown> }[] = [];
  const evaluated: string[] = [];
  const s: DestinationEvalStore = {
    listUnevaluatedDestinationWindows: async () => windows,
    getDestinationCount: async (_p, e, d, h) => counts[`${e}|${d}|${h}`] ?? 0,
    markDestinationWindowEvaluated: async (_p, e, h) => { evaluated.push(`${e}|${h}`); },
    insertVolumeIncident: async (i) => { incidents.push(i); },
  };
  return { s, incidents, evaluated };
}

describe('runDestinationEvaluation', () => {
  it('raises destination_missing for a closed hour and marks it evaluated', async () => {
    const h = '2026-12-27T10:00:00.000Z';
    const { s, incidents, evaluated } = store([{ eventName: 'purchase_completed', hourStart: h, total: 40 }],
      { [`purchase_completed|ga4|${h}`]: 10, [`purchase_completed|meta|${h}`]: 39 });
    const r = await runDestinationEvaluation('p', s, plan, '2026-12-27T11:30:00.000Z');
    expect(r.flagged).toBe(1);
    expect(incidents[0].evidence).toMatchObject({ destination: 'ga4', seen: 10, total: 40 });
    expect(evaluated).toEqual([`purchase_completed|${h}`]);
  });
  it('leaves the current hour for later', async () => {
    const h = '2026-12-27T11:00:00.000Z';
    const { s, incidents, evaluated } = store([{ eventName: 'purchase_completed', hourStart: h, total: 40 }], {});
    await runDestinationEvaluation('p', s, plan, '2026-12-27T11:30:00.000Z');
    expect(incidents).toHaveLength(0);
    expect(evaluated).toHaveLength(0);
  });
  it('marks windows of events without expected_destinations as done', async () => {
    const { s, evaluated } = store([{ eventName: 'other', hourStart: '2026-12-27T09:00:00.000Z', total: 99 }], {});
    await runDestinationEvaluation('p', s, plan, '2026-12-27T11:30:00.000Z');
    expect(evaluated).toHaveLength(1);
  });
});
