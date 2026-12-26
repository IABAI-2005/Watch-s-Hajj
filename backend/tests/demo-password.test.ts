import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { applySchema, openDatabase } from '../src/db/client.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { requireDemoPassword } from '../src/db/demo-password.ts';

const LEGACY_PASSWORD = String.fromCharCode(105, 115, 109, 97, 105, 108, 49, 42);
const THROWAWAY_PASSWORD = 'test-only-strong-demo-password-2026!';

describe('DEMO_PASSWORD bootstrap guard', () => {
  it('requires an explicit strong DEMO_PASSWORD with no fallback', () => {
    expect(() => requireDemoPassword(undefined)).toThrow(/DEMO_PASSWORD/);
    expect(() => requireDemoPassword('')).toThrow(/DEMO_PASSWORD/);
    expect(() => requireDemoPassword('short')).toThrow(/at least 16/);
    expect(() => requireDemoPassword('REPLACE_WITH_STRONG_DEMO_PASSWORD')).toThrow(/DEMO_PASSWORD/);
  });

  it('rejects the old committed demo password', () => {
    expect(() => requireDemoPassword(LEGACY_PASSWORD)).toThrow(/old/i);
  });

  it('returns a valid throwaway test password unchanged', () => {
    expect(requireDemoPassword(THROWAWAY_PASSWORD)).toBe(THROWAWAY_PASSWORD);
  });

  it('refuses to seed when DEMO_PASSWORD is missing or rejected', () => {
    const db = openDatabase(':memory:');
    applySchema(db);
    const previous = process.env.DEMO_PASSWORD;
    try {
      delete process.env.DEMO_PASSWORD;
      expect(() => seedDatabase(db, crypto.randomBytes(32))).toThrow(/DEMO_PASSWORD/);
      const count = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
      expect(count.c).toBe(0);

      process.env.DEMO_PASSWORD = LEGACY_PASSWORD;
      expect(() => seedDatabase(db, crypto.randomBytes(32))).toThrow(/old/i);
    } finally {
      if (previous === undefined) delete process.env.DEMO_PASSWORD;
      else process.env.DEMO_PASSWORD = previous;
      db.close();
    }
  });
});
