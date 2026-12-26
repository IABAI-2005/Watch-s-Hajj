import { describe, expect, it } from 'vitest';
import type { TransportOutcome, WatchOutboxItem, WatchStoragePort, WatchTrackPoint } from '@spw/watch-core';
import { executeHonestHandoverWipe, type WipeReportPayload } from '../src/watch/handover-wipe.ts';
import { createWatchOutboxSync } from '../src/watch/outbox-sync.ts';
import type { StorageAdapter } from '../src/watch/adapters/storage.adapter.ts';

function createStubStorage(): StorageAdapter & { items: WatchOutboxItem[]; wipeCalls: number } {
  const items: WatchOutboxItem[] = [];
  const track: WatchTrackPoint[] = [];
  const meta = new Map<string, unknown>();
  let wipeCalls = 0;

  const base: WatchStoragePort = {
    async savePackage() {},
    async loadPackage() { return null; },
    async saveProgress() {},
    async loadProgress() { return null; },
    async appendTrack(pt) { track.push(pt); },
    async loadTrack() { return [...track]; },
    async deleteOldestTrackPoints(count) { return track.splice(0, count).length; },
    async enqueueOutbox(item) {
      if (items.some((x) => x.clientEventId === item.clientEventId)) return false;
      items.push({ ...item });
      return true;
    },
    async listOutbox() { return items.map((x) => ({ ...x })); },
    async updateOutboxItem(item) {
      const idx = items.findIndex((x) => x.clientEventId === item.clientEventId);
      if (idx >= 0) items[idx] = { ...item };
    },
    async deleteOutboxItem(id) {
      const idx = items.findIndex((x) => x.clientEventId === id);
      if (idx >= 0) items.splice(idx, 1);
    },
    async getMeta<T>(key: string) { return (meta.get(key) as T | undefined) ?? null; },
    async setMeta(key, value) { meta.set(key, value); },
    async wipeDatabase() {
      items.length = 0;
      track.length = 0;
      meta.clear();
      return { wiped: true };
    }
  };

  return {
    ...base,
    items,
    get wipeCalls() { return wipeCalls; },
    async wipeAll() {
      wipeCalls += 1;
      await base.wipeDatabase();
      return { indexeddbWiped: true, cacheWiped: true, wipeConfirmed: true };
    }
  };
}

function makeTelemetryItem(clientEventId: string, seq: number, eventType = 'sos'): WatchOutboxItem {
  return {
    clientEventId,
    seq,
    channel: 'telemetry',
    eventType,
    payload: { watchId: 'W-0001', clientEventId, seq, eventType },
    recordedAtMs: 1_000 * seq,
    gpsTimestampMs: null,
    queuedOffline: true,
    status: 'pending',
    attempts: 0,
    nextRetryAtMs: 0,
    lastError: null
  };
}

