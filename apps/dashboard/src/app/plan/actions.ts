'use server';
import { revalidatePath } from 'next/cache';
import { requireRole, currentUser } from '../../lib/tenant.js';
import { saveStoredPlan, type SaveResult } from '../../lib/plans.js';

export async function savePlanAction(_prev: SaveResult | null, form: FormData): Promise<SaveResult> {
  let projectId: string;
  try {
    ({ projectId } = await requireRole('editor'));
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const yaml = String(form.get('yaml') ?? '');
  const result = await saveStoredPlan(projectId, yaml, await currentUser());
  if (result.ok) revalidatePath('/plan');
  return result;
}
