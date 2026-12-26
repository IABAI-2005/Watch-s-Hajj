/**
 * Feature 003 Phase 2 (T2.2) — Hardware-Neutral Storage Adapter.
 * Wraps IndexedDB (`watch-offline-v1`) and Service Worker cache clearing for honest verified wipes.
 */

import { performVerifiedWipe, type WatchStoragePort, type WatchWipeResult } from '@spw/watch-core';
import { createIndexedDbWatchStorage } from '../../lib/watch-indexeddb.ts';
import { clearWatchCaches } from '../../registerServiceWorker.ts';

export interface StorageAdapter extends WatchStoragePort {
  wipeAll(): Promise<WatchWipeResult>;
}

export function createBrowserStorageAdapter(
  backing: WatchStoragePort = createIndexedDbWatchStorage(),
  clearCachesFn: () => Promise<{ cleared: boolean; error?: string }> = clearWatchCaches
): StorageAdapter {
  return {
    savePackage: (key, value) => backing.savePackage(key, value),
    loadPackage: (key) => backing.loadPackage(key),
    saveProgress: (progress) => backing.saveProgress(progress),
    loadProgress: () => backing.loadProgress(),
    appendTrack: (point) => backing.appendTrack(point),
    loadTrack: () => backing.loadTrack(),
    deleteOldestTrackPoints: (count) => backing.deleteOldestTrackPoints(count),
    enqueueOutbox: (item) => backing.enqueueOutbox(item),
    listOutbox: () => backing.listOutbox(),
    updateOutboxItem: (item) => backing.updateOutboxItem(item),
    deleteOutboxItem: (clientEventId) => backing.deleteOutboxItem(clientEventId),
    getMeta: (key) => backing.getMeta(key),
    setMeta: (key, value) => backing.setMeta(key, value),
    wipeDatabase: () => backing.wipeDatabase(),
    wipeAll: () => performVerifiedWipe(backing, clearCachesFn)
  };
}
