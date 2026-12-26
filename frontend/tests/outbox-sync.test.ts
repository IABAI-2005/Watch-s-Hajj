import { describe, expect, it } from 'vitest';
import type { TransportOutcome, WatchOutboxItem, WatchStoragePort, WatchTrackPoint } from '@spw/watch-core';
import { createWatchOutboxSync } from '../src/watch/outbox-sync.ts';

function createStubStorage(): WatchStoragePort & { items: WatchOutboxItem[] } {
  const items: WatchOutboxItem[] = [];
  const track: WatchTrackPoint[] = [];
  const meta = new Map<string, unknown>();

  return {
    items,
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
}

describe('outbox-sync wrapper (frontend)', () => {
  it('enqueues offline SOS preserving timestamps, deduplicates, and counts pending vs acked accurately', async () => {
    const storage = createStubStorage();
    let online = false;

    const sync = createWatchOutboxSync(storage, {
      async send(item): Promise<TransportOutcome> {
        if (!online) return { kind: 'network_error', message: 'offline' };
        return {
          kind: 'acked',
          response: {
            accepted: true,
            deduplicated: false,
            stateEpoch: 1,
            receivedAtMs: 90_000,
            ackId: `ACK-${item.clientEventId}`,
            pendingCommands: []
          }
        };
      }
    });

    await sync.enqueueTelemetry(
      {
        watchId: 'W-0001',
        clientEventId: 'sos-dup-1',
        seq: 1,
        stateEpoch: 1,
        simTimestampMs: 1_000,
        recordedAtMs: 1_000,
        gpsTimestampMs: 950,
        lat: 21.4225,
        lon: 39.8262,
        batteryPct: 60,
        connectionStatus: 'offline',
        routeStatus: 'no_route',
        eventType: 'sos'
      },
      true
    );
    await sync.enqueueTelemetry(
      {
        watchId: 'W-0001',
        clientEventId: 'sos-dup-1',
        seq: 1,
        stateEpoch: 1,
        simTimestampMs: 2_000,
        recordedAtMs: 2_000,
        lat: 21.4225,
        lon: 39.8262,
        batteryPct: 60,
        connectionStatus: 'offline',
        routeStatus: 'no_route',
        eventType: 'sos'
      },
      true
    );

    expect(await sync.getPendingCount()).toBe(1);
    expect(await sync.getAckedCount()).toBe(0);
    expect(storage.items[0].recordedAtMs).toBe(1_000);
    expect(storage.items[0].gpsTimestampMs).toBe(950);
    expect(storage.items[0].queuedOffline).toBe(true);

    online = true;
    await sync.engine.flush({ isOnline: true });
    expect(await sync.getPendingCount()).toBe(0);
    expect(await sync.getAckedCount()).toBe(1);
  });

  it('enqueues Field IoT preset help packets preserving timestamps and marks acked only after server ack', async () => {
    const storage = createStubStorage();
    const sentChannels: string[] = [];
    const sync = createWatchOutboxSync(storage, {
      async send(item): Promise<TransportOutcome> {
        sentChannels.push(item.channel);
        return {
          kind: 'acked',
          response: {
            accepted: true,
            deduplicated: false,
            stateEpoch: 1,
            receivedAtMs: 55_000,
            ackId: `IOT-${item.seq}`,
            pendingCommands: []
          }
        };
      }
    });

    await sync.enqueueFieldIoT(
      {
        watchId: 'W-0001',
        clientEventId: 'help-lost-1',
        stateEpoch: 1,
        simTimestampMs: 12_000,
        recordedAtMs: 11_000,
        gpsTimestampMs: 10_500,
        eventType: 'pilgrim_lost',
        compactPayload: { stageCode: 'umrah_tawaf' }
      },
      4,
      true
    );

    expect(await sync.getPendingCount()).toBe(1);
    expect(storage.items[0].channel).toBe('field_iot');
    expect(storage.items[0].recordedAtMs).toBe(11_000);
    expect(storage.items[0].gpsTimestampMs).toBe(10_500);

    await sync.engine.flush({ isOnline: true });
    expect(sentChannels).toEqual(['field_iot']);
    expect(await sync.getPendingCount()).toBe(0);
    expect(await sync.getAckedCount()).toBe(1);
  });
});
