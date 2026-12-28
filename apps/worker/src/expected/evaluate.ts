import type { TrackingPlan } from '@signaldoctor/tracking-plan';
import { MAX_SKEW_MS } from './complement.js';

const HOUR_MS = 60 * 60_000;
// After the hour closes, wait for the last complements (window + margin) and for the queue.
const CLOSE_MARGIN_MS = MAX_SKEW_MS + Number(process.env.DESTINATION_EVAL_MARGIN_MS ?? 120_000);

export type DestinationWindow = { eventName: string; hourStart: string; total: number; correlatedTotal?: number };

export type DestinationEvalStore = {
  listUnevaluatedDestinationWindows(projectId: string): Promise<DestinationWindow[]>;
  getDestinationCount(projectId: string, eventName: string, destination: string, hourStart: string): Promise<number>;
  getCorrelatedStats(projectId: string, eventName: string, hourStart: string, destinations: string[]): Promise<{
    applied: number; seen: Record<string, number>; unknown: Record<string, number>;
  }>;
  markDestinationWindowEvaluated(projectId: string, eventName: string, hourStart: string): Promise<void>;
  insertVolumeIncident(i: { projectId: string; checkName: string; severity: string; title: string; evidence: Record<string, unknown> }): Promise<void>;
};

export type DestinationCount = { seen: number; denominator: number };
export type DestinationMissing = { destination: string; seen: number; denominator: number; missingRate: number };

// Pure: which expected destinations were observed on too few of the events that could show them.
// The denominator leaves out events whose result for that destination is unknown (ambiguous hit,
// page closed before the window ended, no complement); below min_events there is no alert.
export function classifyMissingDestinations(
  counts: Record<string, DestinationCount>,
  cfg: { destinations: string[]; max_missing_rate: number; min_events: number },
): DestinationMissing[] {
  const out: DestinationMissing[] = [];
  for (const d of cfg.destinations) {
    const c = counts[d] ?? { seen: 0, denominator: 0 };
    if (c.denominator < cfg.min_events) continue;
    const seen = Math.min(c.seen, c.denominator);
    const missingRate = 1 - seen / c.denominator;
    if (missingRate > cfg.max_missing_rate) out.push({ destination: d, seen, denominator: c.denominator, missingRate });
  }
  return out;
}

export async function runDestinationEvaluation(
  projectId: string,
  store: DestinationEvalStore,
  plan: TrackingPlan,
  nowIso: string,
): Promise<{ flagged: number }> {
  const windows = await store.listUnevaluatedDestinationWindows(projectId);
  const nowMs = new Date(nowIso).getTime();
  let flagged = 0;
  for (const w of windows) {
    const cfg = plan.events[w.eventName]?.expected_destinations;
    if (!cfg) {
      await store.markDestinationWindowEvaluated(projectId, w.eventName, w.hourStart);
      continue;
    }
    if (new Date(w.hourStart).getTime() + HOUR_MS + CLOSE_MARGIN_MS > nowMs) continue; // not closed yet
    const legacy = w.total; // events without an event_id: their destinations came inside the event
    const correlatedTotal = w.correlatedTotal ?? 0;
    const corr = correlatedTotal > 0
      ? await store.getCorrelatedStats(projectId, w.eventName, w.hourStart, cfg.destinations)
      : { applied: 0, seen: {} as Record<string, number>, unknown: {} as Record<string, number> };
    const counts: Record<string, DestinationCount> = {};
    for (const d of cfg.destinations) {
      // event_destinations counts both kinds; the correlated part is known exactly, the rest is legacy.
      const all = await store.getDestinationCount(projectId, w.eventName, d, w.hourStart);
      const corrSeen = corr.seen[d] ?? 0;
      const legacySeen = Math.max(0, all - corrSeen);
      counts[d] = { seen: legacySeen + corrSeen, denominator: legacy + corr.applied - (corr.unknown[d] ?? 0) };
    }
    const total = legacy + correlatedTotal;
    // Share of correlated events whose complement arrived; separate from a destination's coverage.
    const complementsReceived = correlatedTotal > 0 ? Number((corr.applied / correlatedTotal).toFixed(4)) : null;
    for (const m of classifyMissingDestinations(counts, cfg)) {
      const pct = Math.round(m.missingRate * 100);
      await store.insertVolumeIncident({
        projectId,
        checkName: 'destination_missing',
        severity: 'high',
        title: `${m.destination} não foi observado em ${pct}% dos eventos ${w.eventName} conferíveis (${m.seen} de ${m.denominator})`,
        evidence: {
          event_name: w.eventName, destination: m.destination, hour_start: w.hourStart,
          seen: m.seen, denominator: m.denominator,
          // Per destination: eligible are the events that could show it; the rest are unknown
          // (ambiguous, page closed early, no complement).
          total, eligible: m.denominator, unknown: total - m.denominator,
          coverage: total > 0 ? Number((m.denominator / total).toFixed(4)) : 0,
          complements_received: complementsReceived,
          missing_rate: Number(m.missingRate.toFixed(4)), max_missing_rate: cfg.max_missing_rate,
          note: 'Observed means the browser sent a request to that tool around the event, not that the tool processed it. Ad blockers or consent can also hide a destination. Events whose result is unknown (ambiguous, page closed early, no complement) are left out of the denominator.',
        },
      });
      flagged += 1;
    }
    await store.markDestinationWindowEvaluated(projectId, w.eventName, w.hourStart);
  }
  return { flagged };
}
