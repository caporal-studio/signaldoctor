import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validateEditablePlan } from '@signaldoctor/tracking-plan';
import { scopedQuery, scopedTransaction } from './db.js';

export type StoredPlan = { yaml: string; updated_at: string; updated_by: string };
export type PlanRevision = { id: string; saved_at: string; saved_by: string };

export async function getStoredPlan(projectId: string): Promise<StoredPlan | null> {
  const { rows } = await scopedQuery(projectId,
    `SELECT yaml, updated_at, updated_by FROM project_plans WHERE project_id = $1`, [projectId]);
  return (rows[0] as StoredPlan | undefined) ?? null;
}

export async function listPlanHistory(projectId: string): Promise<PlanRevision[]> {
  const { rows } = await scopedQuery(projectId,
    `SELECT id::text, saved_at, saved_by FROM project_plan_history WHERE project_id = $1 ORDER BY saved_at DESC LIMIT 10`,
    [projectId]);
  return rows as PlanRevision[];
}

// The file plan the services fall back to, when the dashboard can read it (the production
// compose mounts the same files read-only into the dashboard).
export async function readFilePlan(projectId: string): Promise<{ path: string; yaml: string } | null> {
  const candidates = [
    process.env.TRACKING_PLAN_DIR && /^[A-Za-z0-9_-]{1,64}$/.test(projectId) ? join(process.env.TRACKING_PLAN_DIR, `${projectId}.yaml`) : null,
    process.env.TRACKING_PLAN_PATH ?? null,
  ].filter((p): p is string => !!p);
  for (const path of candidates) {
    try {
      return { path, yaml: await readFile(path, 'utf8') };
    } catch {
      // not present; try the next one
    }
  }
  return null;
}

export type SaveResult = { ok: true; savedAt: string } | { ok: false; error: string };

export async function saveStoredPlan(projectId: string, yaml: string, user: string): Promise<SaveResult> {
  const checked = validateEditablePlan(yaml);
  if (!checked.ok) return { ok: false, error: checked.error };
  const savedAt = await scopedTransaction(projectId, async (c) => {
    const { rows } = await c.query(
      `INSERT INTO project_plans (project_id, yaml, updated_by, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (project_id) DO UPDATE SET yaml = EXCLUDED.yaml, updated_by = EXCLUDED.updated_by, updated_at = now()
       RETURNING updated_at`,
      [projectId, yaml, user]);
    await c.query(`INSERT INTO project_plan_history (project_id, yaml, saved_by) VALUES ($1, $2, $3)`, [projectId, yaml, user]);
    return new Date(rows[0].updated_at).toISOString();
  });
  return { ok: true, savedAt };
}
