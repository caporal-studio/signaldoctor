import { describe, it, expect, afterEach } from 'vitest';
import { hashToken, hashesEqual, isValidProjectId, lookupResolver, legacyResolver } from './tenancy.js';
import { assertSecureAuthConfig } from './auth.js';

const ORIG = { ...process.env };
afterEach(() => {
  process.env = { ...ORIG };
});

const tokens: Record<string, string> = {
  [hashToken('token-a')]: 'project_a',
  [hashToken('token-b')]: 'project_b',
  [hashToken('local-dev-token')]: 'project_local',
};
const lookup = async (h: string) => tokens[h] ?? null;

describe('lookupResolver (multi-project)', () => {
  it('maps each token to its own project only', async () => {
    const resolve = lookupResolver(lookup);
    expect(await resolve('token-a')).toBe('project_a');
    expect(await resolve('token-b')).toBe('project_b');
  });
  it('rejects unknown, empty and missing tokens', async () => {
    const resolve = lookupResolver(lookup);
    expect(await resolve('token-c')).toBeNull();
    expect(await resolve('')).toBeNull();
    expect(await resolve(undefined)).toBeNull();
  });
  it('refuses the dev token in production even if the seed row exists', async () => {
    process.env.NODE_ENV = 'production';
    expect(await lookupResolver(lookup)('local-dev-token')).toBeNull();
  });
  it('accepts the dev token outside production when it is in the database', async () => {
    delete process.env.NODE_ENV;
    expect(await lookupResolver(lookup)('local-dev-token')).toBe('project_local');
  });
  it('never passes the raw token to the lookup, only its hash', async () => {
    const seen: string[] = [];
    await lookupResolver(async (h) => { seen.push(h); return null; })('secret-token');
    expect(seen).toEqual([hashToken('secret-token')]);
    expect(seen[0]).not.toContain('secret-token');
  });
});

describe('legacyResolver (single-project)', () => {
  it('keeps the static COLLECTOR_TOKEN behaviour', async () => {
    process.env.COLLECTOR_TOKEN = 'a-real-token';
    process.env.PROJECT_ID = 'proj-x';
    expect(await legacyResolver()('a-real-token')).toBe('proj-x');
    expect(await legacyResolver()('other')).toBeNull();
  });
});

describe('helpers', () => {
  it('hashToken matches Postgres encode(sha256(...), hex)', () => {
    // sha256('local-dev-token') in hex: the same value the 007 migration backfill computes
    expect(hashToken('local-dev-token')).toBe('0cd48eed49739dfdd99efaef37d251aae5a80866e5954763c6597943fff5ce9b');
  });
  it('hashesEqual compares safely', () => {
    expect(hashesEqual('abc', 'abc')).toBe(true);
    expect(hashesEqual('abc', 'abd')).toBe(false);
    expect(hashesEqual('abc', 'abcd')).toBe(false);
  });
  it('isValidProjectId blocks path tricks', () => {
    expect(isValidProjectId('project_a')).toBe(true);
    expect(isValidProjectId('../etc')).toBe(false);
    expect(isValidProjectId('a/b')).toBe(false);
    expect(isValidProjectId('a.b')).toBe(false);
    expect(isValidProjectId('')).toBe(false);
  });
});

describe('assertSecureAuthConfig in multi-project mode', () => {
  it('does not require COLLECTOR_TOKEN in production when MULTI_PROJECT=true', () => {
    process.env.NODE_ENV = 'production';
    process.env.MULTI_PROJECT = 'true';
    delete process.env.COLLECTOR_TOKEN;
    expect(() => assertSecureAuthConfig()).not.toThrow();
  });
});
