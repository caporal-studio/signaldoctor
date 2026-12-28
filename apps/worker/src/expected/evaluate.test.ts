import { describe, it, expect } from 'vitest';
import { classifyMissingDestinations, runDestinationEvaluation, type DestinationEvalStore } from './evaluate.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

const cfg = { destinations: ['ga4', 'meta'], max_missing_rate: 0.3, min_events: 20 };

const c = (seen: number, denominator: number) => ({ seen, denominator });
describe('classifyMissingDestinations', () => {
  it('flags a destination seen on too few events, not one within the tolerance', () => {
    const r = classifyMissingDestinations({ ga4: c(50, 100), meta: c(80, 100) }, cfg);
    expect(r).toEqual([{ destination: 'ga4', denominator: 100, seen: 50, missingRate: 0.5 }]);
  });
  it('does nothing below min_events, counted on the denominator', () => {
    expect(classifyMissingDestinations({ ga4: c(0, 10), meta: c(0, 10) }, cfg)).toEqual([]);
  });
  it('treats a destination never observed as 100% missing', () => {
    expect(classifyMissingDestinations({ ga4: c(0, 40), meta: c(0, 40) }, cfg).map((m) => m.missingRate)).toEqual([1, 1]);
  });
});

const plan: TrackingPlan = {
  events: { purchase_completed: { window_minutes: 15, expected_destinations: cfg as never } },
  webhooks: {},
};

type Corr = { applied: number; seen: Record<string, number>; unknown: Record<string, number> };
function store(
  windows: { eventName: string; hourStart: string; total: number; correlatedTotal?: number }[],
  counts: Record<string, number>,
  corr: Corr = { applied: 0, seen: {}, unknown: {} },
) {
  const incidents: { title: string; evidence: Record<string, unknown> }[] = [];
  const evaluated: string[] = [];
  const s: DestinationEvalStore = {
    listUnevaluatedDestinationWindows: async () => windows,
    getDestinationCount: async (_p, e, d, h) => counts[`${e}|${d}|${h}`] ?? 0,
    getCorrelatedStats: async () => corr,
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
    expect(incidents[0].evidence).toMatchObject({ destination: 'ga4', seen: 10, denominator: 40, total: 40, eligible: 40, coverage: 1 });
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
  it('waits for the margin after the hour closes before judging it', async () => {
    const h = '2026-12-27T10:00:00.000Z';
    const { s, incidents, evaluated } = store([{ eventName: 'purchase_completed', hourStart: h, total: 40 }], {});
    await runDestinationEvaluation('p', s, plan, '2026-12-27T11:00:20.000Z');
    expect(incidents).toHaveLength(0);
    expect(evaluated).toHaveLength(0);
  });
  it('leaves unknown results out of the denominator instead of counting them as missing', async () => {
    const h = '2026-12-27T10:00:00.000Z';
    // 40 correlated events: ga4 seen on 30, 10 ambiguous for ga4. Not missing: 30 of 30.
    const { s, incidents } = store([{ eventName: 'purchase_completed', hourStart: h, total: 0, correlatedTotal: 40 }],
      { [`purchase_completed|ga4|${h}`]: 30, [`purchase_completed|meta|${h}`]: 40 },
      { applied: 40, seen: { ga4: 30, meta: 40 }, unknown: { ga4: 10, meta: 0 } });
    await runDestinationEvaluation('p', s, plan, '2026-12-27T12:00:00.000Z');
    expect(incidents).toHaveLength(0);
  });
  it('raises no alert when too many results are unknown to reach min_events', async () => {
    const h = '2026-12-27T10:00:00.000Z';
    const { s, incidents } = store([{ eventName: 'purchase_completed', hourStart: h, total: 0, correlatedTotal: 40 }],
      { [`purchase_completed|meta|${h}`]: 40 },
      { applied: 40, seen: { ga4: 0, meta: 40 }, unknown: { ga4: 25, meta: 0 } });
    await runDestinationEvaluation('p', s, plan, '2026-12-27T12:00:00.000Z');
    expect(incidents).toHaveLength(0); // ga4: denominator 15 < 20
  });
  it('counts events without a complement as not eligible and reports coverage', async () => {
    const h = '2026-12-27T10:00:00.000Z';
    // 50 correlated, only 40 complements applied; ga4 seen on 10 of them.
    const { s, incidents } = store([{ eventName: 'purchase_completed', hourStart: h, total: 0, correlatedTotal: 50 }],
      { [`purchase_completed|ga4|${h}`]: 10, [`purchase_completed|meta|${h}`]: 40 },
      { applied: 40, seen: { ga4: 10, meta: 40 }, unknown: { ga4: 0, meta: 0 } });
    await runDestinationEvaluation('p', s, plan, '2026-12-27T12:00:00.000Z');
    expect(incidents).toHaveLength(1);
    expect(incidents[0].evidence).toMatchObject({ destination: 'ga4', seen: 10, denominator: 40, total: 50, eligible: 40, unknown: 10, coverage: 0.8, complements_received: 0.8 });
  });
  it('reports coverage per destination: eligible is that destination\'s denominator', async () => {
    const h = '2026-12-27T10:00:00.000Z';
    // 32 correlated, 30 complements; meta ambiguous on 5 → meta eligible 25 of 32.
    const { s, incidents } = store([{ eventName: 'purchase_completed', hourStart: h, total: 0, correlatedTotal: 32 }],
      { [`purchase_completed|ga4|${h}`]: 30, [`purchase_completed|meta|${h}`]: 10 },
      { applied: 30, seen: { ga4: 30, meta: 10 }, unknown: { ga4: 0, meta: 5 } });
    await runDestinationEvaluation('p', s, plan, '2026-12-27T12:00:00.000Z');
    expect(incidents[0].evidence).toMatchObject({ destination: 'meta', seen: 10, denominator: 25, eligible: 25,
      unknown: 7, total: 32, coverage: 0.7813, complements_received: 0.9375 });
  });
  it('mixes older SDK events (destinations inside the event) with correlated ones', async () => {
    const h = '2026-12-27T10:00:00.000Z';
    // 20 legacy events, ga4 on all; 20 correlated, ga4 on 0 → 20 of 40 = 50% missing.
    const { s, incidents } = store([{ eventName: 'purchase_completed', hourStart: h, total: 20, correlatedTotal: 20 }],
      { [`purchase_completed|ga4|${h}`]: 20, [`purchase_completed|meta|${h}`]: 40 },
      { applied: 20, seen: { ga4: 0, meta: 20 }, unknown: { ga4: 0, meta: 0 } });
    await runDestinationEvaluation('p', s, plan, '2026-12-27T12:00:00.000Z');
    expect(incidents[0].evidence).toMatchObject({ destination: 'ga4', seen: 20, denominator: 40 });
  });
});
