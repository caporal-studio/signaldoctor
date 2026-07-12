import { describe, it, expect } from 'vitest';
import { runVolumeEvaluation } from './evaluate.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

const plan: TrackingPlan = {
  events: { add_to_cart: { window_minutes: 15, monitor_volume: { min_samples: 2, drop_threshold: 0.4 } } },
  webhooks: {},
};

function makeStore(hours: { eventName: string; hourStart: string; count: number }[], baseline: { avgCount: number; sampleCount: number }) {
  const incidents: { checkName: string }[] = [];
  const evaluated: string[] = [];
  const baselineWrites: { avgCount: number; sampleCount: number }[] = [];
  const store = {
    listUnevaluatedHours: async () => hours,
    getBaseline: async () => baseline,
    upsertBaseline: async (_p: string, _e: string, _d: number, _h: number, avgCount: number, sampleCount: number) => { baselineWrites.push({ avgCount, sampleCount }); },
    markHourEvaluated: async (_p: string, _e: string, hs: string) => { evaluated.push(hs); },
    insertVolumeIncident: async (i: { checkName: string }) => { incidents.push(i); },
  };
  return { store, incidents, evaluated, baselineWrites };
}

// hour_start 14:00 on a Saturday; now well after close
const HS = '2026-07-11T14:00:00.000Z';
const AFTER = '2026-07-11T15:30:00.000Z';

describe('runVolumeEvaluation', () => {
  it('fires volume_drop for a closed hour far below an active baseline, then incorporates + marks', async () => {
    const { store, incidents, evaluated, baselineWrites } = makeStore([{ eventName: 'add_to_cart', hourStart: HS, count: 200 }], { avgCount: 5000, sampleCount: 10 });
    const r = await runVolumeEvaluation('p', store, plan, AFTER);
    expect(r.flagged).toBe(1);
    expect(incidents[0].checkName).toBe('volume_drop');
    expect(evaluated).toContain(HS);
    // incorporate AFTER evaluate: baseline updated with the 200-count hour
    expect(baselineWrites[0].sampleCount).toBe(11);
  });
  it('does NOT fire while learning but still incorporates + marks', async () => {
    const { store, incidents, evaluated, baselineWrites } = makeStore([{ eventName: 'add_to_cart', hourStart: HS, count: 0 }], { avgCount: 5000, sampleCount: 1 });
    const r = await runVolumeEvaluation('p', store, plan, AFTER);
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
    expect(evaluated).toContain(HS);
    expect(baselineWrites[0].sampleCount).toBe(2); // still learns
  });
  it('does NOT evaluate or mark an hour that is still OPEN', async () => {
    const OPEN_NOW = '2026-07-11T14:30:00.000Z'; // hour closes at 15:00
    const { store, incidents, evaluated } = makeStore([{ eventName: 'add_to_cart', hourStart: HS, count: 0 }], { avgCount: 5000, sampleCount: 10 });
    const r = await runVolumeEvaluation('p', store, plan, OPEN_NOW);
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
    expect(evaluated).toHaveLength(0); // NOT marked → re-considered next cycle
  });
  it('skips an event with no monitor_volume (marks it so it is not re-scanned)', async () => {
    const { store, incidents, evaluated } = makeStore([{ eventName: 'page_view', hourStart: HS, count: 0 }], { avgCount: 0, sampleCount: 0 });
    const r = await runVolumeEvaluation('p', store, plan, AFTER);
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
    expect(evaluated).toContain(HS);
  });
});
