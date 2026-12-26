import { describe, expect, it } from 'vitest';
import {
  computeBackoffMs,
  getDutyCycleIntervalMs,
  OutboxSyncEngine,
  performVerifiedWipe,
  type TransportOutcome,
  type WatchOutboxItem,
  type WatchStoragePort,
  type WatchTrackPoint
} from '../src/index.ts';

function createMemoryStorage(opts: { wipeOk?: boolean; failAppendOnce?: boolean } = {}): WatchStoragePort & {
  outbox: Map<string, WatchOutboxItem>;
  track: WatchTrackPoint[];
  meta: Map<string, unknown>;
} {
  const packages = new Map<string, unknown>();
  let progress: unknown = null;
  const track: WatchTrackPoint[] = [];
  const outbox = new Map<string, WatchOutboxItem>();
  const meta = new Map<string, unknown>();
  let failOnce = Boolean(opts.failAppendOnce);

  return {
    outbox,
    track,
    meta,
    async savePackage(key, value) {
      packages.set(key, value);
    },
    async loadPackage(key) {
      return packages.get(key) ?? null;
    },
    async saveProgress(value) {
      progress = value;
    },
    async loadProgress() {
      return progress;
    },
    async appendTrack(point) {
      if (failOnce) {
        failOnce = false;
        throw new Error('QuotaExceededError');
      }
      track.push({ ...point, id: track.length + 1 });
    },
    async loadTrack() {
      return [...track];
    },
    async deleteOldestTrackPoints(count) {
      const removed = track.splice(0, count);
      return removed.length;
    },
    async enqueueOutbox(item) {
      if (outbox.has(item.clientEventId)) return false;
      outbox.set(item.clientEventId, { ...item });
      return true;
    },
    async listOutbox() {
      return [...outbox.values()];
    },
    async updateOutboxItem(item) {
      outbox.set(item.clientEventId, { ...item });
    },
    async deleteOutboxItem(id) {
      outbox.delete(id);
    },
    async getMeta<T>(key: string) {
      return (meta.get(key) as T | undefined) ?? null;
    },
    async setMeta(key, value) {
      meta.set(key, value);
    },
    async wipeDatabase() {
      if (opts.wipeOk === false) {
        return { wiped: false, error: 'blocked by open handle' };
      }
      packages.clear();
      progress = null;
      track.length = 0;
      outbox.clear();
      meta.clear();
      return { wiped: true };
    }
  };
}

function makeItem(seq: number, id: string, eventType = 'sos', recordedAtMs = 1000 + seq): WatchOutboxItem {
  return {
    clientEventId: id,
    seq,
    channel: 'telemetry',
    eventType,
    payload: { watchId: 'W-0001', clientEventId: id, seq, eventType },
    recordedAtMs,
    gpsTimestampMs: null,
    queuedOffline: true,
    status: 'pending',
    attempts: 0,
    nextRetryAtMs: 0,
    lastError: null
  };
}

