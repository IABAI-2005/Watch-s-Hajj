/**
 * Feature 003 Phase 2 (T2.2, T2.8) — Hardware-Neutral Battery Adapter.
 * Never fabricates a percentage: when unavailable, `supported: false` and `pct: null` ("غير معروف").
 */

export interface BatteryReading {
  supported: boolean;
  pct: number | null;
  charging: boolean | null;
}

interface BatteryLike {
  level: number;
  charging: boolean;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

type NavigatorWithBattery = Navigator & { getBattery?: () => Promise<BatteryLike> };

export interface BatteryAdapter {
  read(): Promise<BatteryReading>;
  subscribe(listener: (reading: BatteryReading) => void): () => void;
  setSimulatedBattery(pct: number | null, charging?: boolean | null): void;
}

export function createBrowserBatteryAdapter(): BatteryAdapter {
  let current: BatteryReading = { supported: false, pct: null, charging: null };
  let simulatedOverride: BatteryReading | null = null;
  const listeners = new Set<(reading: BatteryReading) => void>();

  const emit = (next: BatteryReading) => {
    current = next;
    for (const cb of listeners) cb(next);
  };

  return {
    async read(): Promise<BatteryReading> {
      if (simulatedOverride) return simulatedOverride;
      if (typeof navigator === 'undefined') {
        return { supported: false, pct: null, charging: null };
      }
      const nav = navigator as NavigatorWithBattery;
      if (typeof nav.getBattery !== 'function') {
        return { supported: false, pct: null, charging: null };
      }
      try {
        const b = await nav.getBattery();
        return {
          supported: true,
          pct: Math.max(0, Math.min(100, Math.round(b.level * 100))),
          charging: Boolean(b.charging)
        };
      } catch {
        return { supported: false, pct: null, charging: null };
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      if (simulatedOverride) {
        listener(simulatedOverride);
      } else {
        let active = true;
        let batteryObj: BatteryLike | null = null;
        let handler: (() => void) | null = null;
        const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithBattery) : null;
        if (nav && typeof nav.getBattery === 'function') {
          void nav
            .getBattery()
            .then((b) => {
              if (!active || simulatedOverride) return;
              batteryObj = b;
              handler = () => {
                if (!active || simulatedOverride) return;
                emit({
                  supported: true,
                  pct: Math.max(0, Math.min(100, Math.round(b.level * 100))),
                  charging: Boolean(b.charging)
                });
              };
              handler();
              b.addEventListener('levelchange', handler);
              b.addEventListener('chargingchange', handler);
            })
            .catch(() => {
              if (!active || simulatedOverride) return;
              emit({ supported: false, pct: null, charging: null });
            });
        } else {
          listener(current);
        }
        return () => {
          active = false;
          listeners.delete(listener);
          if (batteryObj && handler && typeof batteryObj.removeEventListener === 'function') {
            batteryObj.removeEventListener('levelchange', handler);
            batteryObj.removeEventListener('chargingchange', handler);
          }
        };
      }
      return () => {
        listeners.delete(listener);
      };
    },
    setSimulatedBattery(pct, charging = false) {
      if (pct === null) {
        simulatedOverride = null;
        void this.read().then(emit);
        return;
      }
      simulatedOverride = {
        supported: true,
        pct: Math.max(0, Math.min(100, Math.round(pct))),
        charging
      };
      emit(simulatedOverride);
    }
  };
}
