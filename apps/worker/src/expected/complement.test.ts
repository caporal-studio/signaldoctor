import { describe, it, expect } from 'vitest';
import { decideComplement, processComplement, recordComplementBase, type ComplementStore, type DestinationRow } from './complement.js';

const ID = '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
const T0 = '2026-12-28T10:00:00.000Z';
const at = (ms: number) => new Date(new Date(T0).getTime() + ms).toISOString();
const ORIGIN = 'https://shop-a.com';

// In-memory twin of the SQL in db.ts: one row per (project, event_id), first side wins.
function memStore() {
  const rows = new Map<string, DestinationRow & { extra: number; reason?: string }>();
  const recorded: { projectId: string; destinations: string[] }[] = [];
  const key = (p: string, e: string) => `${p}|${e}`;
  const blank = (): DestinationRow & { extra: number } => ({
    eventName: null, hourStart: null, baseReceivedAt: null, baseOrigin: null,
    complementReceivedAt: null, complementOrigin: null, observed: [], state: 'pending', extra: 0,
  });
  const s: ComplementStore = {
    async upsertDestinationBase(i) {
      const r = rows.get(key(i.projectId, i.eventId)) ?? blank();
      if (r.baseReceivedAt) return null;
      Object.assign(r, { eventName: i.eventName, hourStart: i.hourStart, baseReceivedAt: i.receivedAt, baseOrigin: i.origin ?? null });
      rows.set(key(i.projectId, i.eventId), r);
      return { ...r };
    },
    async upsertDestinationComplement(i) {
      const k = key(i.projectId, i.complement.event_id);
      const r = rows.get(k) ?? blank();
      if (r.complementReceivedAt) { r.extra += 1; return { row: { ...r }, first: false }; }
      Object.assign(r, { complementReceivedAt: i.receivedAt, complementOrigin: i.origin ?? null, observed: i.complement.destinations });
      rows.set(k, r);
      return { row: { ...r }, first: true };
    },
    async settleDestinationEvent(p, e, state, reason) {
      const r = rows.get(key(p, e));
      if (!r || r.state !== 'pending') return false;
      r.state = state; r.reason = reason;
      return true;
    },
    async recordEventDestinations(i) { recorded.push({ projectId: i.projectId, destinations: i.destinations }); },
  };
  return { s, rows, recorded, key };
}
const complement = (destinations: string[] = ['ga4']) => ({ event_id: ID, destinations: destinations as never, ambiguous: [], partial: false });
const base = (projectId = 'project_a', ms = 0, origin: string | undefined = ORIGIN) =>
  ({ projectId, eventId: ID, eventName: 'purchase_completed', receivedAt: at(ms), origin });
const comp = (projectId = 'project_a', ms = 2_100, origin: string | undefined = ORIGIN, d?: string[]) =>
  ({ projectId, complement: complement(d), receivedAt: at(ms), origin });

describe('decideComplement', () => {
  const row = (b: number | null, c: number | null, bo = ORIGIN, co: string | null = ORIGIN): DestinationRow => ({
    eventName: 'e', hourStart: T0, baseReceivedAt: b === null ? null : at(b), baseOrigin: bo,
    complementReceivedAt: c === null ? null : at(c), complementOrigin: co, observed: [], state: 'pending',
  });
  it('waits until both sides are in', () => {
    expect(decideComplement(row(0, null)).kind).toBe('wait');
    expect(decideComplement(row(null, 0)).kind).toBe('wait');
  });
  it('applies within 4 s + 30 s of the base, in either order', () => {
    expect(decideComplement(row(0, 34_000)).kind).toBe('apply');
    expect(decideComplement(row(34_000, 0)).kind).toBe('apply');
  });
  it('ignores a complement past the window, and a base that came too late after it', () => {
    expect(decideComplement(row(0, 34_001))).toEqual({ kind: 'ignore', reason: 'late' });
    expect(decideComplement(row(34_001, 0))).toEqual({ kind: 'ignore', reason: 'base_late' });
  });
  it('ignores a complement from another origin, or with none, when the base had one', () => {
    expect(decideComplement(row(0, 2_000, ORIGIN, 'https://evil.example'))).toEqual({ kind: 'ignore', reason: 'origin_mismatch' });
    expect(decideComplement(row(0, 2_000, ORIGIN, null))).toEqual({ kind: 'ignore', reason: 'origin_mismatch' });
  });
});

describe('pairing the base event and its complement', () => {
  it('applies a complement that arrives after the base, once', async () => {
    const m = memStore();
    await recordComplementBase(base(), m.s);
    expect((await processComplement(comp(), m.s)).result).toBe('applied');
    expect(m.recorded).toEqual([{ projectId: 'project_a', destinations: ['ga4'] }]);
  });
  it('applies a complement that arrives before the base (out-of-order queue)', async () => {
    const m = memStore();
    expect((await processComplement(comp('project_a', 0), m.s)).result).toBe('pending');
    expect((await recordComplementBase(base('project_a', 1_000), m.s)).result).toBe('applied');
    expect(m.recorded).toHaveLength(1);
  });
  it('ignores a second complement for the same event_id, whatever it says', async () => {
    const m = memStore();
    await recordComplementBase(base(), m.s);
    await processComplement(comp('project_a', 2_100, ORIGIN, ['ga4']), m.s);
    expect((await processComplement(comp('project_a', 2_200, ORIGIN, ['ga4', 'meta']), m.s)).result).toBe('ignored:duplicate');
    expect(m.recorded).toEqual([{ projectId: 'project_a', destinations: ['ga4'] }]);
    expect(m.rows.get(m.key('project_a', ID))!.extra).toBe(1);
  });
  it('does not count a replayed base event twice', async () => {
    const m = memStore();
    expect((await recordComplementBase(base(), m.s)).recorded).toBe(true);
    expect((await recordComplementBase(base('project_a', 500), m.s)).recorded).toBe(false);
  });
  it('ignores a late complement and counts nothing from it', async () => {
    const m = memStore();
    await recordComplementBase(base(), m.s);
    expect((await processComplement(comp('project_a', 40_000), m.s)).result).toBe('ignored:late');
    expect(m.recorded).toHaveLength(0);
  });
  it('ignores a complement sent from another site', async () => {
    const m = memStore();
    await recordComplementBase(base(), m.s);
    expect((await processComplement(comp('project_a', 2_100, 'https://evil.example'), m.s)).result).toBe('ignored:origin_mismatch');
    expect(m.recorded).toHaveLength(0);
  });
  it('keeps projects apart: a complement under another project never touches this event', async () => {
    const m = memStore();
    await recordComplementBase(base('project_a'), m.s);
    expect((await processComplement(comp('project_b'), m.s)).result).toBe('pending');
    expect(m.rows.get(m.key('project_a', ID))!.state).toBe('pending');
    expect(m.recorded).toHaveLength(0);
  });
  it('applies an empty complement without recording any destination', async () => {
    const m = memStore();
    await recordComplementBase(base(), m.s);
    expect((await processComplement(comp('project_a', 2_100, ORIGIN, []), m.s)).result).toBe('applied');
    expect(m.recorded).toHaveLength(0);
  });
});
