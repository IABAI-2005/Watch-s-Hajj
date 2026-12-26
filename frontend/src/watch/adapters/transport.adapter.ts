/**
 * Feature 003 Phase 2 (T2.2) — Hardware-Neutral Gateway Transport Adapter.
 * Strictly same-origin local hotel/camp gateway. Zero public hosts.
 */

import type {
  TransportOutcome,
  UplinkResponse,
  WatchOutboxItem,
  WatchTransportPort
} from '@spw/watch-core';
import { apiFetch, ApiError } from '../../api/client.ts';

export interface MapStatusResponse {
  installed: boolean;
  verified?: boolean;
  source?: string | null;
  license?: string | null;
  attribution?: string | null;
  bounds?: [number, number, number, number] | null;
  minZoom?: number | null;
  maxZoom?: number | null;
  message?: string;
}

export interface TransportAdapter extends WatchTransportPort {
  createPilgrimSession<T>(code: string): Promise<T>;
  fetchPilgrimMe<T>(): Promise<T>;
  fetchPilgrimPackage<T>(): Promise<T>;
  fetchMapStatus(): Promise<MapStatusResponse>;
}

export function createBrowserTransportAdapter(): TransportAdapter {
  return {
    async send(item: WatchOutboxItem): Promise<TransportOutcome> {
      const endpoint =
        item.channel === 'field_iot' ? '/api/v1/field-iot/uplink' : '/api/v1/telemetry/uplink';
      try {
        const response = await apiFetch<UplinkResponse>(endpoint, {
          method: 'POST',
          body: JSON.stringify(item.payload)
        });
        return { kind: 'acked', response };
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 401 || err.status === 403) {
            return { kind: 'auth_error', status: err.status as 401 | 403, message: err.message };
          }
          if (err.status === 409) {
            return { kind: 'stale_epoch', status: 409, message: err.message };
          }
          return { kind: 'rejected', status: err.status, message: err.message };
        }
        return {
          kind: 'network_error',
          message: err instanceof Error ? err.message : 'Network unavailable'
        };
      }
    },
    async createPilgrimSession<T>(code: string): Promise<T> {
      return apiFetch<T>('/api/v1/pilgrim/session', {
        method: 'POST',
        body: JSON.stringify({ code })
      });
    },
    async fetchPilgrimMe<T>(): Promise<T> {
      return apiFetch<T>('/api/v1/pilgrim/me');
    },
    async fetchPilgrimPackage<T>(): Promise<T> {
      return apiFetch<T>('/api/v1/pilgrim/package');
    },
    async fetchMapStatus(): Promise<MapStatusResponse> {
      return apiFetch<MapStatusResponse>('/api/v1/map/status');
    }
  };
}
