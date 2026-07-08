import { Worker } from 'bullmq';
import { EMPTY_PLAN } from '@signaldoctor/tracking-plan';
import { processEvent, type EventJob } from './process.js';
import { pgStore } from './db.js';
import { runSweep } from './reconcile/sweep.js';

const QUEUE_NAME = 'events';

// TODO(release-0.3 task 7): load the real TrackingPlan at boot instead of EMPTY_PLAN.
const plan = EMPTY_PLAN;

const worker = new Worker<EventJob>(
  QUEUE_NAME,
  async (job) => processEvent(job.data, pgStore, plan),
  { connection: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' } },
);

worker.on('completed', (job, result) => {
  console.log(`processed ${job.id}: ${JSON.stringify(result)}`);
});
worker.on('failed', (job, err) => {
  console.error(`failed ${job?.id}: ${err.message}`);
});

console.log('worker started, draining queue:', QUEUE_NAME);

const SWEEP_INTERVAL_MS = Number(process.env.SWEEP_INTERVAL_MS ?? 60_000);
const SWEEP_PROJECT_ID = process.env.PROJECT_ID ?? 'project_local';

setInterval(() => {
  runSweep(SWEEP_PROJECT_ID, pgStore, plan, new Date().toISOString())
    .then((r) => { if (r.flagged > 0) console.log(`sweep flagged ${r.flagged} orphan(s)`); })
    .catch((err) => console.error('sweep error:', err.message));
}, SWEEP_INTERVAL_MS);

console.log(`sweep scheduled every ${SWEEP_INTERVAL_MS}ms for ${SWEEP_PROJECT_ID}`);
