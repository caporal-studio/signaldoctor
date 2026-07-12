export type VolumeConfig = { minSamples: number; dropThreshold: number };

export type VolumeDropResult = {
  checkName: 'volume_drop';
  severity: 'critical';
  title: string;
  evidence: Record<string, unknown>;
} | null;

export function classifyVolumeDrop(input: {
  eventName: string;
  dow: number;
  hour: number;
  hourStart: string;
  count: number;
  avgCount: number;
  sampleCount: number;
  cfg: VolumeConfig;
}): VolumeDropResult {
  const { eventName, dow, hour, hourStart, count, avgCount, sampleCount, cfg } = input;
  if (sampleCount < cfg.minSamples) return null; // still learning
  if (avgCount <= 0) return null; // no expectation
  if (count >= avgCount * cfg.dropThreshold) return null; // within threshold
  const ratio = count / avgCount;
  return {
    checkName: 'volume_drop',
    severity: 'critical',
    title: `Volume de ${eventName} despencou: ${count} nesta hora (esperado ~${Math.round(avgCount)} para dow ${dow} ${hour}h) — a tag pode ter parado de disparar`,
    evidence: { event_name: eventName, dow, hour, count, expected: avgCount, drop_ratio: ratio, hour_start: hourStart },
  };
}

export function updateBaseline(
  avgCount: number,
  sampleCount: number,
  count: number,
): { avgCount: number; sampleCount: number } {
  const n = sampleCount + 1;
  return { avgCount: avgCount + (count - avgCount) / n, sampleCount: n };
}
