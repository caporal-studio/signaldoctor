import { scopedQuery } from './db.js';

export type SourceStatus = { last: string | null; last24h: number };
export type InstallStatus = {
  browser: SourceStatus;
  backend: SourceStatus;
  matched24h: number;
  orphans24h: number;
};

export async function getPublicToken(projectId: string): Promise<string | null> {
  const { rows } = await scopedQuery(projectId, `SELECT public_token FROM projects WHERE id = $1`, [projectId]);
  const stored = rows[0]?.public_token as string | null | undefined;
  if (stored) return stored;
  // Single-project installs keep the token in the environment.
  if (process.env.MULTI_PROJECT !== 'true' && (process.env.PROJECT_ID ?? 'project_local') === projectId) {
    return process.env.COLLECTOR_TOKEN ?? null;
  }
  return null;
}

// Whether each side is arriving: the live check on the Install page.
export async function getInstallStatus(projectId: string): Promise<InstallStatus> {
  const { rows } = await scopedQuery(projectId,
    `SELECT COALESCE(payload->>'source', 'browser') AS source,
            max(received_at) AS last,
            count(*) FILTER (WHERE received_at > now() - interval '24 hours')::int AS last24h
     FROM events WHERE project_id = $1 GROUP BY 1`, [projectId]);
  const side = (s: string): SourceStatus => {
    const r = rows.find((x) => x.source === s);
    return { last: r?.last ? new Date(r.last).toISOString() : null, last24h: r?.last24h ?? 0 };
  };
  const recon = await scopedQuery(projectId,
    `SELECT count(*) FILTER (WHERE status = 'matched')::int AS matched,
            count(*) FILTER (WHERE status = 'orphan_backend')::int AS orphans
     FROM reconciliations WHERE project_id = $1 AND first_seen_at > now() - interval '24 hours'`, [projectId]);
  return { browser: side('browser'), backend: side('backend'), matched24h: recon.rows[0]?.matched ?? 0, orphans24h: recon.rows[0]?.orphans ?? 0 };
}

// Where the store's browsers reach the collector, e.g. https://track.example.com (no trailing /).
export function collectorUrl(): string | null {
  const raw = process.env.COLLECTOR_PUBLIC_URL?.replace(/\/+$/, '');
  return raw && /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(raw) ? raw : null;
}

export function headSnippet(collectorUrl: string, token: string): string {
  return [
    '<script>',
    'window.signaldoctor=window.signaldoctor||function(){(signaldoctor.q=signaldoctor.q||[]).push(arguments)};',
    `signaldoctor('init',{token:${JSON.stringify(token)},endpoint:${JSON.stringify(`${collectorUrl}/events`)}});`,
    '</script>',
    `<script async src=${JSON.stringify(`${collectorUrl}/sdk.js`)}></script>`,
  ].join('\n');
}

export function purchaseSnippet(eventName: string): string {
  return [
    '<script>',
    `signaldoctor('track',${JSON.stringify(eventName)},{`,
    "  order_id: '{{Order ID}}',",
    '  value: {{Order Value}},',
    "  currency: 'BRL'",
    '});',
    '</script>',
  ].join('\n');
}
