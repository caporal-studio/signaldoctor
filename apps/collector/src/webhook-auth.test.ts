import { describe, it, expect, afterEach, vi } from 'vitest';
import { resolveWebhookSecret, checkWebhookAuth } from './webhook-auth.js';
import type { WebhookSpec } from '@signaldoctor/tracking-plan';

const spec: WebhookSpec = { secret_env: 'WH_TEST_SECRET', event_name: 'purchase_completed', map: {} };

afterEach(() => { delete process.env.WH_TEST_SECRET; vi.unstubAllEnvs?.(); });

describe('webhook auth', () => {
  it('resolves the secret from the named env var', () => {
    process.env.WH_TEST_SECRET = 's3cr3t';
    expect(resolveWebhookSecret(spec)).toBe('s3cr3t');
  });
  it('returns undefined when the env var is unset', () => {
    expect(resolveWebhookSecret(spec)).toBeUndefined();
  });
  it('accepts a matching provided secret', () => {
    process.env.WH_TEST_SECRET = 's3cr3t';
    expect(checkWebhookAuth('s3cr3t', spec)).toBe(true);
  });
  it('rejects a wrong or missing provided secret', () => {
    process.env.WH_TEST_SECRET = 's3cr3t';
    expect(checkWebhookAuth('nope', spec)).toBe(false);
    expect(checkWebhookAuth(undefined, spec)).toBe(false);
  });
  it('rejects when no secret is configured at all', () => {
    expect(checkWebhookAuth('anything', spec)).toBe(false);
  });
});
