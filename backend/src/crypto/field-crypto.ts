import crypto from 'node:crypto';

const IV_BYTES = 12;

export function encryptField(plaintext: string | null | undefined, key: Buffer): string | null {
  if (plaintext === null || plaintext === undefined) return null;
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
}

export function decryptField(encoded: string | null | undefined, key: Buffer): string | null {
  if (!encoded) return null;
  const parts = encoded.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid AES-256-GCM field payload');
  }
  const iv = Buffer.from(parts[0], 'base64');
  const tag = Buffer.from(parts[1], 'base64');
  const ct = Buffer.from(parts[2], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}
