import { extractTrackingParams } from './params.js';
import { installInterceptor, recentHits } from './interceptor.js';
import { correlateDestinations } from './correlate.js';

type Config = { projectId: string; token: string; endpoint: string; mode?: 'observe'; destinationWindowMs?: number };

let config: Config | null = null;

const DEFAULT_WINDOW_MS = 2000;

export const SignalDoctor = {
  init(cfg: Config): void {
    config = { mode: 'observe', ...cfg };
    try {
      installInterceptor();
    } catch {
      /* interceptor must never break init */
    }
  },

  async track(eventName: string, props: Record<string, unknown> = {}): Promise<void> {
    if (!config) throw new Error('SignalDoctor.init must be called before track');
    const params = extractTrackingParams(location.href);
    const eventType = (props.event_type as string) ?? 'custom';
    const destination = correlateDestinations(recentHits(), eventType, Date.now(), config.destinationWindowMs ?? DEFAULT_WINDOW_MS);
    const event = {
      event_name: eventName,
      event_type: eventType,
      timestamp: new Date().toISOString(),
      ...params,
      ...props,
      ...(destination.length > 0 ? { destination } : {}),
    };
    await fetch(config.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
      body: JSON.stringify(event),
      keepalive: true,
    });
  },
};
