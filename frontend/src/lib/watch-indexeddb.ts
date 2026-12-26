/**
 * IndexedDB Persistence Layer for Pilgrim Watch Offline-First Mode.
 * Replaces the previous Antigravity draft cleanly.
 *
 * DB: `watch-offline-v1`
 * Stores: `package`, `progress`, `track`, `outbox` (keyPath: 'clientEventId'), `meta`.
 * No import-time side effects. Implements `WatchStoragePort` from `@spw/watch-core`.
 */

import type { WatchOutboxItem, WatchStoragePort, WatchTrackPoint } from '@spw/watch-core';

export const WATCH_DB_NAME = 'watch-offline-v1';
export const WATCH_DB_VERSION = 1;

const STORES = {
  PACKAGE: 'package',
  PROGRESS: 'progress',
  TRACK: 'track',
  OUTBOX: 'outbox',
  META: 'meta'
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

let dbPromise: Promise<IDBDatabase> | null = null;

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function openWatchDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(WATCH_DB_NAME, WATCH_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.PACKAGE)) {
        db.createObjectStore(STORES.PACKAGE);
      }
      if (!db.objectStoreNames.contains(STORES.PROGRESS)) {
        db.createObjectStore(STORES.PROGRESS);
      }
      if (!db.objectStoreNames.contains(STORES.TRACK)) {
        const trackStore = db.createObjectStore(STORES.TRACK, { keyPath: 'id', autoIncrement: true });
        trackStore.createIndex('by-recordedAtMs', 'recordedAtMs', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.OUTBOX)) {
        const outboxStore = db.createObjectStore(STORES.OUTBOX, { keyPath: 'clientEventId' });
        outboxStore.createIndex('by-seq', 'seq', { unique: false });
        outboxStore.createIndex('by-channel', 'channel', { unique: false });
        outboxStore.createIndex('by-recordedAtMs', 'recordedAtMs', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

export async function closeWatchDatabase(): Promise<void> {
  if (!dbPromise) return;
  try {
    const db = await dbPromise;
    db.close();
  } finally {
    dbPromise = null;
  }
}

async function withStore<T>(
  storeName: StoreName,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => Promise<T>
): Promise<T> {
  const db = await openWatchDatabase();
  const tx = db.transaction(storeName, mode);
  const store = tx.objectStore(storeName);
  const result = await fn(store);
  await transactionDone(tx);
  return result;
}

export async function wipeWatchDatabase(): Promise<{ wiped: boolean; error?: string }> {
  if (typeof indexedDB === 'undefined') {
    return { wiped: false, error: 'IndexedDB unavailable' };
  }
  await closeWatchDatabase();
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(WATCH_DB_NAME);
    req.onsuccess = () => resolve({ wiped: true });
    req.onerror = () => resolve({ wiped: false, error: req.error?.message ?? 'deleteDatabase failed' });
    req.onblocked = () => resolve({ wiped: false, error: 'deleteDatabase blocked by an open tab' });
  });
}

export function createIndexedDbWatchStorage(): WatchStoragePort {
  return {
    async savePackage(key, value) {
      await withStore(STORES.PACKAGE, 'readwrite', async (store) => {
        await requestToPromise(store.put(value, key));
      });
    },
    async loadPackage(key) {
      return withStore(STORES.PACKAGE, 'readonly', async (store) => {
        const res = await requestToPromise(store.get(key));
        return res ?? null;
      });
    },
    async saveProgress(progress) {
      await withStore(STORES.PROGRESS, 'readwrite', async (store) => {
        // Canonical key per specs/003-watch-offline/data-model.md §2
        await requestToPromise(store.put(progress, 'ritual_progress'));
      });
    },
    async loadProgress() {
      return withStore(STORES.PROGRESS, 'readonly', async (store) => {
        const canonical = await requestToPromise(store.get('ritual_progress'));
        if (canonical !== undefined) return canonical;
        const legacy = await requestToPromise(store.get('ritualProgress'));
        return legacy ?? null;
      });
    },
    async appendTrack(point: WatchTrackPoint) {
      await withStore(STORES.TRACK, 'readwrite', async (store) => {
        const record: Record<string, unknown> = {
          seq: point.seq,
          lat: point.lat,
          lon: point.lon,
          accuracy: point.accuracy,
          recordedAtMs: point.recordedAtMs,
          gpsTimestampMs: point.gpsTimestampMs,
          batteryPct: point.batteryPct,
          simulated: Boolean(point.simulated)
        };
        await requestToPromise(store.add(record));
      });
    },
    async loadTrack() {
      return withStore(STORES.TRACK, 'readonly', async (store) => {
        const all = (await requestToPromise(store.getAll())) as WatchTrackPoint[];
        return Array.isArray(all) ? all : [];
      });
    },
    async deleteOldestTrackPoints(count: number) {
      if (count <= 0) return 0;
      return withStore(STORES.TRACK, 'readwrite', async (store) => {
        let deleted = 0;
        await new Promise<void>((resolve, reject) => {
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor || deleted >= count) {
              resolve();
              return;
            }
            cursor.delete();
            deleted += 1;
            cursor.continue();
          };
          cursorReq.onerror = () => reject(cursorReq.error ?? new Error('Cursor failed'));
        });
        return deleted;
      });
    },
    async enqueueOutbox(item: WatchOutboxItem) {
      return withStore(STORES.OUTBOX, 'readwrite', async (store) => {
        const existing = await requestToPromise(store.get(item.clientEventId));
        if (existing !== undefined) return false;
        await requestToPromise(store.add(item));
        return true;
      });
    },
    async listOutbox() {
      return withStore(STORES.OUTBOX, 'readonly', async (store) => {
        const all = (await requestToPromise(store.getAll())) as WatchOutboxItem[];
        return Array.isArray(all) ? all : [];
      });
    },
    async updateOutboxItem(item: WatchOutboxItem) {
      await withStore(STORES.OUTBOX, 'readwrite', async (store) => {
        await requestToPromise(store.put(item));
      });
    },
    async deleteOutboxItem(clientEventId: string) {
      await withStore(STORES.OUTBOX, 'readwrite', async (store) => {
        await requestToPromise(store.delete(clientEventId));
      });
    },
    async getMeta<T = unknown>(key: string): Promise<T | null> {
      return withStore(STORES.META, 'readonly', async (store) => {
        const res = await requestToPromise(store.get(key));
        return (res as T | undefined) ?? null;
      });
    },
    async setMeta(key: string, value: unknown) {
      await withStore(STORES.META, 'readwrite', async (store) => {
        await requestToPromise(store.put(value, key));
      });
    },
    wipeDatabase: wipeWatchDatabase
  };
}
