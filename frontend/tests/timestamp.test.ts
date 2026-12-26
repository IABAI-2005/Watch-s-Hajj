import { describe, expect, it } from 'vitest';
import {
  captureDeviceTimestamps,
  extractServerReceivedAtMs,
  isPositionStale,
  POSITION_STALE_MS,
  secondsSinceTimestamp,
  stampUplinkPayload
} from '../src/lib/timestamp.ts';

describe('timestamp helpers (frontend)', () => {
  it('captures device wall clock and optional GPS timestamp cleanly', () => {
    const withGps = captureDeviceTimestamps(1_700_000_001_000, 1_700_000_002_000);
    expect(withGps).toEqual({ recordedAtMs: 1_700_000_002_000, gpsTimestampMs: 1_700_000_001_000 });

    const withoutGps = captureDeviceTimestamps(null, 1_700_000_002_000);
    expect(withoutGps).toEqual({ recordedAtMs: 1_700_000_002_000, gpsTimestampMs: null });
  });

  it('never overwrites an already-stamped recordedAtMs during outbox replay', () => {
    const original = { watchId: 'W-1', recordedAtMs: 10_000, gpsTimestampMs: 9_500 };
    const stamped = stampUplinkPayload(original, 99_000, 99_999);
    expect(stamped.recordedAtMs).toBe(10_000);
    expect(stamped.gpsTimestampMs).toBe(9_500);
  });

  it('extracts strictly server receipt time and never falls back to device recorded_at_ms', () => {
    expect(extractServerReceivedAtMs({ recorded_at_ms: 111 })).toBeNull();
    expect(extractServerReceivedAtMs({ receivedAtMs: 222, recorded_at_ms: 111 })).toBe(222);
    expect(extractServerReceivedAtMs({ received_at_ms: 333 })).toBe(333);
  });

  it('computes seconds ago and 30-second staleness accurately', () => {
    expect(secondsSinceTimestamp(10_000, 25_900)).toBe(15);
    expect(secondsSinceTimestamp(null, 25_900)).toBeNull();
    expect(isPositionStale(10_000, 10_000 + POSITION_STALE_MS)).toBe(false);
    expect(isPositionStale(10_000, 10_000 + POSITION_STALE_MS + 1)).toBe(true);
    expect(isPositionStale(null, 50_000)).toBe(true);
  });
});
