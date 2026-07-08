import type { WebhookSpec } from '@signaldoctor/tracking-plan';

export function resolveWebhookSecret(spec: WebhookSpec): string | undefined {
  return process.env[spec.secret_env] || undefined;
}

export function checkWebhookAuth(provided: string | undefined, spec: WebhookSpec): boolean {
  const expected = resolveWebhookSecret(spec);
  if (!expected || !provided) return false;
  return provided === expected;
}
