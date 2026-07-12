import { readFileSync } from 'node:fs';
import { parseTrackingPlan, EMPTY_PLAN, type TrackingPlan } from '@signaldoctor/tracking-plan';

export function loadPlan(): TrackingPlan {
  const path = process.env.TRACKING_PLAN_PATH ?? '/config/signaldoctor.yaml';
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    console.error(`tracking plan not found at ${path}; webhooks disabled (empty plan)`);
    return EMPTY_PLAN;
  }
  const parsed = parseTrackingPlan(text);
  if (!parsed.ok) {
    console.error(`tracking plan invalid (${path}): ${parsed.error}; empty plan`);
    return EMPTY_PLAN;
  }
  console.log(
    `tracking plan loaded from ${path}: ${Object.keys(parsed.plan.events).length} event(s), ${Object.keys(parsed.plan.webhooks).length} webhook(s)`,
  );
  return parsed.plan;
}
