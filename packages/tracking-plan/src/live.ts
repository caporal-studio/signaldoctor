import { parseTrackingPlan, type TrackingPlan } from './index.js';

// Plans saved from the dashboard may only name webhook secrets in the WEBHOOK_SECRET_* family,
// so an editor cannot point a webhook at an unrelated environment variable.
const EDITABLE_SECRET_ENV_RE = /^WEBHOOK_SECRET_[A-Z0-9_]{1,64}$/;
export const MAX_EDITABLE_PLAN_BYTES = 64 * 1024;

export function validateEditablePlan(yamlText: string): { ok: true; plan: TrackingPlan } | { ok: false; error: string } {
  if (new TextEncoder().encode(yamlText).length > MAX_EDITABLE_PLAN_BYTES) {
    return { ok: false, error: `plan is larger than ${MAX_EDITABLE_PLAN_BYTES / 1024} KB` };
  }
  const parsed = parseTrackingPlan(yamlText);
  if (!parsed.ok) return parsed;
  for (const [source, spec] of Object.entries(parsed.plan.webhooks)) {
    if (!EDITABLE_SECRET_ENV_RE.test(spec.secret_env)) {
      return { ok: false, error: `webhooks.${source}.secret_env must look like WEBHOOK_SECRET_<NAME>` };
    }
  }
  return parsed;
}

// Plans edited in the dashboard live in the database. Services keep a synchronous lookup
// (planFor) backed by an in-memory copy that is refreshed in the background, so an edit takes
// effect within one refresh interval and no restart is needed. A project without a stored plan,
// or with one that no longer validates, falls back to the file-based plan.
export type LivePlans = {
  planFor: (projectId: string) => TrackingPlan;
  refresh: () => Promise<void>;
  stop: () => void;
};

export function createLivePlans(opts: {
  fromFiles: (projectId: string) => TrackingPlan;
  listProjects: () => Promise<string[]>;
  fetchYaml: (projectId: string) => Promise<string | null>;
  intervalMs?: number;
  onError?: (projectId: string | null, error: Error) => void;
}): LivePlans {
  const stored = new Map<string, TrackingPlan>();
  const onError = opts.onError ?? ((p, e) => console.error(`plan refresh${p ? ` (${p})` : ''}: ${e.message}`));
  async function refresh() {
    let ids: string[];
    try {
      ids = await opts.listProjects();
    } catch (e) {
      onError(null, e as Error);
      return;
    }
    for (const id of ids) {
      try {
        const yaml = await opts.fetchYaml(id);
        const parsed = yaml === null ? null : validateEditablePlan(yaml);
        if (parsed?.ok) stored.set(id, parsed.plan);
        else {
          stored.delete(id);
          if (parsed && !parsed.ok) onError(id, new Error(`stored plan invalid, using file plan: ${parsed.error}`));
        }
      } catch (e) {
        // Keep the last good copy when the database is briefly unreachable.
        onError(id, e as Error);
      }
    }
    for (const id of [...stored.keys()]) if (!ids.includes(id)) stored.delete(id);
  }
  const timer = opts.intervalMs ? setInterval(() => { void refresh(); }, opts.intervalMs) : undefined;
  // Do not keep a process alive just for refreshes (Node timers have unref; browsers do not).
  (timer as unknown as { unref?: () => void } | undefined)?.unref?.();
  return {
    planFor: (projectId) => stored.get(projectId) ?? opts.fromFiles(projectId),
    refresh,
    stop: () => { if (timer) clearInterval(timer); },
  };
}
