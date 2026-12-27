import { timingSafeEqual } from 'node:crypto';

const DEV_TOKEN = 'local-dev-token';

// Constant-time compare; a length difference short-circuits to false.
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// Single-project auth: a static token maps to the seeded project. The dev default
// (DEV_TOKEN) keeps local development frictionless, but is rejected at boot in production
// (see assertSecureAuthConfig) so a public server never accepts the well-known dev token.
export function resolveProject(token: string | undefined): string | null {
  const expected = process.env.COLLECTOR_TOKEN ?? DEV_TOKEN;
  const projectId = process.env.PROJECT_ID ?? 'project_local';
  if (!token || !safeEqual(token, expected)) return null;
  return projectId;
}

// Boot-time guard: in production, refuse to start on an insecure collector token
// (unset → would fall back to the dev default; or explicitly the dev default).
// Outside production this is a no-op so local dev works with the dev token.
export function assertSecureAuthConfig(): void {
  if (process.env.NODE_ENV !== 'production') return;
  // Multi-project mode authenticates against hashed per-project tokens in the database,
  // so the single static token is not used.
  if (process.env.MULTI_PROJECT === 'true') return;
  const token = process.env.COLLECTOR_TOKEN;
  if (!token) {
    throw new Error(
      'COLLECTOR_TOKEN is not set. Refusing to start in production with the insecure default token. ' +
        'Set COLLECTOR_TOKEN to a long random value in your environment.',
    );
  }
  if (token === DEV_TOKEN) {
    throw new Error(
      `COLLECTOR_TOKEN is set to the well-known dev value ('${DEV_TOKEN}'). ` +
        'Refusing to start in production. Set COLLECTOR_TOKEN to a long random value.',
    );
  }
}
