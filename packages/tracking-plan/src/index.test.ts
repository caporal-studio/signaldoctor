import { describe, it, expect } from 'vitest';
import { parseTrackingPlan, EMPTY_PLAN } from './index.js';

const validYaml = `
events:
  purchase_completed:
    required: [order_id, value, currency]
    reconcile:
      match_key: order_id
      compare:
        - field: value
          mode: numeric
          tolerance: 0.01
        - field: currency
          mode: normalized
  lead_captured:
    required: [lead_id, email]
    reconcile:
      match_key: lead_id
      compare:
        - field: email
          mode: normalized
`;

describe('parseTrackingPlan', () => {
  it('parses a valid plan', () => {
    const r = parseTrackingPlan(validYaml);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Object.keys(r.plan.events)).toEqual(['purchase_completed', 'lead_captured']);
      expect(r.plan.events.purchase_completed.reconcile?.match_key).toBe('order_id');
      expect(r.plan.events.lead_captured.reconcile?.compare[0]).toEqual({ field: 'email', mode: 'normalized' });
    }
  });

  it('rejects an unknown compare mode', () => {
    const bad = `events:\n  x:\n    reconcile:\n      match_key: id\n      compare:\n        - field: a\n          mode: fuzzy\n`;
    const r = parseTrackingPlan(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/mode/);
  });

  it('rejects malformed YAML with an error message', () => {
    const r = parseTrackingPlan('events: : :\n  - broken');
    expect(r.ok).toBe(false);
  });

  it('accepts an events-only plan with no reconcile block', () => {
    const r = parseTrackingPlan('events:\n  page_view:\n    required: [url]\n');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan.events.page_view.reconcile).toBeUndefined();
  });

  it('EMPTY_PLAN has no events', () => {
    expect(EMPTY_PLAN.events).toEqual({});
  });
});

describe('webhooks block', () => {
  const wh = `
events:
  purchase_completed:
    reconcile:
      match_key: order_id
      compare:
        - { field: value, mode: numeric, tolerance: 0.01 }
webhooks:
  woocommerce:
    secret_env: WEBHOOK_SECRET_WOOCOMMERCE
    event_name: purchase_completed
    map:
      order_id: "id"
      value: "total"
      email: "billing.email"
`;
  it('parses a webhooks block with a field map', () => {
    const r = parseTrackingPlan(wh);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.plan.webhooks.woocommerce.event_name).toBe('purchase_completed');
      expect(r.plan.webhooks.woocommerce.secret_env).toBe('WEBHOOK_SECRET_WOOCOMMERCE');
      expect(r.plan.webhooks.woocommerce.map.email).toBe('billing.email');
    }
  });
  it('defaults webhooks to empty when absent', () => {
    const r = parseTrackingPlan('events:\n  x: {}\n');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan.webhooks).toEqual({});
  });
  it('rejects a webhook missing secret_env', () => {
    const bad = `webhooks:\n  woo:\n    event_name: purchase_completed\n    map:\n      order_id: id\n`;
    const r = parseTrackingPlan(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/secret_env/);
  });
  it('EMPTY_PLAN has empty webhooks', () => {
    expect(EMPTY_PLAN.webhooks).toEqual({});
  });
});

describe('web_originated flag', () => {
  it('parses web_originated: true on a reconcile block', () => {
    const y = `events:
  purchase_completed:
    reconcile:
      match_key: order_id
      web_originated: true
      compare:
        - { field: value, mode: numeric, tolerance: 0.01 }`;
    const r = parseTrackingPlan(y);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan.events.purchase_completed.reconcile?.web_originated).toBe(true);
  });
  it('defaults web_originated to false when absent', () => {
    const y = `events:
  subscription_renewed:
    reconcile:
      match_key: order_id`;
    const r = parseTrackingPlan(y);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan.events.subscription_renewed.reconcile?.web_originated).toBe(false);
  });
});

describe('monitor_fields', () => {
  it('parses monitor_fields with per-field max_missing_rate + window_minutes', () => {
    const y = `events:
  add_to_cart:
    window_minutes: 10
    monitor_fields:
      - { field: price, max_missing_rate: 0.05 }
      - { field: item_id }`;
    const r = parseTrackingPlan(y);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.plan.events.add_to_cart.window_minutes).toBe(10);
      expect(r.plan.events.add_to_cart.monitor_fields?.[0]).toEqual({ field: 'price', max_missing_rate: 0.05 });
      expect(r.plan.events.add_to_cart.monitor_fields?.[1].max_missing_rate).toBe(0.10); // default
    }
  });
  it('defaults window_minutes to 15 and monitor_fields absent → undefined', () => {
    const r = parseTrackingPlan('events:\n  page_view: {}');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.plan.events.page_view.window_minutes).toBe(15);
      expect(r.plan.events.page_view.monitor_fields).toBeUndefined();
    }
  });
});

describe('monitor_volume', () => {
  it('parses monitor_volume with defaults', () => {
    const r = parseTrackingPlan('events:\n  add_to_cart:\n    monitor_volume: {}');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.plan.events.add_to_cart.monitor_volume?.min_samples).toBe(2);
      expect(r.plan.events.add_to_cart.monitor_volume?.drop_threshold).toBe(0.4);
    }
  });
  it('parses explicit values and leaves monitor_volume undefined when absent', () => {
    const r = parseTrackingPlan('events:\n  a:\n    monitor_volume: { min_samples: 5, drop_threshold: 0.6 }\n  b: {}');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.plan.events.a.monitor_volume).toEqual({ min_samples: 5, drop_threshold: 0.6 });
      expect(r.plan.events.b.monitor_volume).toBeUndefined();
    }
  });
});
