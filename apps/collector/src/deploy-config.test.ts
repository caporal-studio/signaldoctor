import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

// The production guards (dev-token refusal, backend-token checks, refusing a database role
// that bypasses row-level security) only run with NODE_ENV=production, and the RLS guard only
// with MULTI_PROJECT. This pins the production compose file so a service cannot silently run
// without them.
const compose = parse(readFileSync(new URL('../../../docker-compose.prod.yml', import.meta.url), 'utf8')) as {
  services: Record<string, { environment?: Record<string, string> }>;
};

describe('docker-compose.prod.yml', () => {
  for (const service of ['collector', 'worker', 'dashboard']) {
    it(`${service} runs in production mode and receives MULTI_PROJECT`, () => {
      const env = compose.services[service].environment ?? {};
      expect(env.NODE_ENV).toBe('production');
      expect(env.MULTI_PROJECT).toBe('${MULTI_PROJECT:-false}');
    });
    it(`${service} can be pointed at the non-privileged app role`, () => {
      expect(compose.services[service].environment?.DATABASE_URL).toMatch(/^\$\{APP_DATABASE_URL:-/);
    });
  }
});
