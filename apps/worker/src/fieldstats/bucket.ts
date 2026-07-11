export function windowStart(receivedAtIso: string, windowMinutes: number): string {
  const ms = new Date(receivedAtIso).getTime();
  const size = windowMinutes * 60_000;
  return new Date(Math.floor(ms / size) * size).toISOString();
}

export function isFieldMissing(event: Record<string, unknown>, field: string): boolean {
  const v = event[field];
  return v === undefined || v === null;
}
