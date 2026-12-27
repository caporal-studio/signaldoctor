import pg from 'pg';
import type { TokenHashLookup, WebhookSecretLookup } from './tenancy.js';

let pool: pg.Pool | undefined;

function getPool(): pg.Pool {
  if (!pool) pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  return pool;
}

export const lookupProjectByTokenHash: TokenHashLookup = async (tokenHash) => {
  const { rows } = await getPool().query(
    `SELECT id FROM projects WHERE token_hash = $1 AND active = true`,
    [tokenHash],
  );
  return rows[0]?.id ?? null;
};

export const lookupProjectByBackendTokenHash: TokenHashLookup = async (tokenHash) => {
  const { rows } = await getPool().query(
    `SELECT id FROM projects WHERE backend_token_hash = $1 AND active = true`,
    [tokenHash],
  );
  return rows[0]?.id ?? null;
};

// Active project ids, for refreshing dashboard-edited plans.
export async function listActiveProjectIds(): Promise<string[]> {
  const { rows } = await getPool().query(`SELECT id FROM projects WHERE active = true`);
  return rows.map((r) => r.id as string);
}

// The dashboard-edited plan of a project, read under its row-level-security scope.
export async function fetchStoredPlan(projectId: string): Promise<string | null> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.project_id', $1, true)`, [projectId]);
    const { rows } = await client.query(`SELECT yaml FROM project_plans WHERE project_id = $1`, [projectId]);
    await client.query('COMMIT');
    return rows[0]?.yaml ?? null;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export const lookupWebhookSecret: WebhookSecretLookup = async (projectId, source) => {
  const { rows } = await getPool().query(
    `SELECT s.secret_hash, s.secret_encrypted
     FROM project_webhook_secrets s
     JOIN projects p ON p.id = s.project_id
     WHERE s.project_id = $1 AND s.source = $2 AND p.active = true`,
    [projectId, source],
  );
  if (!rows[0]) return null;
  return { secretHash: rows[0].secret_hash, secretEncrypted: rows[0].secret_encrypted };
};
