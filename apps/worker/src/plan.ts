import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTrackingPlan, EMPTY_PLAN, type TrackingPlan } from '@signaldoctor/tracking-plan';

const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function readPlan(path: string): TrackingPlan | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  const parsed = parseTrackingPlan(text);
  if (!parsed.ok) {
    console.error(`tracking plan invalid (${path}): ${parsed.error}; running with empty plan`);
    return EMPTY_PLAN;
  }
  return parsed.plan;
}

export function loadPlan(): TrackingPlan {
  const path = process.env.TRACKING_PLAN_PATH ?? '/config/signaldoctor.yaml';
  const plan = readPlan(path);
  if (!plan) {
    console.error(`tracking plan not found at ${path}; running with empty plan (no checks/reconciliation)`);
    return EMPTY_PLAN;
  }
  console.log(`tracking plan loaded from ${path}: ${Object.keys(plan.events).length} event(s)`);
  return plan;
}

// Multi-project: TRACKING_PLAN_DIR/<projectId>.yaml when present, otherwise the shared plan.
export function createPlanLoader(
  fallback: TrackingPlan,
  dir: string | undefined = process.env.TRACKING_PLAN_DIR,
): (projectId: string) => TrackingPlan {
  const cache = new Map<string, TrackingPlan>();
  return (projectId) => {
    const hit = cache.get(projectId);
    if (hit) return hit;
    let plan = fallback;
    if (dir && PROJECT_ID_RE.test(projectId)) {
      plan = readPlan(join(dir, `${projectId}.yaml`)) ?? fallback;
    }
    cache.set(projectId, plan);
    return plan;
  };
}
