#!/usr/bin/env node
// Creates the credentials for one project in multi-project mode (MULTI_PROJECT=true).
// Prints the ingestion token and webhook secrets ONCE, plus the SQL that stores only their
// SHA-256 hashes. Nothing is written anywhere: run the SQL yourself against the database.
// Usage: node scripts/new-project.mjs <project_id> "<display name>" [webhook_source[:hmac] ...]
// A source marked :hmac (WooCommerce, Shopify) signs its payloads, so its secret is stored
// AES-256-GCM encrypted under WEBHOOK_SECRETS_KEY (must be set) instead of hashed.
import { createCipheriv, createHash, randomBytes } from 'node:crypto';

const [id, name, ...sourceArgs] = process.argv.slice(2);
const safe = (v) => /^[A-Za-z0-9_-]{1,64}$/.test(v);
const sources = sourceArgs.map((a) => {
  const [s, kind] = a.split(':');
  return { s, hmac: kind === 'hmac', ok: safe(s ?? '') && (kind === undefined || kind === 'hmac') };
});
if (!id || !name || !safe(id) || !sources.every((x) => x.ok)) {
  console.error('usage: node scripts/new-project.mjs <project_id> "<display name>" [webhook_source[:hmac] ...]');
  console.error('project_id and sources: letters, digits, _ or -, up to 64 characters');
  process.exit(1);
}
const sha = (v) => createHash('sha256').update(v, 'utf8').digest('hex');
const lit = (v) => `'${v.replace(/'/g, "''")}'`;
const token = randomBytes(32).toString('base64url');
const backendToken = randomBytes(32).toString('base64url');
const keyB64 = process.env.WEBHOOK_SECRETS_KEY;
if (sources.some((x) => x.hmac)) {
  const key = keyB64 ? Buffer.from(keyB64, 'base64') : Buffer.alloc(0);
  if (key.length !== 32) {
    console.error('WEBHOOK_SECRETS_KEY (32 bytes, base64) must be set for :hmac sources, the same value the collector uses');
    process.exit(1);
  }
}
const encrypt = (plain) => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', Buffer.from(keyB64, 'base64'), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
};
const secrets = sources.map(({ s, hmac }) => [s, randomBytes(24).toString('base64url'), hmac]);

console.log('# Store these now; they are not saved anywhere and cannot be recovered.');
console.log(`public token (browser SDK, /events, source=browser): ${token}`);
console.log(`backend token (server-side /events, source=backend; never in a page): ${backendToken}`);
for (const [s, v, hmac] of secrets) {
  console.log(`webhook secret for ${s}${hmac ? ' (paste into the platform\'s webhook "Secret" field)' : ' (x-signaldoctor-secret header)'}: ${v}   ->  POST /ingest/${id}/webhook/${s}`);
}
console.log('\n-- SQL (hashes and encrypted secrets; only the public browser token, shown on the Install page, is stored as is):');
console.log(`INSERT INTO projects (id, name, token_hash, public_token, backend_token_hash) VALUES (${lit(id)}, ${lit(name)}, ${lit(sha(token))}, ${lit(token)}, ${lit(sha(backendToken))});`);
console.log(`INSERT INTO project_settings (project_id) VALUES (${lit(id)}) ON CONFLICT (project_id) DO NOTHING;`);
for (const [s, v, hmac] of secrets) {
  console.log(hmac
    ? `INSERT INTO project_webhook_secrets (project_id, source, secret_encrypted) VALUES (${lit(id)}, ${lit(s)}, ${lit(encrypt(v))});`
    : `INSERT INTO project_webhook_secrets (project_id, source, secret_hash) VALUES (${lit(id)}, ${lit(s)}, ${lit(sha(v))});`);
}
