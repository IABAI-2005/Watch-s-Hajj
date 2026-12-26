/**
 * Feature 003 — Pure Outbox, Retention, Duty-Cycle & Verified Wipe Engine (watch-core).
 * Zero browser APIs, zero network side effects; runs identically in Node/Vitest and browser.
 *
 * Canonical references: D-050, D-054, D-056, FR-002, FR-003, FR-006, FR-007, FR-009, FR-027.
 */

import { DEFAULT_WATCH_THRESHOLDS, type DutyCycleMode, type LoRaPayload, type UplinkResponse } from './types.ts';
import type { FieldIoTPacket } from './ritual-types.ts';

export const OUTBOX_BACKOFF_INITIAL_MS = 5_000;
export const OUTBOX_BACKOFF_MAX_MS = 60_000;
/** 24 hours of 10-second routine location track points (24 * 60 * 6 = 8,640). */
export const MAX_ROUTINE_TRACK_POINTS_24H = 8_640;

export type OutboxChannel = 'telemetry' | 'field_iot';
export type OutboxStatus = 'pending' | 'acked';

export interface WatchOutboxItem {
  clientEventId: string;
  seq: number;
  channel: OutboxChannel;
  eventType: string;
  payload: Record<string, unknown>;
  recordedAtMs: number;
  gpsTimestampMs: number | null;
  queuedOffline: boolean;
  status: OutboxStatus;
  attempts: number;
  nextRetryAtMs: number;
  receivedAtMs?: number;
  ackId?: string;
  lastError?: string | null;
}

export interface WatchTrackPoint {
  id?: number;
  seq: number;
  lat: number;
  lon: number;
  accuracy: number | null;
  recordedAtMs: number;
  gpsTimestampMs: number | null;
  batteryPct: number | null;
  simulated?: boolean;
}

export interface WatchWipeResult {
  indexeddbWiped: boolean;
  cacheWiped: boolean;
  wipeConfirmed: boolean;
  error?: string;
}

export interface WatchStoragePort {
  savePackage(key: 'hotel_package' | 'pilgrim_plan', value: unknown): Promise<void>;
  loadPackage(key: 'hotel_package' | 'pilgrim_plan'): Promise<unknown | null>;
  saveProgress(progress: unknown): Promise<void>;
  loadProgress(): Promise<unknown | null>;
  appendTrack(point: WatchTrackPoint): Promise<void>;
  loadTrack(): Promise<WatchTrackPoint[]>;
  deleteOldestTrackPoints(count: number): Promise<number>;
  enqueueOutbox(item: WatchOutboxItem): Promise<boolean>;
  listOutbox(): Promise<WatchOutboxItem[]>;
  updateOutboxItem(item: WatchOutboxItem): Promise<void>;
  deleteOutboxItem(clientEventId: string): Promise<void>;
  getMeta<T = unknown>(key: string): Promise<T | null>;
  setMeta(key: string, value: unknown): Promise<void>;
  wipeDatabase(): Promise<{ wiped: boolean; error?: string }>;
}

export type TransportOutcome =
  | { kind: 'acked'; response: UplinkResponse }
  | { kind: 'auth_error'; status: 401 | 403; message: string }
  | { kind: 'stale_epoch'; status: 409; message: string }
  | { kind: 'network_error'; message: string }
  | { kind: 'rejected'; status: number; message: string };

export interface WatchTransportPort {
  send(item: WatchOutboxItem): Promise<TransportOutcome>;
}

const DISCRETE_SAFETY_EVENTS = new Set([
  'sos',
  'off_route',
  'battery_low',
  'pilgrim_lost',
  'pilgrim_exhausted',
  'pilgrim_need_help',
  'pilgrim_finished',
  'guide_referral',
  'ritual_sequence_conflict',
  'confirmation_reversal_notice',
  'stage_summary'
]);

export function isDiscreteSafetyEvent(eventType: string): boolean {
  return DISCRETE_SAFETY_EVENTS.has(eventType);
}

/**
 * Exponential backoff bounded strictly between 5 s and 60 s.
 */
export function computeBackoffMs(attempts: number): number {
  const safeAttempts = Math.max(1, Math.floor(attempts));
  const ms = OUTBOX_BACKOFF_INITIAL_MS * Math.pow(2, safeAttempts - 1);
  return Math.min(OUTBOX_BACKOFF_MAX_MS, ms);
}

/**
 * Returns the configured network uplink interval for the watch duty cycle.
 * Normal = 5 min, SOS = 30 s, Standby = 60 min (never every 10 s routine fix).
 */
export function getDutyCycleIntervalMs(mode: DutyCycleMode): number {
  if (mode === 'sos') return DEFAULT_WATCH_THRESHOLDS.dutyCycleSosMs;
  if (mode === 'standby') return DEFAULT_WATCH_THRESHOLDS.dutyCycleStandbyMs;
  return DEFAULT_WATCH_THRESHOLDS.dutyCycleNormalMs;
}

