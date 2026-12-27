import { describe, it, expect, vi, beforeEach } from 'vitest';

// Every data query must be filtered by the caller's project. This test captures the SQL and
// parameters sent to Postgres and fails if any query could read another tenant's rows.
const calls: { scope: string; sql: string; params: unknown[] }[] = [];
vi.mock('./db.js', () => ({
  scopedQuery: async (scope: string, sql: string, params: unknown[] = []) => {
    calls.push({ scope, sql, params });
    return { rows: [] };
  },
}));

const q = await import('./queries.js');

const scoped: [string, (p: string) => Promise<unknown>][] = [
  ['listIncidents', q.listIncidents],
  ['listEvents', q.listEvents],
  ['listReconciliations', q.listReconciliations],
  ['reconciliationSummary', q.reconciliationSummary],
  ['listDiscoveredEvents', q.listDiscoveredEvents],
  ['listFieldStats', q.listFieldStats],
  ['listHourlyCounts', q.listHourlyCounts],
  ['listVolumeBaseline', q.listVolumeBaseline],
  ['listEventDestinations', q.listEventDestinations],
];

beforeEach(() => { calls.length = 0; });

describe('dashboard queries are project-scoped', () => {
  for (const [name, fn] of scoped) {
    it(`${name} filters by project_id with the caller's project`, async () => {
      await fn('project_b');
      expect(calls).toHaveLength(1);
      expect(calls[0].sql).toMatch(/WHERE\s+project_id\s*=\s*\$1/);
      expect(calls[0].params).toEqual(['project_b']);
      // The row-level-security scope is the same project as the WHERE clause.
      expect(calls[0].scope).toBe('project_b');
    });
  }

  it('covers every exported query function', () => {
    const exported = Object.entries(q)
      .filter(([, v]) => typeof v === 'function' && v.constructor.name === 'AsyncFunction')
      .map(([k]) => k)
      .sort();
    expect(exported).toEqual(scoped.map(([n]) => n).sort());
  });
});
