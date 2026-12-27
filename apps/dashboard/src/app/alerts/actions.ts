'use server';
import { revalidatePath } from 'next/cache';
import { requireRole, currentUser } from '../../lib/tenant.js';
import { saveAlertSettings, sendTestAlert, type AlertResult } from '../../lib/alerts.js';

export async function saveAlertsAction(_prev: AlertResult | null, form: FormData): Promise<AlertResult> {
  let projectId: string;
  try { ({ projectId } = await requireRole('admin')); } catch (e) { return { ok: false, error: (e as Error).message }; }
  if (form.get('intent') === 'test') return sendTestAlert(projectId);
  const result = await saveAlertSettings(projectId, {
    webhookUrl: String(form.get('webhook') ?? ''),
    minSeverity: String(form.get('min_severity') ?? 'high'),
    enabled: form.get('enabled') === 'on',
  }, await currentUser());
  if (result.ok) revalidatePath('/alerts');
  return result;
}
