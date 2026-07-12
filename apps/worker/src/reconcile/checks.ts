import { compareFields } from './compare.js';
import type { ReconRecord, ReconSettings, ReconCheckResult } from './types.js';

function windowElapsed(firstSeenAt: string, nowIso: string, minutes: number): boolean {
  const deltaMs = new Date(nowIso).getTime() - new Date(firstSeenAt).getTime();
  return deltaMs >= minutes * 60_000;
}

export function classifyReconciliation(
  rec: ReconRecord,
  settings: ReconSettings,
  nowIso: string,
): ReconCheckResult {
  if (rec.hasBackend && rec.hasBrowser) {
    const diffs = compareFields(settings.compare, rec.backendFields ?? {}, rec.browserFields ?? {});
    if (diffs.length > 0) {
      return {
        status: 'field_mismatch',
        checkName: 'reconcile_field_mismatch',
        severity: 'high',
        title: `Divergência de campos: ${rec.matchKey} (${diffs.map((d) => d.field).join(', ')})`,
        evidence: { match_key: rec.matchKey, diffs },
      };
    }
    return { status: 'matched', checkName: null, severity: 'high',
      title: `Reconciliado: ${rec.matchKey}`, evidence: { match_key: rec.matchKey } };
  }

  if (rec.hasBackend && !rec.hasBrowser) {
    if (!settings.webOriginated) return null;
    if (!windowElapsed(rec.firstSeenAt, nowIso, settings.reconciliationWindowMinutes)) return null;
    return { status: 'orphan_backend', checkName: 'reconcile_orphan_backend', severity: 'critical',
      title: `Registro sem evento de browser: ${rec.matchKey}`,
      evidence: { match_key: rec.matchKey, backend_fields: rec.backendFields, first_seen_at: rec.firstSeenAt, window_minutes: settings.reconciliationWindowMinutes } };
  }

  if (!rec.hasBackend && rec.hasBrowser) {
    if (!settings.backendIsSourceOfTruth) return null;
    if (!windowElapsed(rec.firstSeenAt, nowIso, settings.reconciliationWindowMinutes)) return null;
    return { status: 'orphan_browser', checkName: 'reconcile_orphan_browser', severity: 'high',
      title: `Evento sem registro no backend: ${rec.matchKey}`,
      evidence: { match_key: rec.matchKey, browser_fields: rec.browserFields, first_seen_at: rec.firstSeenAt } };
  }

  return null;
}
