import { Queue } from 'bullmq';
import type { CanonicalEvent } from '@signaldoctor/schema';

export type EventJob = { projectId: string; event: CanonicalEvent; receivedAt: string };

export const QUEUE_NAME = 'events';

let queue: Queue<EventJob> | undefined;

function getQueue(): Queue<EventJob> {
  if (!queue) {
    queue = new Queue<EventJob>(QUEUE_NAME, {
      connection: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' },
    });
  }
  return queue;
}

export async function enqueueEvent(job: EventJob): Promise<void> {
  await getQueue().add('event', job, { removeOnComplete: true, removeOnFail: 100 });
}
