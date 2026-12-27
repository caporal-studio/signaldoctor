import { describe, it, expect, vi, beforeEach } from 'vitest';

let current = new Headers();
vi.mock('next/headers', () => ({ headers: async () => current }));
const { requireRole, currentRole } = await import('./tenant.js');

beforeEach(() => { current = new Headers({ 'x-sd-project': 'loja_a' }); });

describe('requireRole', () => {
  it('lets an editor save and refuses a viewer', async () => {
    current.set('x-sd-role', 'editor');
    await expect(requireRole('editor')).resolves.toEqual({ projectId: 'loja_a', role: 'editor' });
    current.set('x-sd-role', 'viewer');
    await expect(requireRole('editor')).rejects.toThrow(/editor role/);
  });
  it('treats a missing or unknown role as viewer', async () => {
    expect(await currentRole()).toBe('viewer');
    current.set('x-sd-role', 'root');
    expect(await currentRole()).toBe('viewer');
    await expect(requireRole('admin')).rejects.toThrow();
  });
});
