import Fastify, { type FastifyInstance } from 'fastify';
import { registerEventsRoute } from './routes/events.js';
import { enqueueEvent, type EventJob } from './queue.js';

export function buildServer(opts: { enqueue: (job: EventJob) => Promise<void> }): FastifyInstance {
  const app = Fastify({ logger: false });
  app.get('/health', async () => ({ ok: true }));
  registerEventsRoute(app, opts.enqueue);
  return app;
}

// Entrypoint (not used by tests).
if (import.meta.url === `file://${process.argv[1]}`) {
  const app = buildServer({ enqueue: enqueueEvent });
  const port = Number(process.env.PORT ?? 8080);
  app.listen({ port, host: '0.0.0.0' }).then(() => {
    // eslint-disable-next-line no-console
    console.log(`collector listening on :${port}`);
  });
}
