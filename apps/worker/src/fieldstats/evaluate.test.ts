import { describe, it, expect } from 'vitest';
import { runFieldEvaluation } from './evaluate.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

const plan: TrackingPlan = {
  events: {
    add_to_cart: { window_minutes: 15, monitor_fields: [{ field: 'price', max_missing_rate: 0.05 }] },
  },
  webhooks: {},
};

function makeStore(
  windows: { eventName: string; field: string; windowStart: string; total: number; missing: number }[],
  prevRate: number,
) {
  const incidents: { checkName: string }[] = [];
  const alerted: string[] = [];
  const store = {
    listClosedUnalertedWindows: async () => windows,
    getPreviousWindowRate: async () => prevRate,
    markWindowAlerted: async (_p: string, _e: string, _f: string, ws: string) => {
      alerted.push(ws);
    },
    insertFieldIncident: async (i: { checkName: string }) => {
      incidents.push(i);
    },
  };
  return { store, incidents, alerted };
}

describe('runFieldEvaluation', () => {
  it('flags a break, writes an incident, marks the window alerted', async () => {
    const { store, incidents, alerted } = makeStore(
      [{ eventName: 'add_to_cart', field: 'price', windowStart: '2026-07-09T14:00:00.000Z', total: 100, missing: 41 }],
      0.02,
    );
    const r = await runFieldEvaluation('project_local', store, plan, '2026-07-09T14:20:00.000Z');
    expect(r.flagged).toBe(1);
    expect(incidents[0].checkName).toBe('field_break');
    expect(alerted).toContain('2026-07-09T14:00:00.000Z');
  });

  it('marks alerted even when it does not fire (no re-evaluation)', async () => {
    const { store, incidents, alerted } = makeStore(
      [{ eventName: 'add_to_cart', field: 'price', windowStart: '2026-07-09T14:00:00.000Z', total: 100, missing: 3 }],
      0.02,
    );
    const r = await runFieldEvaluation('project_local', store, plan, '2026-07-09T14:20:00.000Z');
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
    expect(alerted).toContain('2026-07-09T14:00:00.000Z'); // still marked
  });

  it('skips a window whose event/field is no longer monitored in the plan', async () => {
    const { store, incidents } = makeStore(
      [{ eventName: 'gone_event', field: 'x', windowStart: '2026-07-09T14:00:00.000Z', total: 100, missing: 99 }],
      0,
    );
    const r = await runFieldEvaluation('project_local', store, plan, '2026-07-09T14:20:00.000Z');
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
  });

  it('does NOT evaluate or mark a window that is still OPEN (respects window_minutes)', async () => {
    // A 15-min window starting 14:00 covers events until 14:15. At 14:05 it is still OPEN.
    // It must NOT be evaluated (would under-count) and must NOT be marked alerted (so a later
    // eval, after it closes, still processes it).
    const { store, incidents, alerted } = makeStore(
      [{ eventName: 'add_to_cart', field: 'price', windowStart: '2026-07-09T14:00:00.000Z', total: 100, missing: 41 }],
      0.02,
    );
    // now = 14:05, window is 15min → closes at 14:15 → still open
    const r = await runFieldEvaluation('project_local', store, plan, '2026-07-09T14:05:00.000Z');
    expect(r.flagged).toBe(0);
    expect(incidents).toHaveLength(0);
    expect(alerted).toHaveLength(0); // NOT marked — will be re-considered next cycle
  });

  it('evaluates the window once it has actually closed (window_start + window_minutes <= now)', async () => {
    const { store, incidents, alerted } = makeStore(
      [{ eventName: 'add_to_cart', field: 'price', windowStart: '2026-07-09T14:00:00.000Z', total: 100, missing: 41 }],
      0.02,
    );
    // now = 14:16, window closed at 14:15 → evaluate + flag
    const r = await runFieldEvaluation('project_local', store, plan, '2026-07-09T14:16:00.000Z');
    expect(r.flagged).toBe(1);
    expect(incidents[0].checkName).toBe('field_break');
    expect(alerted).toContain('2026-07-09T14:00:00.000Z');
  });
});
