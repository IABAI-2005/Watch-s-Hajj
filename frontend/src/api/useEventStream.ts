import { useEffect, useRef } from 'react';
import { STATIC_DEMO_MODE } from './mode.ts';

export interface StreamHandlers {
  onClockTick?: (data: { simNowMs: number; speedMultiplier: 1 | 10 | 60; isPaused: boolean }) => void;
  onAlertUpdated?: (data: unknown) => void;
  onJourneyAlertUpdated?: (data: unknown) => void;
  onTelemetry?: (data: unknown) => void;
  onCommandUpdated?: (data: unknown) => void;
  onWatchStateReset?: (data: { watchId: string; stateEpoch: number }) => void;
}

export function useEventStream(enabled: boolean, handlers: StreamHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!enabled) return;

    // Static demo: no server-sent events exist, so a local ticker keeps the
    // simulation clock in the header moving exactly like the live SSE stream.
    if (STATIC_DEMO_MODE) {
      let cancelled = false;
      const tick = async () => {
        const { staticDemoClockSnapshot } = await import('../static/demoBackend.ts');
        if (!cancelled) handlersRef.current.onClockTick?.(staticDemoClockSnapshot());
      };
      void tick();
      const timer = window.setInterval(() => void tick(), 1000);
      return () => {
        cancelled = true;
        window.clearInterval(timer);
      };
    }

    const es = new EventSource('/api/v1/stream', { withCredentials: true });
    const bind = (eventName: string, pick: () => ((data: never) => void) | undefined) => {
      const listener = (e: Event) => {
        const fn = pick();
        if (!fn) return;
        try {
          fn(JSON.parse((e as MessageEvent).data) as never);
        } catch {
          // ignore malformed payload
        }
      };
      es.addEventListener(eventName, listener);
      return () => es.removeEventListener(eventName, listener);
    };

    const cleanups = [
      bind('clock_tick', () => handlersRef.current.onClockTick),
      bind('alert_updated', () => handlersRef.current.onAlertUpdated),
      bind('journey_alert_updated', () => handlersRef.current.onJourneyAlertUpdated),
      bind('telemetry', () => handlersRef.current.onTelemetry),
      bind('command_updated', () => handlersRef.current.onCommandUpdated),
      bind('watch_state_reset', () => handlersRef.current.onWatchStateReset)
    ];

    return () => {
      for (const cleanup of cleanups) cleanup();
      es.close();
    };
  }, [enabled]);
}
