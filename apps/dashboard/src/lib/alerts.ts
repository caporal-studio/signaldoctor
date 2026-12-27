import { scopedQuery, scopedTransaction } from './db.js';
import { encryptSecret, decryptSecret } from './secrets.js';

export type AlertView = { enabled: boolean; minSeverity: string; hint: string | null; updatedBy: string | null; updatedAt: string | null };

// Same rule as the worker (apps/worker/src/alerts/notify.ts): only Slack incoming webhooks.
export function isAllowedWebhook(url: string, env: Record<string, string | undefined> = process.env): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (env.SLACK_ALLOW_ANY_HOST === 'true' && env.NODE_ENV !== 'production') return u.protocol === 'http:' || u.protocol === 'https:';
  return u.protocol === 'https:' && u.hostname === 'hooks.slack.com' && u.pathname.startsWith('/services/');
}

export async function getAlertView(projectId: string): Promise<AlertView> {
  const { rows } = await scopedQuery(projectId,
    `SELECT enabled, min_severity, slack_webhook_hint, updated_by, updated_at FROM project_alert_settings WHERE project_id = $1`, [projectId]);
  const r = rows[0];
  return r
    ? { enabled: r.enabled, minSeverity: r.min_severity, hint: r.slack_webhook_hint, updatedBy: r.updated_by, updatedAt: new Date(r.updated_at).toISOString() }
    : { enabled: false, minSeverity: 'high', hint: null, updatedBy: null, updatedAt: null };
}

export type AlertResult = { ok: true; message: string } | { ok: false; error: string };

export async function saveAlertSettings(
  projectId: string,
  input: { webhookUrl: string; minSeverity: string; enabled: boolean },
  user: string,
): Promise<AlertResult> {
  if (!['medium', 'high', 'critical'].includes(input.minSeverity)) return { ok: false, error: 'unknown severity' };
  const url = input.webhookUrl.trim();
  if (url && !isAllowedWebhook(url)) return { ok: false, error: 'use a Slack incoming webhook (https://hooks.slack.com/services/…)' };
  let encrypted: string | null = null;
  if (url) {
    try {
      encrypted = encryptSecret(url, process.env.WEBHOOK_SECRETS_KEY);
    } catch {
      return { ok: false, error: 'WEBHOOK_SECRETS_KEY is not set on the dashboard, so the webhook cannot be stored' };
    }
  }
  return scopedTransaction(projectId, async (c) => {
    const { rows } = await c.query(`SELECT enabled, slack_webhook_encrypted FROM project_alert_settings WHERE project_id = $1`, [projectId]);
    const hasWebhook = !!encrypted || !!rows[0]?.slack_webhook_encrypted;
    if (input.enabled && !hasWebhook) return { ok: false as const, error: 'add a Slack webhook before turning alerts on' };
    await c.query(
      `INSERT INTO project_alert_settings (project_id, slack_webhook_encrypted, slack_webhook_hint, min_severity, enabled, enabled_at, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 THEN now() END, $6, now())
       ON CONFLICT (project_id) DO UPDATE SET
         slack_webhook_encrypted = COALESCE(EXCLUDED.slack_webhook_encrypted, project_alert_settings.slack_webhook_encrypted),
         slack_webhook_hint = COALESCE(EXCLUDED.slack_webhook_hint, project_alert_settings.slack_webhook_hint),
         min_severity = EXCLUDED.min_severity,
         enabled = EXCLUDED.enabled,
         -- turning alerts on starts from now, so old incidents are not sent all at once
         enabled_at = CASE WHEN EXCLUDED.enabled AND NOT project_alert_settings.enabled THEN now()
                           WHEN EXCLUDED.enabled THEN project_alert_settings.enabled_at END,
         updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [projectId, encrypted, url ? url.slice(-4) : null, input.minSeverity, input.enabled, user]);
    return { ok: true as const, message: input.enabled ? 'Saved. New incidents will be sent to Slack.' : 'Saved. Alerts are off.' };
  });
}

export async function sendTestAlert(projectId: string, fetchImpl: typeof fetch = fetch): Promise<AlertResult> {
  const { rows } = await scopedQuery(projectId, `SELECT slack_webhook_encrypted FROM project_alert_settings WHERE project_id = $1`, [projectId]);
  const enc = rows[0]?.slack_webhook_encrypted as string | undefined;
  const url = enc ? decryptSecret(enc, process.env.WEBHOOK_SECRETS_KEY) : undefined;
  if (!url || !isAllowedWebhook(url)) return { ok: false, error: 'no usable Slack webhook saved' };
  try {
    const res = await fetchImpl(url, {
      method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ text: `SignalDoctor, ${projectId}: mensagem de teste. Os alertas deste projeto chegam aqui.` }),
    });
    return res.ok ? { ok: true, message: 'Test message sent.' } : { ok: false, error: `Slack answered ${res.status}` };
  } catch (e) {
    return { ok: false, error: `could not reach Slack (${(e as Error).message})` };
  }
}
