import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Webhook secrets that sign payloads (HMAC) cannot be stored as hashes, because verifying an
// HMAC needs the secret itself. They are stored encrypted with AES-256-GCM under
// WEBHOOK_SECRETS_KEY (32 random bytes, base64), which lives only in the environment.
const PREFIX = 'v1';

function keyFrom(keyB64: string | undefined): Buffer {
  if (!keyB64) throw new Error('WEBHOOK_SECRETS_KEY is not set');
  const key = Buffer.from(keyB64, 'base64');
  if (key.length !== 32) throw new Error('WEBHOOK_SECRETS_KEY must be 32 bytes, base64-encoded');
  return key;
}

export function encryptSecret(plain: string, keyB64: string | undefined): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(keyB64), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [PREFIX, iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

export function decryptSecret(stored: string, keyB64: string | undefined): string | undefined {
  const [prefix, iv, tag, ct] = stored.split(':');
  if (prefix !== PREFIX || !iv || !tag || !ct) return undefined;
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyFrom(keyB64), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}
