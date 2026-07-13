import { Worker } from 'bullmq';
import { processEvent, type EventJob } from './process.js';
import { pgStore } from './db.js';
import { runSweep } from './reconcile/sweep.js';
import { runFieldEvaluation } from './fieldstats/evaluate.js';
import { runVolumeEvaluation } from './volume/evaluate.js';
import { loadPlan } from './plan.js';

const QUEUE_NAME = 'events';

const plan = loadPlan();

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

const FIELD_EVAL_INTERVAL_MS = Number(process.env.FIELD_EVAL_INTERVAL_MS ?? 60_000);

setInterval(() => {
  runFieldEvaluation(SWEEP_PROJECT_ID, pgStore, plan, new Date().toISOString())
    .then((r) => { if (r.flagged > 0) console.log(`field-eval flagged ${r.flagged} break(s)`); })
    .catch((err) => console.error('field-eval error:', err.message));
}, FIELD_EVAL_INTERVAL_MS);

console.log(`field-eval scheduled every ${FIELD_EVAL_INTERVAL_MS}ms`);

const VOLUME_EVAL_INTERVAL_MS = Number(process.env.VOLUME_EVAL_INTERVAL_MS ?? 60_000);

setInterval(() => {
  runVolumeEvaluation(SWEEP_PROJECT_ID, pgStore, plan, new Date().toISOString())
    .then((r) => { if (r.flagged > 0) console.log(`volume-eval flagged ${r.flagged} drop(s)`); })
    .catch((err) => console.error('volume-eval error:', err.message));
}, VOLUME_EVAL_INTERVAL_MS);

console.log(`volume-eval scheduled every ${VOLUME_EVAL_INTERVAL_MS}ms`);

const FIELD_STATS_GC_INTERVAL_MS = Number(process.env.FIELD_STATS_GC_INTERVAL_MS ?? 86_400_000);
const FIELD_STATS_RETENTION_DAYS = Number(process.env.FIELD_STATS_RETENTION_DAYS ?? 30);

setInterval(() => {
  pgStore
    .pruneFieldStats(SWEEP_PROJECT_ID, FIELD_STATS_RETENTION_DAYS)
    .catch((err) => console.error('field-stats gc error:', err.message));
}, FIELD_STATS_GC_INTERVAL_MS);

console.log(`field-stats gc scheduled every ${FIELD_STATS_GC_INTERVAL_MS}ms (retention ${FIELD_STATS_RETENTION_DAYS}d)`);

const VOLUME_RETENTION_DAYS = Number(process.env.VOLUME_RETENTION_DAYS ?? 30);

setInterval(() => {
  pgStore.pruneVolumeData(SWEEP_PROJECT_ID, VOLUME_RETENTION_DAYS)
    .catch((err) => console.error('volume gc error:', err.message));
}, FIELD_STATS_GC_INTERVAL_MS);

console.log(`volume gc scheduled every ${FIELD_STATS_GC_INTERVAL_MS}ms (retention ${VOLUME_RETENTION_DAYS}d)`);

const EVENT_DESTINATIONS_RETENTION_DAYS = Number(process.env.EVENT_DESTINATIONS_RETENTION_DAYS ?? 30);

setInterval(() => {
  pgStore.pruneEventDestinations(SWEEP_PROJECT_ID, EVENT_DESTINATIONS_RETENTION_DAYS)
    .catch((err) => console.error('event-destinations gc error:', err.message));
}, FIELD_STATS_GC_INTERVAL_MS);

console.log(`event-destinations gc scheduled every ${FIELD_STATS_GC_INTERVAL_MS}ms (retention ${EVENT_DESTINATIONS_RETENTION_DAYS}d)`);
