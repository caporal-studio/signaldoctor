import { describe, it, expect } from 'vitest';
import { isAllowedWebhook } from './alerts.js';

describe('dashboard webhook rule', () => {
  it('matches the worker: Slack incoming webhooks only', () => {
    expect(isAllowedWebhook('https://hooks.slack.com/services/T/B/x', {})).toBe(true);
    expect(isAllowedWebhook('https://example.com/hook', {})).toBe(false);
    expect(isAllowedWebhook('http://127.0.0.1:1/x', { SLACK_ALLOW_ANY_HOST: 'true' })).toBe(true);
    expect(isAllowedWebhook('http://127.0.0.1:1/x', { SLACK_ALLOW_ANY_HOST: 'true', NODE_ENV: 'production' })).toBe(false);
  });
});
