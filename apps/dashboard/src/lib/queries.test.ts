import { describe, it, expect } from 'vitest';
import { formatIncidentTitle, formatReconStatus, missingRate, volumeDropRatio, type IncidentRow } from './queries.js';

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

describe('formatReconStatus', () => {
  it('labels each status in pt-BR', () => {
    expect(formatReconStatus('matched')).toBe('Reconciliado');
    expect(formatReconStatus('orphan_backend')).toBe('Compra sem evento de browser');
    expect(formatReconStatus('orphan_browser')).toBe('Evento sem pedido real');
    expect(formatReconStatus('field_mismatch')).toBe('Divergência de campos');
  });

  it('falls back to the raw status when unknown', () => {
    expect(formatReconStatus('weird')).toBe('weird');
  });

  it('labels field_mismatch', () => {
    expect(formatReconStatus('field_mismatch')).toBe('Divergência de campos');
  });
});

describe('missingRate', () => {
  it('computes missing/total, 0 when total 0', () => {
    expect(missingRate({ total: '100', missing: '41' })).toBeCloseTo(0.41, 5);
    expect(missingRate({ total: '0', missing: '0' })).toBe(0);
  });
});

describe('volumeDropRatio', () => {
  it('computes count/avg, 0 when avg 0', () => {
    expect(volumeDropRatio(200, 5000)).toBeCloseTo(0.04, 5);
    expect(volumeDropRatio(5, 0)).toBe(0);
  });
});
