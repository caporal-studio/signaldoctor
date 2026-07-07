import { extractTrackingParams } from './params.js';

type Config = { projectId: string; token: string; endpoint: string; mode?: 'observe' };

let config: Config | null = null;

export const SignalDoctor = {
  init(cfg: Config): void {
    config = { mode: 'observe', ...cfg };
  },

  async track(eventName: string, props: Record<string, unknown> = {}): Promise<void> {
    if (!config) throw new Error('SignalDoctor.init must be called before track');
    const params = extractTrackingParams(location.href);
    const event = {
      event_name: eventName,
      event_type: (props.event_type as string) ?? 'custom',
      timestamp: new Date().toISOString(),
      ...params,
      ...props,
    };
    await fetch(config.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
      body: JSON.stringify(event),
      keepalive: true,
    });
  },
};
