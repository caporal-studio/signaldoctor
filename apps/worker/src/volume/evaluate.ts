import type { TrackingPlan } from '@signaldoctor/tracking-plan';
import { classifyVolumeDrop, updateBaseline } from './classify.js';
import { sliceOf } from './slice.js';

const HOUR_MS = 60 * 60_000;

export type VolumeEvalStore = {
  listUnevaluatedHours(projectId: string): Promise<{ eventName: string; hourStart: string; count: number }[]>;
  getBaseline(projectId: string, eventName: string, dow: number, hour: number): Promise<{ avgCount: number; sampleCount: number }>;
  upsertBaseline(projectId: string, eventName: string, dow: number, hour: number, avgCount: number, sampleCount: number): Promise<void>;
  markHourEvaluated(projectId: string, eventName: string, hourStart: string): Promise<void>;
  insertVolumeIncident(i: { projectId: string; checkName: string; severity: string; title: string; evidence: Record<string, unknown> }): Promise<void>;
};

export async function runVolumeEvaluation(
  projectId: string,
  store: VolumeEvalStore,
  plan: TrackingPlan,
  nowIso: string,
): Promise<{ flagged: number }> {
  const hours = await store.listUnevaluatedHours(projectId);
  const nowMs = new Date(nowIso).getTime();
  let flagged = 0;
  for (const h of hours) {
    const spec = plan.events[h.eventName];
    const mv = spec?.monitor_volume;
    if (!spec || !mv) {
      await store.markHourEvaluated(projectId, h.eventName, h.hourStart);
      continue;
    }
    // Closed only when hour_start + 60min <= now. Still-open → skip WITHOUT marking.
    if (new Date(h.hourStart).getTime() + HOUR_MS > nowMs) continue;

    const { dow, hour } = sliceOf(h.hourStart);
    const baseline = await store.getBaseline(projectId, h.eventName, dow, hour);
    // EVALUATE against the baseline that does NOT include this hour.
    const result = classifyVolumeDrop({
      eventName: h.eventName, dow, hour, hourStart: h.hourStart,
      count: h.count, avgCount: baseline.avgCount, sampleCount: baseline.sampleCount,
      cfg: { minSamples: mv.min_samples, dropThreshold: mv.drop_threshold },
    });
    if (result) {
      await store.insertVolumeIncident({ projectId, checkName: result.checkName, severity: result.severity, title: result.title, evidence: result.evidence });
      flagged += 1;
    }
    // INCORPORATE after evaluating.
    const next = updateBaseline(baseline.avgCount, baseline.sampleCount, h.count);
    await store.upsertBaseline(projectId, h.eventName, dow, hour, next.avgCount, next.sampleCount);
    await store.markHourEvaluated(projectId, h.eventName, h.hourStart);
  }
  return { flagged };
}
