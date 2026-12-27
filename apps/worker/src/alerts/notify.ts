import { decryptSecret } from './secrets.js';

export type PendingIncident = { id: string; checkName: string; severity: string; title: string; firstSeen: string };
export type AlertSettings = {
  enabled: boolean;
  minSeverity: 'medium' | 'high' | 'critical';
  slackWebhookEncrypted: string | null;
  enabledAt: string | null;
};

export type NotifyStore = {
  getAlertSettings(projectId: string): Promise<AlertSettings | null>;
  listPendingNotifications(projectId: string, since: string, limit: number): Promise<PendingIncident[]>;
  markNotified(projectId: string, ids: string[]): Promise<void>;
  markNotifyFailed(projectId: string, ids: string[]): Promise<void>;
};

const RANK: Record<string, number> = { medium: 1, warning: 2, high: 2, critical: 3 };
export const MAX_ATTEMPTS = 5;

export function meetsSeverity(severity: string, min: AlertSettings['minSeverity']): boolean {
  return (RANK[severity] ?? 0) >= RANK[min];
}

// Only Slack incoming webhooks: the URL comes from the database, so it must not be able to point
// the worker at an internal address. SLACK_ALLOW_ANY_HOST=true lifts this for local tests only.
export function isAllowedWebhook(url: string, env: Record<string, string | undefined> = process.env): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (env.SLACK_ALLOW_ANY_HOST === 'true' && env.NODE_ENV !== 'production') return u.protocol === 'http:' || u.protocol === 'https:';
  return u.protocol === 'https:' && u.hostname === 'hooks.slack.com' && u.pathname.startsWith('/services/');
}

export function slackMessage(projectId: string, incidents: PendingIncident[], dashboardUrl?: string): { text: string } {
  const lines = incidents.map((i) => `• *[${i.severity}]* ${i.title} (${i.checkName})`);
  const more = dashboardUrl ? `\n<${dashboardUrl.replace(/\/+$/, '')}/incidents|Abrir incidentes>` : '';
  const head = incidents.length === 1 ? `SignalDoctor, ${projectId}: 1 incidente novo` : `SignalDoctor, ${projectId}: ${incidents.length} incidentes novos`;
  return { text: `${head}\n${lines.join('\n')}${more}` };
}

// Sends every pending incident at or above min_severity, first seen after alerts were enabled,
// in one Slack message per run (at most `limit`), and marks them so each is sent once. Incidents
// below the threshold are marked too, so they are never sent later. A failed post is retried on
// the next run, up to MAX_ATTEMPTS.
export async function runNotifications(
  projectId: string,
  store: NotifyStore,
  opts: { fetchImpl?: typeof fetch; keyB64?: string; dashboardUrl?: string; env?: Record<string, string | undefined>; limit?: number } = {},
): Promise<{ sent: number; skipped: number; failed: boolean }> {
  const settings = await store.getAlertSettings(projectId);
  if (!settings?.enabled || !settings.slackWebhookEncrypted || !settings.enabledAt) return { sent: 0, skipped: 0, failed: false };
  const url = decryptSecret(settings.slackWebhookEncrypted, opts.keyB64 ?? process.env.WEBHOOK_SECRETS_KEY);
  if (!url || !isAllowedWebhook(url, opts.env)) return { sent: 0, skipped: 0, failed: true };

  const pending = await store.listPendingNotifications(projectId, settings.enabledAt, opts.limit ?? 20);
  const toSend = pending.filter((i) => meetsSeverity(i.severity, settings.minSeverity));
  const below = pending.filter((i) => !meetsSeverity(i.severity, settings.minSeverity)).map((i) => i.id);
  if (below.length) await store.markNotified(projectId, below);
  if (toSend.length === 0) return { sent: 0, skipped: below.length, failed: false };

  try {
    const res = await (opts.fetchImpl ?? fetch)(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(slackMessage(projectId, toSend, opts.dashboardUrl)),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`slack answered ${res.status}`);
  } catch {
    await store.markNotifyFailed(projectId, toSend.map((i) => i.id));
    return { sent: 0, skipped: below.length, failed: true };
  }
  await store.markNotified(projectId, toSend.map((i) => i.id));
  return { sent: toSend.length, skipped: below.length, failed: false };
}