describe('executeHonestHandoverWipe', () => {
  it('flushes all pending items FIFO before wiping and reports unsentEventsAction = flushed', async () => {
    const storage = createStubStorage();
    const sentOrder: string[] = [];
    const reports: WipeReportPayload[] = [];
    await storage.enqueueOutbox(makeTelemetryItem('evt-1', 1, 'sos'));
    await storage.enqueueOutbox(makeTelemetryItem('evt-2', 2, 'location'));

    const sync = createWatchOutboxSync(storage, {
      async send(item): Promise<TransportOutcome> {
        sentOrder.push(item.clientEventId);
        return {
          kind: 'acked',
          response: {
            accepted: true,
            deduplicated: false,
            stateEpoch: 1,
            receivedAtMs: 9_000,
            ackId: `ACK-${item.clientEventId}`,
            pendingCommands: []
          }
        };
      }
    });

    const result = await executeHonestHandoverWipe({
      unsentAction: 'flushed',
      isOnline: true,
      storage,
      flushOutbox: (opts) => sync.engine.flush(opts),
      submitWipeReport: async (body) => {
        reports.push(body);
        return { ok: true };
      }
    });

    expect(sentOrder).toEqual(['evt-1', 'evt-2']);
    expect(result.status).toBe('completed');
    if (result.status === 'completed') {
      expect(result.effectiveAction).toBe('flushed');
      expect(result.countBefore).toBe(2);
    }
    expect(storage.wipeCalls).toBe(1);
    expect(storage.items).toHaveLength(0);
    expect(reports).toEqual([
      {
        unsentEventsAction: 'flushed',
        unsentEventsCount: 2,
        indexeddbWiped: true,
        cacheWiped: true,
        failureNote: null
      }
    ]);
  });

  it('aborts wipe when offline with pending events and keeps SOS intact in outbox', async () => {
    const storage = createStubStorage();
    const reports: WipeReportPayload[] = [];
    await storage.enqueueOutbox(makeTelemetryItem('sos-offline', 1, 'sos'));

    const result = await executeHonestHandoverWipe({
      unsentAction: 'flushed',
      isOnline: false,
      storage,
      flushOutbox: async () => {
        throw new Error('flush should not be called while offline');
      },
      submitWipeReport: async (body) => {
        reports.push(body);
        return { ok: true };
      }
    });

    expect(result).toEqual({
      status: 'flush_failed',
      reason: 'offline',
      attempted: 0,
      acked: 0,
      remainingPending: 1
    });
    expect(storage.wipeCalls).toBe(0);
    expect(reports).toHaveLength(0);
    expect(storage.items).toHaveLength(1);
    expect(storage.items[0].status).toBe('pending');
  });

  it('aborts wipe on auth_error (403) without recording flushed or discarding pending events', async () => {
    const storage = createStubStorage();
    const reports: WipeReportPayload[] = [];
    await storage.enqueueOutbox(makeTelemetryItem('sos-auth', 1, 'sos'));

    const sync = createWatchOutboxSync(storage, {
      async send(): Promise<TransportOutcome> {
        return { kind: 'auth_error', status: 403, message: 'Forbidden' };
      }
    });

    const result = await executeHonestHandoverWipe({
      unsentAction: 'flushed',
      isOnline: true,
      storage,
      flushOutbox: (opts) => sync.engine.flush(opts),
      submitWipeReport: async (body) => {
        reports.push(body);
        return { ok: true };
      }
    });

    expect(result).toEqual({
      status: 'flush_failed',
      reason: 'auth_required',
      attempted: 1,
      acked: 0,
      remainingPending: 1
    });
    expect(storage.wipeCalls).toBe(0);
    expect(reports).toHaveLength(0);
    expect(storage.items).toHaveLength(1);
  });

  it('aborts wipe on partial network failure leaving unsent event intact', async () => {
    const storage = createStubStorage();
    const reports: WipeReportPayload[] = [];
    await storage.enqueueOutbox(makeTelemetryItem('evt-ok', 1, 'location'));
    await storage.enqueueOutbox(makeTelemetryItem('evt-fail', 2, 'sos'));

    const sync = createWatchOutboxSync(storage, {
      async send(item): Promise<TransportOutcome> {
        if (item.clientEventId === 'evt-ok') {
          return {
            kind: 'acked',
            response: {
              accepted: true,
              deduplicated: false,
              stateEpoch: 1,
              receivedAtMs: 5_000,
              ackId: 'ACK-1',
              pendingCommands: []
            }
          };
        }
        return { kind: 'network_error', message: 'Connection dropped' };
      }
    });

    const result = await executeHonestHandoverWipe({
      unsentAction: 'flushed',
      isOnline: true,
      storage,
      flushOutbox: (opts) => sync.engine.flush(opts),
      submitWipeReport: async (body) => {
        reports.push(body);
        return { ok: true };
      }
    });

    expect(result).toEqual({
      status: 'flush_failed',
      reason: 'delivery_failed',
      attempted: 2,
      acked: 1,
      remainingPending: 1
    });
    expect(storage.wipeCalls).toBe(0);
    expect(reports).toHaveLength(0);
    expect(storage.items.filter((i) => i.status === 'pending').map((i) => i.clientEventId)).toEqual(['evt-fail']);
  });

  it('records none when zero pending events exist even if flushed is selected', async () => {
    const storage = createStubStorage();
    const reports: WipeReportPayload[] = [];

    const result = await executeHonestHandoverWipe({
      unsentAction: 'flushed',
      isOnline: true,
      storage,
      flushOutbox: async () => {
        throw new Error('should not flush empty outbox');
      },
      submitWipeReport: async (body) => {
        reports.push(body);
        return { ok: true };
      }
    });

    expect(result.status).toBe('completed');
    expect(reports[0].unsentEventsAction).toBe('none');
    expect(reports[0].unsentEventsCount).toBe(0);
  });

  it('records handed_over with honest pending count when handed_over is selected', async () => {
    const storage = createStubStorage();
    const reports: WipeReportPayload[] = [];
    await storage.enqueueOutbox(makeTelemetryItem('evt-ho-1', 1, 'sos'));

    const result = await executeHonestHandoverWipe({
      unsentAction: 'handed_over',
      isOnline: false,
      storage,
      flushOutbox: async () => {
        throw new Error('should not flush when handed_over');
      },
      submitWipeReport: async (body) => {
        reports.push(body);
        return { ok: true };
      }
    });

    expect(result.status).toBe('completed');
    expect(storage.wipeCalls).toBe(1);
    expect(reports[0].unsentEventsAction).toBe('handed_over');
    expect(reports[0].unsentEventsCount).toBe(1);
  });
});
