/**
 * Honest Return Wipe helper reusing the existing OutboxSyncEngine & StorageAdapter.
 * Never wipes local storage or reports `unsentEventsAction: 'flushed'` if flushing fails
 * or leaves any pending events undelivered (FR-027, D-056).
 */

import type { OutboxFlushReport, WatchWipeResult } from '@spw/watch-core';
import type { StorageAdapter } from './adapters/storage.adapter.ts';

export type UnsentEventsAction = 'none' | 'flushed' | 'handed_over';
export type FlushFailureReason = 'offline' | 'auth_required' | 'stale_epoch' | 'delivery_failed';

export interface WipeReportPayload {
  unsentEventsAction: UnsentEventsAction;
  unsentEventsCount: number;
  indexeddbWiped: boolean;
  cacheWiped: boolean;
  failureNote: string | null;
}

export type HandoverWipeResult<T> =
  | {
      status: 'flush_failed';
      reason: FlushFailureReason;
      attempted: number;
      acked: number;
      remainingPending: number;
    }
  | {
      status: 'completed';
      effectiveAction: UnsentEventsAction;
      countBefore: number;
      wipeRes: WatchWipeResult;
      apiRes: T;
    };

export async function executeHonestHandoverWipe<T>(params: {
  unsentAction: UnsentEventsAction;
  isOnline: boolean;
  storage: Pick<StorageAdapter, 'listOutbox' | 'wipeAll'>;
  flushOutbox: (opts: { isOnline: boolean; forceIgnoreBackoff?: boolean }) => Promise<OutboxFlushReport>;
  submitWipeReport: (body: WipeReportPayload) => Promise<T>;
}): Promise<HandoverWipeResult<T>> {
  const liveItems = await params.storage.listOutbox();
  const countBefore = liveItems.filter((item) => item.status === 'pending').length;

  let effectiveAction: UnsentEventsAction;
  if (countBefore > 0 && params.unsentAction === 'flushed') {
    if (!params.isOnline) {
      return {
        status: 'flush_failed',
        reason: 'offline',
        attempted: 0,
        acked: 0,
        remainingPending: countBefore
      };
    }

    const report = await params.flushOutbox({ isOnline: true, forceIgnoreBackoff: true });
    if (report.remainingPending > 0) {
      const reason: FlushFailureReason = report.authRequired
        ? 'auth_required'
        : report.staleEpoch
          ? 'stale_epoch'
          : 'delivery_failed';
      return {
        status: 'flush_failed',
        reason,
        attempted: report.attempted,
        acked: report.acked,
        remainingPending: report.remainingPending
      };
    }
    effectiveAction = 'flushed';
  } else if (countBefore === 0) {
    // Never falsely claim 'flushed' when zero pending items existed.
    effectiveAction = 'none';
  } else {
    effectiveAction = 'handed_over';
  }

  const wipeRes = await params.storage.wipeAll();
  const apiRes = await params.submitWipeReport({
    unsentEventsAction: effectiveAction,
    unsentEventsCount: countBefore,
    indexeddbWiped: wipeRes.indexeddbWiped,
    cacheWiped: wipeRes.cacheWiped,
    failureNote: wipeRes.error ?? null
  });

  return {
    status: 'completed',
    effectiveAction,
    countBefore,
    wipeRes,
    apiRes
  };
}