export interface OutboxFlushReport {
  attempted: number;
  acked: number;
  deduplicated: number;
  remainingPending: number;
  authRequired: boolean;
  staleEpoch: boolean;
  backoffMs: number | null;
}

export class OutboxSyncEngine {
  private readonly storage: WatchStoragePort;
  private readonly transport: WatchTransportPort;
  private readonly nowMs: () => number;
  private flushing = false;
  private consecutiveFailures = 0;

  constructor(storage: WatchStoragePort, transport: WatchTransportPort, nowMs: () => number = () => Date.now()) {
    this.storage = storage;
    this.transport = transport;
    this.nowMs = nowMs;
  }

  /**
   * Append a routine track point locally. Under storage quota pressure or above the 24 h
   * routine cap, prune ONLY the oldest routine track points — NEVER discrete safety outbox events.
   */
  async recordTrackPoint(
    point: WatchTrackPoint,
    maxRoutinePoints = MAX_ROUTINE_TRACK_POINTS_24H
  ): Promise<{ stored: boolean; prunedCount: number; storageWarning: string | null }> {
    let prunedCount = 0;
    let storageWarning: string | null = null;

    const existing = await this.storage.loadTrack();
    if (existing.length >= maxRoutinePoints) {
      const toDrop = existing.length - maxRoutinePoints + 1;
      prunedCount = await this.storage.deleteOldestTrackPoints(toDrop);
    }

    try {
      await this.storage.appendTrack(point);
      return { stored: true, prunedCount, storageWarning };
    } catch {
      // Quota pressure: prune oldest routine track points first and retry once.
      const dropBatch = Math.max(1, Math.min(existing.length, 60));
      if (dropBatch > 0 && existing.length > 0) {
        prunedCount += await this.storage.deleteOldestTrackPoints(dropBatch);
        try {
          await this.storage.appendTrack(point);
          storageWarning = 'تم حذف أقدم نقاط المسار الروتينية فقط لإفساح مساحة تخزين';
          await this.storage.setMeta('storageWarning', storageWarning);
          return { stored: true, prunedCount, storageWarning };
        } catch {
          // fall through to honest full warning
        }
      }
      storageWarning = 'التخزين المحلي ممتلئ — لم تُحذف أحداث السلامة أو الطوارئ غير المرسلة';
      await this.storage.setMeta('storageWarning', storageWarning);
      return { stored: false, prunedCount, storageWarning };
    }
  }

  /**
   * Enqueue an event idempotently by `clientEventId`.
   * Discrete safety/operational events are never silently evicted before ack or formal handover.
   */
  async enqueue(item: WatchOutboxItem): Promise<{ added: boolean }> {
    const added = await this.storage.enqueueOutbox(item);
    return { added };
  }

  /**
   * Return whether a routine location upload is due according to the duty cycle.
   * Discrete events always bypass the duty cycle and upload immediately.
   */
  shouldUplinkRoutineLocation(
    mode: DutyCycleMode,
    lastRoutineUplinkMs: number | null,
    currentMs = this.nowMs()
  ): boolean {
    if (lastRoutineUplinkMs === null) return true;
    return currentMs - lastRoutineUplinkMs >= getDutyCycleIntervalMs(mode);
  }

