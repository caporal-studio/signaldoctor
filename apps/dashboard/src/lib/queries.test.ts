import { describe, it, expect } from 'vitest';
import { formatIncidentTitle, formatReconStatus, missingRate, volumeDropRatio, annotateHourlyCounts, type IncidentRow } from './queries.js';
import { groupDestinationsByEvent, type EventDestinationRow } from './queries.js';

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

describe('annotateHourlyCounts', () => {
  // 2026-07-11T14:00:00Z is a Saturday → UTC dow 6, hour 14
  const HS = '2026-07-11T14:00:00.000Z';
  const activeBaseline = { event_name: 'add_to_cart', dow: '6', hour: '14', avg_count: '100', sample_count: '5' };

  it('flags a drop when an active slice falls below the threshold (10 vs expected 100)', () => {
    const [r] = annotateHourlyCounts([{ event_name: 'add_to_cart', hour_start: HS, count: '10' }], [activeBaseline]);
    expect(r.status).toBe('drop');
    expect(r.expected).toBe(100);
    expect(r.ratio).toBeCloseTo(0.1, 5);
  });

  it('marks ok when volume is within the threshold (60 vs 100)', () => {
    const [r] = annotateHourlyCounts([{ event_name: 'add_to_cart', hour_start: HS, count: '60' }], [activeBaseline]);
    expect(r.status).toBe('ok');
  });

  it('marks learning when the slice is below min_samples (not yet trustworthy)', () => {
    const learning = { ...activeBaseline, sample_count: '1' };
    const [r] = annotateHourlyCounts([{ event_name: 'add_to_cart', hour_start: HS, count: '0' }], [learning]);
    expect(r.status).toBe('learning');
    expect(r.ratio).toBeNull();
  });

  it('marks ok with null expected when no baseline slice exists yet', () => {
    const [r] = annotateHourlyCounts([{ event_name: 'add_to_cart', hour_start: HS, count: '5' }], []);
    expect(r.status).toBe('ok');
    expect(r.expected).toBeNull();
  });
});

describe('groupDestinationsByEvent', () => {
  it('collapses rows into the distinct destination set per event', () => {
    const rows: EventDestinationRow[] = [
      { event_name: 'purchase', destination: 'ga4', hour_start: 'h1', count: '3' },
      { event_name: 'purchase', destination: 'meta', hour_start: 'h1', count: '2' },
      { event_name: 'purchase', destination: 'ga4', hour_start: 'h2', count: '1' },
      { event_name: 'add_to_cart', destination: 'meta', hour_start: 'h1', count: '5' },
    ];
    expect(groupDestinationsByEvent(rows)).toEqual([
      { event_name: 'purchase', destinations: ['ga4', 'meta'] },
      { event_name: 'add_to_cart', destinations: ['meta'] },
    ]);
  });
  it('returns [] for no rows', () => {
    expect(groupDestinationsByEvent([])).toEqual([]);
  });
});