describe('OutboxSyncEngine (watch-core)', () => {
  it('computes bounded backoff from 5 s up to 60 s and matches duty-cycle intervals', () => {
    expect(computeBackoffMs(1)).toBe(5_000);
    expect(computeBackoffMs(2)).toBe(10_000);
    expect(computeBackoffMs(3)).toBe(20_000);
    expect(computeBackoffMs(4)).toBe(40_000);
    expect(computeBackoffMs(5)).toBe(60_000);
    expect(computeBackoffMs(10)).toBe(60_000);

    expect(getDutyCycleIntervalMs('normal')).toBe(300_000);
    expect(getDutyCycleIntervalMs('sos')).toBe(30_000);
    expect(getDutyCycleIntervalMs('standby')).toBe(3_600_000);
  });

  it('replays pending events in FIFO order, deduplicates by clientEventId, and marks acked only after server ack', async () => {
    const storage = createMemoryStorage();
    const sentIds: string[] = [];
    let clock = 10_000;

    const engine = new OutboxSyncEngine(
      storage,
      {
        async send(item): Promise<TransportOutcome> {
          sentIds.push(item.clientEventId);
          return {
            kind: 'acked',
            response: {
              accepted: true,
              deduplicated: false,
              stateEpoch: 1,
              receivedAtMs: clock + 50,
              ackId: `ACK-${item.seq}`,
              pendingCommands: []
            }
          };
        }
      },
      () => clock
    );

    expect((await engine.enqueue(makeItem(2, 'evt-2', 'location'))).added).toBe(true);
    expect((await engine.enqueue(makeItem(1, 'evt-1', 'sos'))).added).toBe(true);
    expect((await engine.enqueue(makeItem(1, 'evt-1', 'sos'))).added).toBe(false);

    const report = await engine.flush({ isOnline: true });
    expect(sentIds).toEqual(['evt-1', 'evt-2']);
    expect(report.acked).toBe(2);
    expect(report.remainingPending).toBe(0);
    expect(storage.outbox.get('evt-1')?.status).toBe('acked');
    expect(storage.outbox.get('evt-1')?.ackId).toBe('ACK-1');
  });

  it('never discards pending safety outbox events on 401/403 or network error, applying backoff', async () => {
    const storage = createMemoryStorage();
    let mode: 'net' | 'auth' = 'net';
    let now = 50_000;

    const engine = new OutboxSyncEngine(
      storage,
      {
        async send(): Promise<TransportOutcome> {
          if (mode === 'net') return { kind: 'network_error', message: 'offline' };
          return { kind: 'auth_error', status: 401, message: 'revoked' };
        }
      },
      () => now
    );

    await engine.enqueue(makeItem(1, 'sos-1', 'sos'));

    const netReport = await engine.flush({ isOnline: true });
    expect(netReport.acked).toBe(0);
    expect(netReport.backoffMs).toBe(5_000);
    expect(storage.outbox.get('sos-1')?.status).toBe('pending');

    // Backoff prevents immediate retry
    const skipped = await engine.flush({ isOnline: true });
    expect(skipped.attempted).toBe(0);

    // After backoff expires, 401 pauses without deleting the SOS event
    now += 5_000;
    mode = 'auth';
    const authReport = await engine.flush({ isOnline: true });
    expect(authReport.authRequired).toBe(true);
    expect(authReport.remainingPending).toBe(1);
    expect(storage.outbox.get('sos-1')?.status).toBe('pending');
  });

  it('prunes only oldest routine track points on quota pressure and never evicts safety outbox events', async () => {
    const storage = createMemoryStorage();
    const origAppend = storage.appendTrack.bind(storage);
    const engine = new OutboxSyncEngine(storage, {
      async send() {
        return { kind: 'network_error', message: 'offline' };
      }
    });

    await engine.enqueue(makeItem(1, 'sos-safe', 'sos'));
    await storage.appendTrack({ seq: 1, lat: 21.4, lon: 39.8, accuracy: 5, recordedAtMs: 100, gpsTimestampMs: null, batteryPct: 80 });
    await storage.appendTrack({ seq: 2, lat: 21.4, lon: 39.8, accuracy: 5, recordedAtMs: 200, gpsTimestampMs: null, batteryPct: 80 });

    // Trigger QuotaExceededError specifically on the next write inside recordTrackPoint
    let failOnce = true;
    storage.appendTrack = async (pt) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('QuotaExceededError');
      }
      await origAppend(pt);
    };

    const res = await engine.recordTrackPoint(
      { seq: 3, lat: 21.4, lon: 39.8, accuracy: 5, recordedAtMs: 300, gpsTimestampMs: null, batteryPct: 80 },
      10
    );
    expect(res.stored).toBe(true);
    expect(res.prunedCount).toBeGreaterThan(0);
    expect(res.storageWarning).not.toBeNull();
    expect(storage.outbox.has('sos-safe')).toBe(true);
  });

  it('reports wipeConfirmed honestly only when both IndexedDB and cache wipes succeed', async () => {
    const okStorage = createMemoryStorage({ wipeOk: true });
    expect(
      await performVerifiedWipe(okStorage, async () => ({ cleared: true }))
    ).toMatchObject({ indexeddbWiped: true, cacheWiped: true, wipeConfirmed: true });

    const badStorage = createMemoryStorage({ wipeOk: false });
    const fail1 = await performVerifiedWipe(badStorage, async () => ({ cleared: true }));
    expect(fail1.wipeConfirmed).toBe(false);
    expect(fail1.error).toContain('IndexedDB');

    const fail2 = await performVerifiedWipe(okStorage, async () => ({ cleared: false, error: 'cache failed' }));
    expect(fail2.wipeConfirmed).toBe(false);
    expect(fail2.error).toContain('Caches');
  });

  it('builds Field IoT outbox items preserving timestamps and handles 409 stale_epoch without discarding safety items', async () => {
    const storage = createMemoryStorage();
    let now = 50_000;
    const engine = new OutboxSyncEngine(
      storage,
      {
        async send(): Promise<TransportOutcome> {
          return { kind: 'stale_epoch', status: 409, message: 'CONFLICT_STALE_EPOCH' };
        }
      },
      () => now
    );

    const item = OutboxSyncEngine.fromFieldIoTPacket(
      {
        watchId: 'W-0001',
        clientEventId: 'iot-lost-1',
        stateEpoch: 1,
        simTimestampMs: 20_000,
        recordedAtMs: 18_500,
        gpsTimestampMs: 18_000,
        eventType: 'pilgrim_lost',
        compactPayload: { stageCode: 'umrah_tawaf' }
      },
      7,
      true
    );
    expect(item.channel).toBe('field_iot');
    expect(item.recordedAtMs).toBe(18_500);
    expect(item.gpsTimestampMs).toBe(18_000);

    await engine.enqueue(item);
    const report = await engine.flush({ isOnline: true });
    expect(report.staleEpoch).toBe(true);
    expect(report.remainingPending).toBe(1);
    expect(storage.outbox.get('iot-lost-1')?.status).toBe('pending');
  });

  it('enforces duty-cycle elapsed boundary for shouldUplinkRoutineLocation', () => {
    const storage = createMemoryStorage();
    let now = 1_000_000;
    const engine = new OutboxSyncEngine(
      storage,
      { async send() { return { kind: 'network_error', message: 'offline' }; } },
      () => now
    );

    expect(engine.shouldUplinkRoutineLocation('normal', null)).toBe(true);
    expect(engine.shouldUplinkRoutineLocation('normal', now - 299_999)).toBe(false);
    expect(engine.shouldUplinkRoutineLocation('normal', now - 300_000)).toBe(true);
    expect(engine.shouldUplinkRoutineLocation('sos', now - 29_999)).toBe(false);
    expect(engine.shouldUplinkRoutineLocation('sos', now - 30_000)).toBe(true);
  });
});
