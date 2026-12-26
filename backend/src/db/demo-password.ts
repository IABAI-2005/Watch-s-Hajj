import crypto from 'node:crypto';

const MIN_DEMO_PASSWORD_LENGTH = 16;
// SHA-256 fingerprint of the old committed demo password. The literal is never stored.
const REJECTED_LEGACY_SHA256 = '804cfe2098555ad1f8ee84a0f5dac941c29b2afda082c336891e321b2626dda9';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * DEMO_PASSWORD is intentionally local-only and has no default.
 * Seeding and server startup refuse missing, placeholder, weak, or legacy values.
 */
export function requireDemoPassword(...args: [raw?: string]): string {
  const raw = args.length === 0 ? process.env.DEMO_PASSWORD : args[0];
  const password = typeof raw === 'string' ? raw : '';
  if (!password) {
    throw new Error('DEMO_PASSWORD must be set in environment or .env; no default is allowed');
  }
  if (password.startsWith('REPLACE_WITH_')) {
    throw new Error('DEMO_PASSWORD must be replaced with a real local value, not a placeholder');
  }
  if (sha256Hex(password) === REJECTED_LEGACY_SHA256) {
    throw new Error('DEMO_PASSWORD must not reuse the old committed demo password');
  }
  if (password.length < MIN_DEMO_PASSWORD_LENGTH) {
    throw new Error(`DEMO_PASSWORD must be at least ${MIN_DEMO_PASSWORD_LENGTH} characters`);
  }
  return password;
}
