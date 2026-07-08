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
    const b = rec.backendValue ?? 0;
    const w = rec.browserValue ?? 0;
    const delta = Math.abs(b - w);
    if (delta > settings.valueMismatchTolerance) {
      return {
        status: 'value_mismatch',
        checkName: 'reconcile_value_mismatch',
        severity: 'high',
        title: `Divergência de receita: order_id ${rec.orderId} backend ${b} vs browser ${w}`,
        evidence: { order_id: rec.orderId, backend_value: b, browser_value: w, delta },
      };
    }
    return {
      status: 'matched',
      checkName: null,
      severity: 'high',
      title: `Reconciliado: order_id ${rec.orderId}`,
      evidence: { order_id: rec.orderId },
    };
  }

  if (rec.hasBackend && !rec.hasBrowser) {
    if (!windowElapsed(rec.firstSeenAt, nowIso, settings.reconciliationWindowMinutes)) return null;
    return {
      status: 'orphan_backend',
      checkName: 'reconcile_orphan_backend',
      severity: 'critical',
      title: `Compra sem evento de browser: order_id ${rec.orderId}`,
      evidence: {
        order_id: rec.orderId,
        backend_value: rec.backendValue,
        first_seen_at: rec.firstSeenAt,
        window_minutes: settings.reconciliationWindowMinutes,
      },
    };
  }

  if (!rec.hasBackend && rec.hasBrowser) {
    if (!settings.backendIsSourceOfTruth) return null;
    if (!windowElapsed(rec.firstSeenAt, nowIso, settings.reconciliationWindowMinutes)) return null;
    return {
      status: 'orphan_browser',
      checkName: 'reconcile_orphan_browser',
      severity: 'high',
      title: `Evento sem pedido real: order_id ${rec.orderId}`,
      evidence: { order_id: rec.orderId, browser_value: rec.browserValue, first_seen_at: rec.firstSeenAt },
    };
  }

  return null;
}
