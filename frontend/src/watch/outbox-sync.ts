/**
 * Browser Outbox Sync Adapter integrating `@spw/watch-core`'s `OutboxSyncEngine`
 * with the StorageAdapter (`watch-offline-v1`) and same-origin TransportAdapter.
 */

import {
  DEFAULT_WATCH_THRESHOLDS,
  LOW_BATTERY_LOCAL_SAMPLING_MS,
  NORMAL_LOCAL_SAMPLING_MS,
  OutboxSyncEngine,
  type FieldIoTPacket,
  type LoRaPayload,
  type WatchTransportPort
} from '@spw/watch-core';
import { createBrowserStorageAdapter, type StorageAdapter } from './adapters/storage.adapter.ts';
import { createBrowserTransportAdapter } from './adapters/transport.adapter.ts';

export function getEffectiveLocalSamplingMs(
  batteryPct: number | null,
  sosActive: boolean
): 10_000 | 60_000 {
  if (batteryPct !== null && batteryPct <= DEFAULT_WATCH_THRESHOLDS.lowBatteryPct && !sosActive) {
    return LOW_BATTERY_LOCAL_SAMPLING_MS;
  }
  return NORMAL_LOCAL_SAMPLING_MS;
}

export function createGatewayTransport(): WatchTransportPort {
  return createBrowserTransportAdapter();
}

export function createWatchOutboxSync(
  storage: StorageAdapter = createBrowserStorageAdapter(),
  transport: WatchTransportPort = createBrowserTransportAdapter()
) {
  const engine = new OutboxSyncEngine(storage, transport);
  return {
    storage,
    engine,
    async enqueueTelemetry(payload: LoRaPayload, queuedOffline: boolean) {
      const item = OutboxSyncEngine.fromTelemetryPayload(payload, queuedOffline);
      return engine.enqueue(item);
    },
    async enqueueFieldIoT(packet: FieldIoTPacket, seq: number, queuedOffline: boolean) {
      const item = OutboxSyncEngine.fromFieldIoTPacket(packet, seq, queuedOffline);
      return engine.enqueue(item);
    },
    async getPendingCount(): Promise<number> {
      const items = await storage.listOutbox();
      return items.filter((i) => i.status === 'pending').length;
    },
    async getAckedCount(): Promise<number> {
      const items = await storage.listOutbox();
      return items.filter((i) => i.status === 'acked').length;
    }
  };
}
