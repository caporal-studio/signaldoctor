import { describe, it, expect } from 'vitest';
import { formatIncidentTitle, type IncidentRow } from './queries.js';

describe('formatIncidentTitle', () => {
  it('prefixes critical incidents with a marker', () => {
    const row: IncidentRow = {
      id: 'i1',
      check_name: 'duplicate_event',
      severity: 'critical',
      title: 'Evento duplicado: order_id o1',
      status: 'open',
      last_seen: '2026-07-07T10:00:00Z',
      evidence: { order_id: 'o1' },
    };
    expect(formatIncidentTitle(row)).toMatch(/^\[CRÍTICO\]/);
  });

  it('prefixes warnings differently', () => {
    const row: IncidentRow = {
      id: 'i2',
      check_name: 'x',
      severity: 'warning',
      title: 'aviso',
      status: 'open',
      last_seen: '2026-07-07T10:00:00Z',
      evidence: {},
    };
    expect(formatIncidentTitle(row)).toMatch(/^\[AVISO\]/);
  });
});
