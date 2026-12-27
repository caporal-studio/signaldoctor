import { describe, it, expect } from 'vitest';
import { createLivePlans, validateEditablePlan } from './live.js';
import { EMPTY_PLAN } from './index.js';

const yaml = (eventName: string) => `events:\n  ${eventName}:\n    required: [order_id]\n`;

describe('validateEditablePlan', () => {
  it('accepts a valid plan', () => {
    expect(validateEditablePlan(yaml('purchase_completed')).ok).toBe(true);
  });
  it('refuses a webhook secret outside WEBHOOK_SECRET_*', () => {
    const bad = 'webhooks:\n  woo:\n    secret_env: DATABASE_URL\n    event_name: purchase_completed\n';
    expect(validateEditablePlan(bad)).toMatchObject({ ok: false });
    const good = 'webhooks:\n  woo:\n    secret_env: WEBHOOK_SECRET_WOO\n    event_name: purchase_completed\n';
    expect(validateEditablePlan(good).ok).toBe(true);
  });
  it('refuses invalid YAML and oversized plans', () => {
    expect(validateEditablePlan('events: [').ok).toBe(false);
    expect(validateEditablePlan('#'.repeat(70 * 1024)).ok).toBe(false);
  });
});

describe('createLivePlans', () => {
  it('prefers the stored plan, falls back to files, and picks up edits on refresh', async () => {
    const db: Record<string, string | null> = { a: yaml('from_db'), b: null };
    const live = createLivePlans({
      fromFiles: () => EMPTY_PLAN,
      listProjects: async () => ['a', 'b'],
      fetchYaml: async (id) => db[id] ?? null,
    });
    expect(live.planFor('a')).toBe(EMPTY_PLAN); // nothing loaded before the first refresh
    await live.refresh();
    expect(Object.keys(live.planFor('a').events)).toEqual(['from_db']);
    expect(live.planFor('b')).toBe(EMPTY_PLAN);
    db.a = yaml('edited');
    await live.refresh();
    expect(Object.keys(live.planFor('a').events)).toEqual(['edited']);
  });
  it('keeps the last good plan when the database errors, and drops one that turns invalid', async () => {
    let fail = false;
    let text = yaml('good');
    const errors: string[] = [];
    const live = createLivePlans({
      fromFiles: () => EMPTY_PLAN,
      listProjects: async () => ['a'],
      fetchYaml: async () => { if (fail) throw new Error('db down'); return text; },
      onError: (_p, e) => errors.push(e.message),
    });
    await live.refresh();
    fail = true;
    await live.refresh();
    expect(Object.keys(live.planFor('a').events)).toEqual(['good']);
    fail = false;
    text = 'events: [';
    await live.refresh();
    expect(live.planFor('a')).toBe(EMPTY_PLAN);
    expect(errors.length).toBe(2);
  });
});
