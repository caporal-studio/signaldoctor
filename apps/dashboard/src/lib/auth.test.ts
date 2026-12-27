import { describe, it, expect } from 'vitest';
import { parseUsers, parseBasicAuth, hashPassword, verifyPassword, decideAccess, hasRole } from './auth.js';

const basic = (u: string, p: string) => `Basic ${btoa(`${u}:${p}`)}`;

describe('password hashing', () => {
  it('verifies the right password and rejects a wrong one', async () => {
    const h = await hashPassword('s3cret', 10_000);
    expect(h.startsWith('pbkdf2-sha256$10000$')).toBe(true);
    expect(await verifyPassword('s3cret', h)).toBe(true);
    expect(await verifyPassword('S3cret', h)).toBe(false);
  });
  it('rejects malformed or weak hashes', async () => {
    expect(await verifyPassword('x', 'plain-text')).toBe(false);
    expect(await verifyPassword('x', 'pbkdf2-sha256$10$AAAA$AAAA')).toBe(false);
  });
});

describe('parseUsers / parseBasicAuth', () => {
  it('parses username:hash:project entries and drops bad ones', () => {
    const users = parseUsers('ana:pbkdf2-sha256$10000$a$b:project_a, broken, bob:h:../x, cid:h:p:owner, dan:h:p:editor');
    expect(users).toEqual([
      { username: 'ana', hash: 'pbkdf2-sha256$10000$a$b', projectId: 'project_a', role: 'viewer' },
      { username: 'dan', hash: 'h', projectId: 'p', role: 'editor' },
    ]);
  });
  it('decodes Basic auth and ignores other schemes', () => {
    expect(parseBasicAuth(basic('ana', 'p:w'))).toEqual({ username: 'ana', password: 'p:w' });
    expect(parseBasicAuth('Bearer abc')).toBeNull();
    expect(parseBasicAuth(null)).toBeNull();
  });
});

describe('decideAccess', () => {
  it('scopes each user to their own project', async () => {
    const env = {
      DASHBOARD_USERS: `ana:${await hashPassword('pa', 10_000)}:project_a,bob:${await hashPassword('pb', 10_000)}:project_b:admin`,
      NODE_ENV: 'production',
    };
    expect(await decideAccess(basic("ana", "pa"), env)).toEqual({ allow: true, projectId: "project_a", role: "viewer", username: "ana" });
    expect(await decideAccess(basic("bob", "pb"), env)).toEqual({ allow: true, projectId: "project_b", role: "admin", username: "bob" });
  });
  it('rejects a wrong password, an unknown user and a missing header', async () => {
    const env = { DASHBOARD_USERS: `ana:${await hashPassword('pa', 10_000)}:project_a` };
    expect(await decideAccess(basic('ana', 'pb'), env)).toMatchObject({ allow: false, status: 401 });
    expect(await decideAccess(basic('eve', 'pa'), env)).toMatchObject({ allow: false, status: 401 });
    expect(await decideAccess(null, env)).toMatchObject({ allow: false, status: 401 });
  });
  it('refuses to serve in production without configured users', async () => {
    expect(await decideAccess(null, { NODE_ENV: 'production' })).toMatchObject({ allow: false, status: 503 });
  });
  it('allows explicit opt-out behind an authenticating proxy', async () => {
    expect(await decideAccess(null, { NODE_ENV: 'production', DASHBOARD_AUTH: 'off', PROJECT_ID: 'p1' }))
      .toEqual({ allow: true, projectId: 'p1', role: 'viewer' });
  });
  it('stays open in local development, scoped to PROJECT_ID', async () => {
    expect(await decideAccess(null, {})).toEqual({ allow: true, projectId: 'project_local', role: 'admin' });
  });
});

describe('hasRole', () => {
  it('orders viewer < editor < admin and rejects unknown roles', () => {
    expect(hasRole('admin', 'editor')).toBe(true);
    expect(hasRole('editor', 'editor')).toBe(true);
    expect(hasRole('viewer', 'editor')).toBe(false);
    expect(hasRole('root', 'viewer')).toBe(false);
    expect(hasRole(null, 'viewer')).toBe(false);
  });
});
