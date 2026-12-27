// Dashboard access control. Runs in Next.js middleware (edge runtime), so it uses only
// Web Crypto (PBKDF2) and no database. Users are configured in DASHBOARD_USERS as
// comma-separated `username:hash:projectId` entries; `hash` comes from scripts/hash-password.mjs.

export const PROJECT_HEADER = 'x-sd-project';

export type DashboardUser = { username: string; hash: string; projectId: string };

type Bytes = Uint8Array<ArrayBuffer>;

export type AccessDecision =
  | { allow: true; projectId: string }
  | { allow: false; status: 401 | 503; message: string };

const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function parseUsers(raw: string | undefined): DashboardUser[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
    .map((entry) => {
      // username may not contain ':'; the hash itself uses '$' separators only.
      const first = entry.indexOf(':');
      const last = entry.lastIndexOf(':');
      if (first <= 0 || last === first) return null;
      const username = entry.slice(0, first);
      const hash = entry.slice(first + 1, last);
      const projectId = entry.slice(last + 1);
      if (!hash || !PROJECT_ID_RE.test(projectId)) return null;
      return { username, hash, projectId };
    })
    .filter((u): u is DashboardUser => u !== null);
}

export function parseBasicAuth(header: string | null): { username: string; password: string } | null {
  if (!header?.startsWith('Basic ')) return null;
  let decoded: string;
  try {
    decoded = atob(header.slice(6).trim());
  } catch {
    return null;
  }
  const i = decoded.indexOf(':');
  if (i < 0) return null;
  return { username: decoded.slice(0, i), password: decoded.slice(i + 1) };
}

function b64ToBytes(b64: string): Bytes {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

async function pbkdf2(password: string, salt: Bytes, iterations: number, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, length * 8);
  return new Uint8Array(bits);
}

// Same format as scripts/hash-password.mjs: pbkdf2-sha256$<iterations>$<saltB64>$<hashB64>
export async function hashPassword(password: string, iterations = 210_000, salt?: Bytes): Promise<string> {
  const s = salt ?? crypto.getRandomValues(new Uint8Array(16));
  const h = await pbkdf2(password, s, iterations, 32);
  return `pbkdf2-sha256$${iterations}$${bytesToB64(s)}$${bytesToB64(h)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000) return false;
  let salt: Bytes;
  let expected: Bytes;
  try {
    salt = b64ToBytes(parts[2]);
    expected = b64ToBytes(parts[3]);
  } catch {
    return false;
  }
  const actual = await pbkdf2(password, salt, iterations, expected.length);
  let diff = actual.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

// Decides whether a dashboard request may proceed and for which project.
// - DASHBOARD_USERS set: HTTP Basic auth is required; the user's own project is used.
// - Not set, outside production: open, scoped to PROJECT_ID (local development).
// - Not set, in production: refused, unless DASHBOARD_AUTH=off (only when an upstream
//   proxy already authenticates every request).
export async function decideAccess(authorization: string | null, env: Record<string, string | undefined>): Promise<AccessDecision> {
  const users = parseUsers(env.DASHBOARD_USERS);
  if (users.length === 0) {
    const projectId = env.PROJECT_ID ?? 'project_local';
    if (env.NODE_ENV !== 'production' || env.DASHBOARD_AUTH === 'off') return { allow: true, projectId };
    return {
      allow: false,
      status: 503,
      message: 'Dashboard login is not configured. Set DASHBOARD_USERS (see docs/DEPLOY.md).',
    };
  }
  const creds = parseBasicAuth(authorization);
  if (!creds) return { allow: false, status: 401, message: 'Authentication required.' };
  const user = users.find((u) => u.username === creds.username);
  // Verify against a dummy hash when the user is unknown, so timing does not reveal usernames.
  const ok = await verifyPassword(creds.password, user?.hash ?? DUMMY_HASH);
  if (!user || !ok) return { allow: false, status: 401, message: 'Invalid credentials.' };
  return { allow: true, projectId: user.projectId };
}

const DUMMY_HASH = 'pbkdf2-sha256$210000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
