import { Queue } from 'bullmq';
import type { CanonicalEvent, DestinationComplement } from '@signaldoctor/schema';

// origin: the browser's Origin header, kept so a destination complement from another site is ignored.
export type EventJob = { projectId: string; event: CanonicalEvent; receivedAt: string; origin?: string };
export type ComplementJob = { kind: 'complement'; projectId: string; complement: DestinationComplement; receivedAt: string; origin?: string };

export const QUEUE_NAME = 'events';

let queue: Queue<EventJob | ComplementJob> | undefined;

function getQueue(): Queue<EventJob | ComplementJob> {
  if (!queue) {
    queue = new Queue<EventJob | ComplementJob>(QUEUE_NAME, {
      connection: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' },
    });
  }
  return queue;
}

export async function enqueueEvent(job: EventJob): Promise<void> {
  await getQueue().add('event', job, { removeOnComplete: true, removeOnFail: 100 });
}

export async function enqueueComplement(job: ComplementJob): Promise<void> {
  await getQueue().add('complement', job, { removeOnComplete: true, removeOnFail: 100 });
}
