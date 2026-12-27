#!/usr/bin/env node
// Creates the credentials for one project in multi-project mode (MULTI_PROJECT=true).
// Prints the ingestion token and webhook secrets ONCE, plus the SQL that stores only their
// SHA-256 hashes. Nothing is written anywhere: run the SQL yourself against the database.
// Usage: node scripts/new-project.mjs <project_id> "<display name>" [webhook_source ...]
import { createHash, randomBytes } from 'node:crypto';

const [id, name, ...sources] = process.argv.slice(2);
const safe = (v) => /^[A-Za-z0-9_-]{1,64}$/.test(v);
if (!id || !name || !safe(id) || !sources.every(safe)) {
  console.error('usage: node scripts/new-project.mjs <project_id> "<display name>" [webhook_source ...]');
  console.error('project_id and sources: letters, digits, _ or -, up to 64 characters');
  process.exit(1);
}
const sha = (v) => createHash('sha256').update(v, 'utf8').digest('hex');
const lit = (v) => `'${v.replace(/'/g, "''")}'`;
const token = randomBytes(32).toString('base64url');
const backendToken = randomBytes(32).toString('base64url');
const secrets = sources.map((s) => [s, randomBytes(24).toString('base64url')]);

console.log('# Store these now; they are not saved anywhere and cannot be recovered.');
console.log(`public token (browser SDK, /events, source=browser): ${token}`);
console.log(`backend token (server-side /events, source=backend; never in a page): ${backendToken}`);
for (const [s, v] of secrets) console.log(`webhook secret for ${s}: ${v}   ->  POST /ingest/${id}/webhook/${s}`);
console.log('\n-- SQL (hashes only):');
console.log(`INSERT INTO projects (id, name, token_hash, backend_token_hash) VALUES (${lit(id)}, ${lit(name)}, ${lit(sha(token))}, ${lit(sha(backendToken))});`);
console.log(`INSERT INTO project_settings (project_id) VALUES (${lit(id)}) ON CONFLICT (project_id) DO NOTHING;`);
for (const [s, v] of secrets) {
  console.log(`INSERT INTO project_webhook_secrets (project_id, source, secret_hash) VALUES (${lit(id)}, ${lit(s)}, ${lit(sha(v))});`);
}
