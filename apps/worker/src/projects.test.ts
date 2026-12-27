import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_PLAN } from '@signaldoctor/tracking-plan';
import { projectsToRun, forEachProject } from './projects.js';
import { createPlanLoader } from './plan.js';

describe('projectsToRun', () => {
  it('uses PROJECT_ID in single-project mode without touching the database', async () => {
    let called = false;
    const ids = await projectsToRun(async () => { called = true; return ['x']; }, { PROJECT_ID: 'p1' });
    expect(ids).toEqual(['p1']);
    expect(called).toBe(false);
  });
  it('lists active projects from the database in multi-project mode', async () => {
    const ids = await projectsToRun(async () => ['a', 'b'], { MULTI_PROJECT: 'true' });
    expect(ids).toEqual(['a', 'b']);
  });
});

describe('forEachProject', () => {
  it('runs the job once per project with that project id', async () => {
    const seen: string[] = [];
    await forEachProject(['a', 'b'], async (id) => { seen.push(id); }, () => {});
    expect(seen).toEqual(['a', 'b']);
  });
  it('keeps going when one project fails', async () => {
    const errors: string[] = [];
    const out = await forEachProject(
      ['a', 'b', 'c'],
      async (id) => { if (id === 'b') throw new Error('boom'); return id; },
      (id) => { errors.push(id); },
    );
    expect(out).toEqual(['a', 'c']);
    expect(errors).toEqual(['b']);
  });
});

describe('createPlanLoader (worker)', () => {
  it('reads a project plan from TRACKING_PLAN_DIR and falls back otherwise', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sd-wplans-'));
    writeFileSync(join(dir, 'project_a.yaml'), 'events:\n  purchase_completed:\n    required: [order_id]\n');
    const planFor = createPlanLoader(EMPTY_PLAN, dir);
    expect(Object.keys(planFor('project_a').events)).toEqual(['purchase_completed']);
    expect(planFor('project_b')).toBe(EMPTY_PLAN);
    expect(planFor('../x')).toBe(EMPTY_PLAN);
  });
});
