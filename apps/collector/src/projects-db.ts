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
