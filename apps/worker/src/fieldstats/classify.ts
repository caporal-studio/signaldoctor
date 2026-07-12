export type FieldBreakConfig = { maxMissingRate: number; minVolume: number; jumpFactor: number };
export type WindowStat = { total: number; missing: number };
export type FieldBreakResult = {
  checkName: 'field_break';
  severity: 'critical' | 'warning';
  title: string;
  evidence: Record<string, unknown>;
} | null;

export function classifyFieldBreak(input: {
  eventName: string;
  field: string;
  windowStart: string;
  current: WindowStat;
  previousRate: number;
  cfg: FieldBreakConfig;
}): FieldBreakResult {
  const { eventName, field, windowStart, current, previousRate, cfg } = input;
  if (current.total < cfg.minVolume) return null;
  const r = current.missing / current.total;
  if (r <= cfg.maxMissingRate) return null;
  const jumped = previousRate === 0 ? r > cfg.maxMissingRate : r >= previousRate * cfg.jumpFactor;
  if (!jumped) return null;
  return {
    checkName: 'field_break',
    severity: 'critical',
    title: `Campo ${field} quebrou em ${eventName}: ${(r * 100).toFixed(0)}% ausente (antes ${(previousRate * 100).toFixed(0)}%)`,
    evidence: { event_name: eventName, field, current_rate: r, previous_rate: previousRate, total: current.total, window_start: windowStart },
  };
}
