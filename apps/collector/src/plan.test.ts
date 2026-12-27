import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlanLoader } from './plan.js';
import { EMPTY_PLAN } from '@signaldoctor/tracking-plan';

describe('createPlanLoader', () => {
  it('uses the project file when present and the shared plan otherwise', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sd-plans-'));
    writeFileSync(join(dir, 'project_a.yaml'), [
      'events: {}',
      'webhooks:',
      '  woocommerce:',
      '    secret_env: X',
      '    event_name: purchase_completed',
      '    map:',
      '      order_id: id',
    ].join('\n'));
    const planFor = createPlanLoader(EMPTY_PLAN, dir);
    expect(Object.keys(planFor('project_a').webhooks)).toEqual(['woocommerce']);
    expect(planFor('project_b')).toBe(EMPTY_PLAN);
  });
  it('ignores unsafe project ids instead of reading outside the directory', () => {
    const planFor = createPlanLoader(EMPTY_PLAN, '/tmp');
    expect(planFor('../etc/passwd')).toBe(EMPTY_PLAN);
  });
});