  /**
   * Replay pending outbox items strictly in FIFO `seq` order.
   * - Ack-before-delivered: item becomes `acked` ONLY after server `{ accepted: true }`.
   * - On 401/403: NEVER discard pending items (D-054).
   * - On 409: pause and surface staleEpoch without discarding pending items.
   */
  async flush(options: { isOnline: boolean; forceIgnoreBackoff?: boolean }): Promise<OutboxFlushReport> {
    if (this.flushing) {
      const pending = (await this.storage.listOutbox()).filter((i) => i.status === 'pending');
      return {
        attempted: 0,
        acked: 0,
        deduplicated: 0,
        remainingPending: pending.length,
        authRequired: false,
        staleEpoch: false,
        backoffMs: null
      };
    }

    const all = await this.storage.listOutbox();
    const pending = all
      .filter((item) => item.status === 'pending')
      .sort((a, b) => a.seq - b.seq || a.recordedAtMs - b.recordedAtMs);

    if (!options.isOnline || pending.length === 0) {
      return {
        attempted: 0,
        acked: 0,
        deduplicated: 0,
        remainingPending: pending.length,
        authRequired: false,
        staleEpoch: false,
        backoffMs: null
      };
    }

    this.flushing = true;
    let attempted = 0;
    let acked = 0;
    let deduplicated = 0;
    let authRequired = false;
    let staleEpoch = false;
    let backoffMs: number | null = null;

    try {
      for (const item of pending) {
        const now = this.nowMs();
        if (!options.forceIgnoreBackoff && item.nextRetryAtMs > now) {
          backoffMs = item.nextRetryAtMs - now;
          break;
        }

        attempted += 1;
        const outcome = await this.transport.send(item);

        if (outcome.kind === 'acked' && outcome.response.accepted) {
          this.consecutiveFailures = 0;
          const updated: WatchOutboxItem = {
            ...item,
            status: 'acked',
            attempts: item.attempts + 1,
            receivedAtMs: outcome.response.receivedAtMs ?? now,
            ackId: outcome.response.ackId,
            lastError: null
          };
          await this.storage.updateOutboxItem(updated);
          acked += 1;
          if (outcome.response.deduplicated) deduplicated += 1;
          continue;
        }

        if (outcome.kind === 'auth_error') {
          // D-054: NEVER discard unsent outbox events on session expiry/revocation!
          authRequired = true;
          await this.storage.updateOutboxItem({
            ...item,
            attempts: item.attempts + 1,
            lastError: `auth_${outcome.status}`
          });
          break;
        }

        if (outcome.kind === 'stale_epoch') {
          staleEpoch = true;
          await this.storage.updateOutboxItem({
            ...item,
            attempts: item.attempts + 1,
            lastError: 'stale_epoch'
          });
          break;
        }

        if (outcome.kind === 'network_error') {
          this.consecutiveFailures += 1;
          backoffMs = computeBackoffMs(this.consecutiveFailures);
          await this.storage.updateOutboxItem({
            ...item,
            attempts: item.attempts + 1,
            nextRetryAtMs: this.nowMs() + backoffMs,
            lastError: outcome.message
          });
          break;
        }

        // Permanent validation rejection (400/404) or unaccepted ack: keep record flagged for visibility
        const rejLabel =
          outcome.kind === 'rejected'
            ? `rejected_${outcome.status}: ${outcome.message}`
            : 'unaccepted_response';
        this.consecutiveFailures += 1;
        backoffMs = computeBackoffMs(this.consecutiveFailures);
        await this.storage.updateOutboxItem({
          ...item,
          attempts: item.attempts + 1,
          nextRetryAtMs: this.nowMs() + backoffMs,
          lastError: rejLabel
        });
        if (isDiscreteSafetyEvent(item.eventType)) {
          break;
        }
      }
    } finally {
      this.flushing = false;
    }

    const remainingPending = (await this.storage.listOutbox()).filter((i) => i.status === 'pending').length;
    return {
      attempted,
      acked,
      deduplicated,
      remainingPending,
      authRequired,
      staleEpoch,
      backoffMs
    };
  }

  /**
   * Utility helper to build a Field IoT outbox item preserving device timestamps (D-055, D-056).
   */
  static fromFieldIoTPacket(
    packet: FieldIoTPacket,
    seq: number,
    queuedOffline: boolean
  ): WatchOutboxItem {
    const recordedAtMs = packet.recordedAtMs ?? packet.simTimestampMs ?? Date.now();
    const gpsTimestampMs = packet.gpsTimestampMs ?? null;
    return {
      clientEventId: packet.clientEventId,
      seq,
      channel: 'field_iot',
      eventType: packet.eventType,
      payload: {
        ...packet,
        recordedAtMs,
        gpsTimestampMs,
        queuedOffline
      },
      recordedAtMs,
      gpsTimestampMs,
      queuedOffline,
      status: 'pending',
      attempts: 0,
      nextRetryAtMs: 0,
      lastError: null
    };
  }

  /**
   * Utility helper to build a telemetry outbox item preserving device timestamps.
   */
  static fromTelemetryPayload(
    payload: LoRaPayload,
    queuedOffline: boolean
  ): WatchOutboxItem {
    const recordedAtMs = payload.recordedAtMs ?? Date.now();
    return {
      clientEventId: payload.clientEventId,
      seq: payload.seq,
      channel: 'telemetry',
      eventType: payload.eventType,
      payload: {
        ...payload,
        recordedAtMs,
        gpsTimestampMs: payload.gpsTimestampMs ?? null,
        queuedOffline
      },
      recordedAtMs,
      gpsTimestampMs: payload.gpsTimestampMs ?? null,
      queuedOffline,
      status: 'pending',
      attempts: 0,
      nextRetryAtMs: 0,
      lastError: null
    };
  }
}

/**
 * Perform honest device wipe: reports `wipeConfirmed: true` ONLY when BOTH
 * IndexedDB deletion and CacheStorage deletion actually ran and succeeded.
 */
export async function performVerifiedWipe(
  storage: Pick<WatchStoragePort, 'wipeDatabase'>,
  clearCaches: () => Promise<{ cleared: boolean; error?: string }>
): Promise<WatchWipeResult> {
  const dbRes = await storage.wipeDatabase();
  const cacheRes = await clearCaches();
  const errors: string[] = [];
  if (!dbRes.wiped && dbRes.error) errors.push(`IndexedDB: ${dbRes.error}`);
  if (!cacheRes.cleared && cacheRes.error) errors.push(`Caches: ${cacheRes.error}`);

  return {
    indexeddbWiped: dbRes.wiped,
    cacheWiped: cacheRes.cleared,
    wipeConfirmed: dbRes.wiped && cacheRes.cleared,
    error: errors.length > 0 ? errors.join('; ') : undefined
  };
}
