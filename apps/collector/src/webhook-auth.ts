import { timingSafeEqual } from 'node:crypto';
import type { WebhookSpec } from '@signaldoctor/tracking-plan';

export function resolveWebhookSecret(spec: WebhookSpec): string | undefined {
  return process.env[spec.secret_env] || undefined;
}

// Constant-time string comparison. A length difference short-circuits to false
// (timingSafeEqual requires equal-length buffers); equal-length values are compared
// without an early-exit, avoiding a timing side-channel on the secret.
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function checkWebhookAuth(provided: string | undefined, spec: WebhookSpec): boolean {
  const expected = resolveWebhookSecret(spec);
  if (!expected || !provided) return false;
  return safeEqual(provided, expected);
}
