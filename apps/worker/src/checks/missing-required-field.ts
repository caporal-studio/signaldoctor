import type { CanonicalEvent } from '@signaldoctor/schema';

export type CheckResult = {
  checkName: string;
  severity: 'critical' | 'warning';
  title: string;
  evidence: Record<string, unknown>;
} | null;

export function checkMissingRequiredField(
  event: CanonicalEvent,
  requiredFields: string[] | undefined,
): CheckResult {
  if (!requiredFields || requiredFields.length === 0) return null;
  const record = event as Record<string, unknown>;
  const missing = requiredFields.filter((f) => record[f] === undefined || record[f] === null);
  if (missing.length === 0) return null;
  return {
    checkName: 'missing_required_field',
    severity: 'critical',
    title: `Campo obrigatório ausente em ${event.event_name}: ${missing.join(', ')}`,
    evidence: { event_name: event.event_name, missing },
  };
}
