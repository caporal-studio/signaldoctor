import { describe, it, expect, afterEach } from 'vitest';
import { EMPTY_PLAN } from '@signaldoctor/tracking-plan';
import { loadPlan } from './plan.js';

describe('loadPlan', () => {
  const original = process.env.TRACKING_PLAN_PATH;

  afterEach(() => {
    if (original === undefined) delete process.env.TRACKING_PLAN_PATH;
    else process.env.TRACKING_PLAN_PATH = original;
  });

  it('returns EMPTY_PLAN when the file does not exist', () => {
    process.env.TRACKING_PLAN_PATH = '/nonexistent/path/signaldoctor.yaml';
    expect(loadPlan()).toEqual(EMPTY_PLAN);
  });
});
