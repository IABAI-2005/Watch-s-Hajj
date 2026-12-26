/**
 * Device & GPS Timestamp Helpers for Pilgrim Watch Uplinks.
 * Replaces the previous Antigravity draft cleanly.
 *
 * - Captures device wall clock (`recordedAtMs`) and optional GPS fix time (`gpsTimestampMs`).
 * - Never confuses device timestamps with server receipt time (`receivedAtMs`).
 * - Enforces the 30-second location freshness threshold (`2026-12-26` clarification).
 */

export const POSITION_STALE_MS = 30_000;

export interface DeviceTimestamps {
  recordedAtMs: number;
  gpsTimestampMs: number | null;
}

export function captureDeviceTimestamps(
  gpsTimestampMs?: number | null,
  wallClockMs: number = Date.now()
): DeviceTimestamps {
  const validGps =
    typeof gpsTimestampMs === 'number' && Number.isFinite(gpsTimestampMs) && gpsTimestampMs > 0
      ? gpsTimestampMs
      : null;
  return {
    recordedAtMs: wallClockMs,
    gpsTimestampMs: validGps
  };
}

/**
 * Stamps an outgoing payload with `recordedAtMs` and optional `gpsTimestampMs`
 * without overwriting an already-stamped `recordedAtMs` (for outbox replay truth).
 */
export function stampUplinkPayload<T extends Record<string, unknown>>(
  payload: T,
  gpsTimestampMs?: number | null,
  wallClockMs: number = Date.now()
): T & DeviceTimestamps {
  const existingRecorded =
    typeof payload.recordedAtMs === 'number' && Number.isFinite(payload.recordedAtMs)
      ? payload.recordedAtMs
      : wallClockMs;
  const existingGps =
    typeof payload.gpsTimestampMs === 'number' && Number.isFinite(payload.gpsTimestampMs)
      ? payload.gpsTimestampMs
      : typeof gpsTimestampMs === 'number' && Number.isFinite(gpsTimestampMs) && gpsTimestampMs > 0
        ? gpsTimestampMs
        : null;

  return {
    ...payload,
    recordedAtMs: existingRecorded,
    gpsTimestampMs: existingGps
  };
}

/**
 * Extracts strictly the SERVER receipt timestamp from an acknowledgement response.
 * Never falls back to device `recorded_at_ms`.
 */
export function extractServerReceivedAtMs(response: unknown): number | null {
  if (!response || typeof response !== 'object') return null;
  const r = response as Record<string, unknown>;
  if (typeof r.receivedAtMs === 'number' && Number.isFinite(r.receivedAtMs)) return r.receivedAtMs;
  if (typeof r.received_at_ms === 'number' && Number.isFinite(r.received_at_ms)) return r.received_at_ms;
  return null;
}

/**
 * Computes elapsed whole seconds since a timestamp for `"آخر تحديث للموقع قبل N ثانية"`.
 */
export function secondsSinceTimestamp(recordedAtMs: number | null | undefined, nowMs: number = Date.now()): number | null {
  if (typeof recordedAtMs !== 'number' || !Number.isFinite(recordedAtMs) || recordedAtMs <= 0) {
    return null;
  }
  return Math.max(0, Math.floor((nowMs - recordedAtMs) / 1000));
}

export function isPositionStale(recordedAtMs: number | null | undefined, nowMs: number = Date.now()): boolean {
  if (typeof recordedAtMs !== 'number' || !Number.isFinite(recordedAtMs) || recordedAtMs <= 0) {
    return true;
  }
  return nowMs - recordedAtMs > POSITION_STALE_MS;
}
