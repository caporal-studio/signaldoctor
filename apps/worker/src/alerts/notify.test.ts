import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { runNotifications, isAllowedWebhook, meetsSeverity, slackMessage, type NotifyStore, type PendingIncident, type AlertSettings } from './notify.js';
import { encryptSecret } from './secrets.js';

const key = randomBytes(32).toString('base64');
const inc = (id: string, severity: string): PendingIncident => ({ id, severity, checkName: 'reconcile_orphan_backend', title: `t${id}`, firstSeen: '2026-12-27T10:00:00Z' });

function fake(pending: PendingIncident[], settings: Partial<AlertSettings> | null = {}, url = 'https://hooks.slack.com/services/T/B/x') {
  const notified: string[] = [];
  const failed: string[] = [];
  const store: NotifyStore = {
    getAlertSettings: async () => settings === null ? null : ({ enabled: true, minSeverity: 'high', slackWebhookEncrypted: encryptSecret(url, key), enabledAt: '2026-12-27T00:00:00Z', ...settings }),
    listPendingNotifications: async () => pending,
    markNotified: async (_p, ids) => { notified.push(...ids); },
    markNotifyFailed: async (_p, ids) => { failed.push(...ids); },
  };
  return { store, notified, failed };
}

describe('alerts', () => {
  it('ranks severities', () => {
    expect(meetsSeverity('critical', 'high')).toBe(true);
    expect(meetsSeverity('medium', 'high')).toBe(false);
    expect(meetsSeverity('unknown', 'medium')).toBe(false);
  });
  it('only allows Slack incoming webhooks in production', () => {
    expect(isAllowedWebhook('https://hooks.slack.com/services/T/B/x', {})).toBe(true);
    expect(isAllowedWebhook('http://hooks.slack.com/services/T/B/x', {})).toBe(false);
    expect(isAllowedWebhook('https://hooks.slack.com.evil.io/services/x', {})).toBe(false);
    expect(isAllowedWebhook('http://127.0.0.1:9/hook', {})).toBe(false);
    expect(isAllowedWebhook('http://127.0.0.1:9/hook', { SLACK_ALLOW_ANY_HOST: 'true' })).toBe(true);
    expect(isAllowedWebhook('http://127.0.0.1:9/hook', { SLACK_ALLOW_ANY_HOST: 'true', NODE_ENV: 'production' })).toBe(false);
  });
  it('sends incidents at or above the threshold in one message and marks all of them', async () => {
    const posts: { url: string; body: string }[] = [];
    const { store, notified } = fake([inc('1', 'critical'), inc('2', 'medium'), inc('3', 'high')]);
    const r = await runNotifications('loja_a', store, { keyB64: key, env: {}, dashboardUrl: 'https://track.example.com',
      fetchImpl: (async (url: string, init: RequestInit) => { posts.push({ url, body: String(init.body) }); return new Response('ok'); }) as unknown as typeof fetch });
    expect(r).toEqual({ sent: 2, skipped: 1, failed: false });
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0].body).text).toContain('2 incidentes novos');
    expect(notified.sort()).toEqual(['1', '2', '3']);
  });
  it('keeps incidents pending when Slack fails, so the next run retries', async () => {
    const { store, notified, failed } = fake([inc('1', 'critical')]);
    const r = await runNotifications('loja_a', store, { keyB64: key, env: {}, fetchImpl: (async () => new Response('no', { status: 500 })) as unknown as typeof fetch });
    expect(r.failed).toBe(true);
    expect(notified).toEqual([]);
    expect(failed).toEqual(['1']);
  });
  it('does nothing when disabled, unset, or pointed at a non-Slack host', async () => {
    let called = false;
    const f = (async () => { called = true; return new Response('ok'); }) as unknown as typeof fetch;
    expect((await runNotifications('p', fake([inc('1', 'critical')], { enabled: false }).store, { keyB64: key, env: {}, fetchImpl: f })).sent).toBe(0);
    expect((await runNotifications('p', fake([inc('1', 'critical')], null).store, { keyB64: key, env: {}, fetchImpl: f })).sent).toBe(0);
    expect((await runNotifications('p', fake([inc('1', 'critical')], {}, 'http://169.254.169.254/x').store, { keyB64: key, env: {}, fetchImpl: f })).failed).toBe(true);
    expect(called).toBe(false);
  });
  it('formats one incident in Portuguese with a link to the dashboard', () => {
    expect(slackMessage('loja_a', [inc('1', 'critical')], 'https://t.example.com/').text)
      .toBe('SignalDoctor, loja_a: 1 incidente novo\n• *[critical]* t1 (reconcile_orphan_backend)\n<https://t.example.com/incidents|Abrir incidentes>');
  });
});
