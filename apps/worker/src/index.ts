import { Worker } from 'bullmq';
import { processEvent, type EventJob } from './process.js';
import { pgStore, listActiveProjects, fetchStoredPlan } from './db.js';
import { processComplement } from './expected/complement.js';
import { createLivePlans } from '@signaldoctor/tracking-plan';
import { runSweep } from './reconcile/sweep.js';
import { runFieldEvaluation } from './fieldstats/evaluate.js';
import { runVolumeEvaluation } from './volume/evaluate.js';
import { runDestinationEvaluation } from './expected/evaluate.js';
import { runNotifications } from './alerts/notify.js';
import { loadPlan, createPlanLoader } from './plan.js';
import { projectsToRun, forEachProject } from './projects.js';

const QUEUE_NAME = 'events';

// Each job carries its projectId; the plan is resolved per project: the plan edited in the
// dashboard (refreshed every PLAN_REFRESH_MS), else TRACKING_PLAN_DIR/<projectId>.yaml, else
// the shared plan.
const live = createLivePlans({
  fromFiles: createPlanLoader(loadPlan()),
  listProjects: () => projectsToRun(listActiveProjects),
  fetchYaml: fetchStoredPlan,
  intervalMs: Number(process.env.PLAN_REFRESH_MS ?? 15_000),
});
await live.refresh();
const planFor = live.planFor;
const mode = process.env.MULTI_PROJECT === 'true' ? 'multi-project' : 'single-project';

type QueueJob = EventJob | ({ kind: 'complement' } & Parameters<typeof processComplement>[0]);
const worker = new Worker<QueueJob>(
  QUEUE_NAME,
  async (job) => {
    const data = job.data;
    if ('kind' in data && data.kind === 'complement') return processComplement(data, pgStore);
    return processEvent(data as EventJob, pgStore, planFor(data.projectId));
  },
  { connection: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' } },
);

worker.on('completed', (job, result) => {
  console.log(`processed ${job.id}: ${JSON.stringify(result)}`);
});
worker.on('failed', (job, err) => {
  console.error(`failed ${job?.id}: ${err.message}`);
});

console.log(`worker started (${mode}), draining queue:`, QUEUE_NAME);

// Runs a periodic job for every project in scope, logging per-project failures.
function everyProject(label: string, job: (projectId: string) => Promise<unknown>): () => void {
  return () => {
    projectsToRun(listActiveProjects)
      .then((ids) => forEachProject(ids, job, (id, err) => console.error(`${label} error (${id}):`, err.message)))
      .catch((err) => console.error(`${label}: could not list projects:`, err.message));
  };
}

const SWEEP_INTERVAL_MS = Number(process.env.SWEEP_INTERVAL_MS ?? 60_000);

setInterval(everyProject('sweep', async (id) => {
  const r = await runSweep(id, pgStore, planFor(id), new Date().toISOString());
  if (r.flagged > 0) console.log(`sweep flagged ${r.flagged} orphan(s) for ${id}`);
}), SWEEP_INTERVAL_MS);

console.log(`sweep scheduled every ${SWEEP_INTERVAL_MS}ms`);

const FIELD_EVAL_INTERVAL_MS = Number(process.env.FIELD_EVAL_INTERVAL_MS ?? 60_000);

setInterval(everyProject('field-eval', async (id) => {
  const r = await runFieldEvaluation(id, pgStore, planFor(id), new Date().toISOString());
  if (r.flagged > 0) console.log(`field-eval flagged ${r.flagged} break(s) for ${id}`);
}), FIELD_EVAL_INTERVAL_MS);

console.log(`field-eval scheduled every ${FIELD_EVAL_INTERVAL_MS}ms`);

const VOLUME_EVAL_INTERVAL_MS = Number(process.env.VOLUME_EVAL_INTERVAL_MS ?? 60_000);

setInterval(everyProject('volume-eval', async (id) => {
  const r = await runVolumeEvaluation(id, pgStore, planFor(id), new Date().toISOString());
  if (r.flagged > 0) console.log(`volume-eval flagged ${r.flagged} drop(s) for ${id}`);
}), VOLUME_EVAL_INTERVAL_MS);

console.log(`volume-eval scheduled every ${VOLUME_EVAL_INTERVAL_MS}ms`);

const NOTIFY_INTERVAL_MS = Number(process.env.NOTIFY_INTERVAL_MS ?? 30_000);
setInterval(everyProject('slack', async (id) => {
  const r = await runNotifications(id, pgStore, { dashboardUrl: process.env.DASHBOARD_PUBLIC_URL });
  if (r.sent > 0) console.log(`slack: sent ${r.sent} incident(s) for ${id}`);
  if (r.failed) console.error(`slack: could not notify for ${id} (will retry)`);
}), NOTIFY_INTERVAL_MS);

setInterval(everyProject('destination-eval', async (id) => {
  const r = await runDestinationEvaluation(id, pgStore, planFor(id), new Date().toISOString());
  if (r.flagged > 0) console.log(`destination-eval flagged ${r.flagged} missing destination(s) for ${id}`);
}), VOLUME_EVAL_INTERVAL_MS);

const FIELD_STATS_GC_INTERVAL_MS = Number(process.env.FIELD_STATS_GC_INTERVAL_MS ?? 86_400_000);
const FIELD_STATS_RETENTION_DAYS = Number(process.env.FIELD_STATS_RETENTION_DAYS ?? 30);
const VOLUME_RETENTION_DAYS = Number(process.env.VOLUME_RETENTION_DAYS ?? 30);
const EVENT_DESTINATIONS_RETENTION_DAYS = Number(process.env.EVENT_DESTINATIONS_RETENTION_DAYS ?? 30);

setInterval(everyProject('retention', async (id) => {
  await pgStore.pruneFieldStats(id, FIELD_STATS_RETENTION_DAYS);
  await pgStore.pruneVolumeData(id, VOLUME_RETENTION_DAYS);
  await pgStore.pruneEventDestinations(id, EVENT_DESTINATIONS_RETENTION_DAYS);
}), FIELD_STATS_GC_INTERVAL_MS);

console.log(
  `retention scheduled every ${FIELD_STATS_GC_INTERVAL_MS}ms ` +
    `(field-stats ${FIELD_STATS_RETENTION_DAYS}d, volume ${VOLUME_RETENTION_DAYS}d, destinations ${EVENT_DESTINATIONS_RETENTION_DAYS}d)`,
);
