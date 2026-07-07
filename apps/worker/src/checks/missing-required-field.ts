import { REQUIRED_FIELDS_BY_EVENT, type CanonicalEvent } from '@signaldoctor/schema';

export type CheckResult = {
  checkName: string;
  severity: 'critical' | 'warning';
  title: string;
  evidence: Record<string, unknown>;
} | null;

export function checkMissingRequiredField(event: CanonicalEvent): CheckResult {
  const required = REQUIRED_FIELDS_BY_EVENT[event.event_name];
  if (!required) return null;
  const record = event as Record<string, unknown>;
  const missing = required.filter((f) => record[f] === undefined || record[f] === null);
  if (missing.length === 0) return null;
  return {
    checkName: 'missing_required_field',
    severity: 'critical',
    title: `Campo obrigatório ausente em ${event.event_name}: ${missing.join(', ')}`,
    evidence: { event_name: event.event_name, missing },
  };
}
