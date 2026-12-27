import { createHash, timingSafeEqual } from 'node:crypto';
import { resolveProject, resolveBackendProject } from './auth.js';

// Resolves an ingestion token to a project id, or null when the token is not accepted.
export type ProjectResolver = (token: string | undefined) => Promise<string | null>;

// Looks up the project that owns a token hash (multi-project mode).
export type TokenHashLookup = (tokenHash: string) => Promise<string | null>;

// A project's stored webhook credential for one source: a SHA-256 hash for shared secrets,
// and/or an AES-GCM ciphertext for secrets that sign payloads (HMAC needs the secret itself).
export type StoredWebhookSecret = { secretHash?: string | null; secretEncrypted?: string | null };
export type WebhookSecretLookup = (projectId: string, source: string) => Promise<StoredWebhookSecret | null>;

const DEV_TOKEN = 'local-dev-token';
const DEV_BACKEND_TOKEN = 'local-dev-backend-token';

// Project ids become file names for per-project tracking plans, so they are restricted
// to a safe character set (no path separators, no dots).
const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidProjectId(id: string): boolean {
  return PROJECT_ID_RE.test(id);
}

export function isMultiProject(): boolean {
  return process.env.MULTI_PROJECT === 'true';
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function hashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// Single-project mode: the original static COLLECTOR_TOKEN -> PROJECT_ID behaviour.
export function legacyResolver(): ProjectResolver {
  return async (token) => resolveProject(token);
}

// Single-project mode: the COLLECTOR_BACKEND_TOKEN that may submit source=backend events.
export function legacyBackendResolver(): ProjectResolver {
  return async (token) => resolveBackendProject(token);
}

// Multi-project mode: the token's hash must belong to an active project. In production the
// well-known dev token is refused even if the dev seed row is still present in the database.
export function lookupResolver(lookup: TokenHashLookup): ProjectResolver {
  return async (token) => {
    if (!token) return null;
    if (process.env.NODE_ENV === 'production' && (token === DEV_TOKEN || token === DEV_BACKEND_TOKEN)) return null;
    return lookup(hashToken(token));
  };
}
