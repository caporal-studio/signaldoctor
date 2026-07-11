import type { TrackingPlan } from '@signaldoctor/tracking-plan';
import { classifyFieldBreak } from './classify.js';

const MIN_VOLUME = Number(process.env.FIELD_MIN_VOLUME ?? 30);
const JUMP_FACTOR = Number(process.env.FIELD_JUMP_FACTOR ?? 2);

export type FieldWindowRow = {
  eventName: string;
  field: string;
  windowStart: string;
  total: number;
  missing: number;
};

export type FieldEvalStore = {
  listClosedUnalertedWindows(projectId: string, nowIso: string): Promise<FieldWindowRow[]>;
  getPreviousWindowRate(
    projectId: string,
    eventName: string,
    field: string,
    prevWindowStart: string,
  ): Promise<number>;
  markWindowAlerted(
    projectId: string,
    eventName: string,
    field: string,
    windowStart: string,
  ): Promise<void>;
  insertFieldIncident(i: {
    projectId: string;
    checkName: string;
    severity: string;
    title: string;
    evidence: Record<string, unknown>;
  }): Promise<void>;
};

export async function runFieldEvaluation(
  projectId: string,
  store: FieldEvalStore,
  plan: TrackingPlan,
  nowIso: string,
): Promise<{ flagged: number }> {
  const rows = await store.listClosedUnalertedWindows(projectId, nowIso);
  let flagged = 0;
  for (const row of rows) {
    const spec = plan.events[row.eventName];
    const mon = spec?.monitor_fields?.find((m) => m.field === row.field);
    if (!spec || !mon) {
      // No longer monitored → mark alerted so it's not re-scanned.
      await store.markWindowAlerted(projectId, row.eventName, row.field, row.windowStart);
      continue;
    }
    const size = spec.window_minutes * 60_000;
    // A window is closed only once window_start + window_minutes <= now. Until then it is still
    // accumulating events — do NOT evaluate (would under-count) and do NOT mark alerted (so it is
    // re-considered on a later cycle once it truly closes). The store may return open windows
    // because it does not know each event's window_minutes.
    const windowEndMs = new Date(row.windowStart).getTime() + size;
    if (windowEndMs > new Date(nowIso).getTime()) continue;
    const prevStart = new Date(new Date(row.windowStart).getTime() - size).toISOString();
    const previousRate = await store.getPreviousWindowRate(
      projectId,
      row.eventName,
      row.field,
      prevStart,
    );
    const result = classifyFieldBreak({
      eventName: row.eventName,
      field: row.field,
      windowStart: row.windowStart,
      current: { total: row.total, missing: row.missing },
      previousRate,
      cfg: { maxMissingRate: mon.max_missing_rate, minVolume: MIN_VOLUME, jumpFactor: JUMP_FACTOR },
    });
    if (result) {
      await store.insertFieldIncident({
        projectId,
        checkName: result.checkName,
        severity: result.severity,
        title: result.title,
        evidence: result.evidence,
      });
      flagged += 1;
    }
    await store.markWindowAlerted(projectId, row.eventName, row.field, row.windowStart);
  }
  return { flagged };
}
