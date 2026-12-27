import type { TrackingPlan } from '@signaldoctor/tracking-plan';

const HOUR_MS = 60 * 60_000;

export type DestinationEvalStore = {
  listUnevaluatedDestinationWindows(projectId: string): Promise<{ eventName: string; hourStart: string; total: number }[]>;
  getDestinationCount(projectId: string, eventName: string, destination: string, hourStart: string): Promise<number>;
  markDestinationWindowEvaluated(projectId: string, eventName: string, hourStart: string): Promise<void>;
  insertVolumeIncident(i: { projectId: string; checkName: string; severity: string; title: string; evidence: Record<string, unknown> }): Promise<void>;
};

export type DestinationMissing = { destination: string; total: number; seen: number; missingRate: number };

// Pure: which expected destinations were observed too rarely in one closed hour.
export function classifyMissingDestinations(
  total: number,
  seenBy: Record<string, number>,
  cfg: { destinations: string[]; max_missing_rate: number; min_events: number },
): DestinationMissing[] {
  if (total < cfg.min_events) return [];
  const out: DestinationMissing[] = [];
  for (const d of cfg.destinations) {
    const seen = Math.min(seenBy[d] ?? 0, total);
    const missingRate = 1 - seen / total;
    if (missingRate > cfg.max_missing_rate) out.push({ destination: d, total, seen, missingRate });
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
    if (new Date(w.hourStart).getTime() + HOUR_MS > nowMs) continue; // hour still open
    const seenBy: Record<string, number> = {};
    for (const d of cfg.destinations) seenBy[d] = await store.getDestinationCount(projectId, w.eventName, d, w.hourStart);
    for (const m of classifyMissingDestinations(w.total, seenBy, cfg)) {
      const pct = Math.round(m.missingRate * 100);
      await store.insertVolumeIncident({
        projectId,
        checkName: 'destination_missing',
        severity: 'high',
        title: `${m.destination} não foi observado em ${pct}% dos eventos ${w.eventName} (${m.seen} de ${m.total})`,
        evidence: {
          event_name: w.eventName, destination: m.destination, hour_start: w.hourStart,
          total: m.total, seen: m.seen, missing_rate: Number(m.missingRate.toFixed(4)), max_missing_rate: cfg.max_missing_rate,
          note: 'Observed in the browser only: ad blockers or consent can also hide a destination.',
        },
      });
      flagged += 1;
    }
    await store.markDestinationWindowEvaluated(projectId, w.eventName, w.hourStart);
  }
  return { flagged };
}
