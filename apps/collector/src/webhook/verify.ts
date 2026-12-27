import { createHmac, timingSafeEqual } from 'node:crypto';
import type { WebhookAcceptWhen, WebhookSignature } from '@signaldoctor/tracking-plan';
import { getPath } from './map.js';

function safeEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// Checks a platform's HMAC of the raw request body (WooCommerce, Shopify and similar sign the
// exact bytes they send, so the body must not be re-serialized before this check).
export function verifySignature(
  rawBody: string | undefined,
  secret: string | undefined,
  spec: WebhookSignature,
  provided: string | undefined,
): boolean {
  if (rawBody === undefined || !secret || !provided) return false;
  const digest = createHmac('sha256', secret).update(rawBody, 'utf8').digest();
  let given: Buffer;
  try {
    given = Buffer.from(provided.trim(), spec.encoding);
  } catch {
    return false;
  }
  return safeEqual(digest, given);
}

// Paid-status filter: true when the payload's field at accept_when.path is one of the values.
export function isAccepted(acceptWhen: WebhookAcceptWhen | undefined, payload: unknown): boolean {
  if (!acceptWhen) return true;
  const v = getPath(payload, acceptWhen.path);
  if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') return false;
  return acceptWhen.in.includes(String(v));
}
