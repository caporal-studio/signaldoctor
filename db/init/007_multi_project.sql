-- Multi-project mode (core, MIT): many projects share one database, each with its own
-- ingestion token and webhook secrets. Tokens and secrets are stored only as SHA-256 hashes.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS token_hash TEXT;
-- Separate credential for server-side (source=backend) events; never shipped to browsers.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS backend_token_hash TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE projects ALTER COLUMN token DROP NOT NULL;

UPDATE projects
SET token_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex')
WHERE token_hash IS NULL AND token IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_token_hash ON projects (token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_backend_token_hash ON projects (backend_token_hash);

CREATE TABLE IF NOT EXISTS project_webhook_secrets (
  project_id   TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  source       TEXT NOT NULL,
  secret_hash  TEXT NOT NULL,
  PRIMARY KEY (project_id, source)
);

-- Secrets that sign payloads (WooCommerce/Shopify HMAC) cannot be verified from a hash, so they
-- are stored AES-256-GCM encrypted under WEBHOOK_SECRETS_KEY instead.
ALTER TABLE project_webhook_secrets ADD COLUMN IF NOT EXISTS secret_encrypted TEXT;
ALTER TABLE project_webhook_secrets ALTER COLUMN secret_hash DROP NOT NULL;
