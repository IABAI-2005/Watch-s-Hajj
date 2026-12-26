/**
 * Feature 003 Phase 2 (T2.2) — Hardware-Neutral GPS Adapter.
 * Wraps browser Geolocation API with secure-context checks and device timestamp capture.
 * Includes explicitly labelled SIMULATED Makkah tracks for tests/demos ONLY (never fabricated as live).
 */

import { captureDeviceTimestamps } from '../../lib/timestamp.ts';

export type GpsPermissionState =
  | 'idle'
  | 'requesting'
  | 'watching'
  | 'denied'
  | 'unavailable'
  | 'timed_out'
  | 'unsupported'
  | 'insecure';

export interface GpsFix {
  lat: number;
  lon: number;
  accuracy: number;
  recordedAtMs: number;
  gpsTimestampMs: number | null;
  simulated: boolean;
}

export interface GpsAdapter {
  start(onFix: (fix: GpsFix) => void, onStatus: (status: GpsPermissionState) => void): void;
  stop(): void;
  getPermissionState(): GpsPermissionState;
  /** Inject an explicitly simulated Makkah fix (labelled `simulated: true`). */
  injectSimulatedFix(input: { lat: number; lon: number; accuracy: number; recordedAtMs?: number }): void;
  /** Clear simulation mode and resume real browser geolocation on next start(). */
  clearSimulation(): void;
}

/**
 * Simulated coordinates inside Makkah (Al-Haram & Mina corridor), explicitly labelled as simulation.
 * Never used unless explicitly injected by demo/test harness.
 */
export const SIMULATED_MAKKAH_TRACKS = {
  onRouteGood: { lat: 21.4225, lon: 39.8262, accuracy: 3, label: 'SIMULATION — Al-Haram on-route (±3 m)' },
  offRouteGood35m: { lat: 21.422815, lon: 39.8262, accuracy: 3, label: 'SIMULATION — 35 m off-route (±3 m)' },
  offRoutePoor40m: { lat: 21.422815, lon: 39.8262, accuracy: 40, label: 'SIMULATION — 35 m off-route (±40 m)' },
  farOffRoute200m: { lat: 21.4243, lon: 39.8262, accuracy: 4, label: 'SIMULATION — 200 m far off-route (±4 m)' },
  defaultRoute: {
    id: 'sim-route-makkah-1',
    version: 1,
    publishedAtSimMs: 0,
    waypoints: [
      { lat: 21.4225, lon: 39.8262, labelEn: 'Start (Sim)', labelAr: 'البداية (محاكاة)' },
      { lat: 21.4225, lon: 39.8275, labelEn: 'Mid (Sim)', labelAr: 'المنتصف (محاكاة)' },
      { lat: 21.4235, lon: 39.8275, labelEn: 'End (Sim)', labelAr: 'النهاية (محاكاة)' }
    ]
  }
} as const;

export function createBrowserGpsAdapter(): GpsAdapter {
  let watchId: number | null = null;
  let state: GpsPermissionState = 'idle';
  let onFixCb: ((fix: GpsFix) => void) | null = null;
  let onStatusCb: ((status: GpsPermissionState) => void) | null = null;
  let simulatedActive = false;

  const setState = (next: GpsPermissionState) => {
    state = next;
    onStatusCb?.(next);
  };

  const stopNativeWatch = () => {
    if (watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
  };

  return {
    start(onFix, onStatus) {
      onFixCb = onFix;
      onStatusCb = onStatus;
      if (simulatedActive) {
        setState('watching');
        return;
      }
      if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !navigator.geolocation) {
        setState('unsupported');
        return;
      }
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setState('insecure');
        return;
      }
      stopNativeWatch();
      setState('requesting');
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (simulatedActive) return;
          const ts = captureDeviceTimestamps(pos.timestamp);
          setState('watching');
          onFixCb?.({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            recordedAtMs: ts.recordedAtMs,
            gpsTimestampMs: ts.gpsTimestampMs,
            simulated: false
          });
        },
        (err) => {
          if (simulatedActive) return;
          if (err.code === err.PERMISSION_DENIED) {
            stopNativeWatch();
            setState('denied');
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            setState('unavailable');
          } else {
            setState('timed_out');
          }
        },
        { enableHighAccuracy: true, maximumAge: 5_000, timeout: 15_000 }
      );
    },
    stop() {
      stopNativeWatch();
    },
    getPermissionState() {
      return state;
    },
    injectSimulatedFix(input) {
      simulatedActive = true;
      stopNativeWatch();
      const recordedAtMs = input.recordedAtMs ?? Date.now();
      setState('watching');
      onFixCb?.({
        lat: input.lat,
        lon: input.lon,
        accuracy: input.accuracy,
        recordedAtMs,
        gpsTimestampMs: recordedAtMs,
        simulated: true
      });
    },
    clearSimulation() {
      simulatedActive = false;
    }
  };
}
