import { Worker } from 'bullmq';
import { processEvent, type EventJob } from './process.js';
import { pgStore } from './db.js';

const QUEUE_NAME = 'events';

const worker = new Worker<EventJob>(
  QUEUE_NAME,
  async (job) => processEvent(job.data, pgStore),
  { connection: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' } },
);

worker.on('completed', (job, result) => {
  console.log(`processed ${job.id}: ${JSON.stringify(result)}`);
});
worker.on('failed', (job, err) => {
  console.error(`failed ${job?.id}: ${err.message}`);
});

console.log('worker started, draining queue:', QUEUE_NAME);
