export interface FailureRateLimiterOptions {
  windowMs: number;
  maxFailures: number;
  now?: () => number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * In-memory sliding-window limiter for failed authentication attempts.
 * Successful authentication resets the bucket; blocked attempts do not grow it.
 */
export class FailureRateLimiter {
  private readonly attempts = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxFailures: number;
  private readonly now: () => number;

  constructor(options: FailureRateLimiterOptions) {
    this.windowMs = options.windowMs;
    this.maxFailures = options.maxFailures;
    this.now = options.now ?? Date.now;
  }

  private activeAttempts(key: string, nowMs: number): number[] {
    const cutoff = nowMs - this.windowMs;
    const recent = (this.attempts.get(key) ?? []).filter((timestamp) => timestamp > cutoff);
    if (recent.length === 0) this.attempts.delete(key);
    else this.attempts.set(key, recent);
    return recent;
  }

  check(key: string): RateLimitDecision {
    const nowMs = this.now();
    const recent = this.activeAttempts(key, nowMs);
    if (recent.length < this.maxFailures) return { allowed: true, retryAfterSeconds: 0 };
    const oldest = recent[0] ?? nowMs;
    const retryAfterMs = Math.max(1_000, oldest + this.windowMs - nowMs);
    return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1_000) };
  }

  recordFailure(key: string): void {
    const nowMs = this.now();
    const recent = this.activeAttempts(key, nowMs);
    recent.push(nowMs);
    this.attempts.set(key, recent);
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}

export const AUTH_RATE_LIMIT_WINDOW_MS = 5 * 60_000;
export const AUTH_RATE_LIMIT_MAX_FAILURES = 10;

export function createAuthFailureRateLimiter(): FailureRateLimiter {
  return new FailureRateLimiter({
    windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
    maxFailures: AUTH_RATE_LIMIT_MAX_FAILURES
  });
}
