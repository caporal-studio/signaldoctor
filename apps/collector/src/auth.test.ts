import { describe, it, expect, afterEach } from 'vitest';
import { resolveProject, assertSecureAuthConfig } from './auth.js';

const ORIG = { ...process.env };
afterEach(() => {
  process.env = { ...ORIG };
});

describe('resolveProject', () => {
  it('accepts the matching token and returns the project id', () => {
    process.env.COLLECTOR_TOKEN = 'a-real-token';
    process.env.PROJECT_ID = 'proj-x';
    expect(resolveProject('a-real-token')).toBe('proj-x');
  });
  it('rejects a wrong token', () => {
    process.env.COLLECTOR_TOKEN = 'a-real-token';
    expect(resolveProject('nope')).toBeNull();
  });
  it('rejects a missing token', () => {
    process.env.COLLECTOR_TOKEN = 'a-real-token';
    expect(resolveProject(undefined)).toBeNull();
  });
  it('rejects a token of a different length without throwing (constant-time guard)', () => {
    process.env.COLLECTOR_TOKEN = 'a-real-token';
    expect(resolveProject('a-real-token-longer')).toBeNull();
    expect(resolveProject('short')).toBeNull();
  });
  it('still works in local dev with the default token when unset', () => {
    delete process.env.COLLECTOR_TOKEN;
    delete process.env.PROJECT_ID;
    expect(resolveProject('local-dev-token')).toBe('project_local');
  });
});

describe('assertSecureAuthConfig', () => {
  it('does nothing outside production (local dev)', () => {
    delete process.env.NODE_ENV;
    delete process.env.COLLECTOR_TOKEN;
    expect(() => assertSecureAuthConfig()).not.toThrow();
  });
  it('throws in production when COLLECTOR_TOKEN is unset', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.COLLECTOR_TOKEN;
    expect(() => assertSecureAuthConfig()).toThrow(/COLLECTOR_TOKEN/);
  });
  it('throws in production when COLLECTOR_TOKEN is the dev default', () => {
    process.env.NODE_ENV = 'production';
    process.env.COLLECTOR_TOKEN = 'local-dev-token';
    expect(() => assertSecureAuthConfig()).toThrow(/local-dev-token/);
  });
  it('passes in production with a real token', () => {
    process.env.NODE_ENV = 'production';
    process.env.COLLECTOR_TOKEN = 'a-long-random-production-token';
    expect(() => assertSecureAuthConfig()).not.toThrow();
  });
});
