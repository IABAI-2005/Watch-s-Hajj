import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import maplibregl from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapPin } from 'lucide-react';
import type { LatLon } from '@spw/watch-core';
import type { MapStatusResponse, TransportAdapter } from '../../watch/adapters/transport.adapter.ts';

let watchPmtilesRegistered = false;

interface WatchOnDemandMapProps {
  isAr: boolean;
  transport: TransportAdapter;
  position: LatLon | null;
  routeWaypoints: readonly LatLon[];
  onClose: () => void;
}

/**
 * On-demand offline Makkah map for `/p/<code>` (D-042, T2.8).
 * Mounted ONLY when explicitly opened by the pilgrim; completely unmounted when closed.
 * Attribution stays visible whenever open.
 */
export function WatchOnDemandMap({
  isAr,
  transport,
  position,
  routeWaypoints,
  onClose
}: WatchOnDemandMapProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [status, setStatus] = useState<MapStatusResponse | null>(null);

  useEffect(() => {
    let active = true;
    void transport
      .fetchMapStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {
        if (active) {
          setStatus({
            installed: false,
            message: t('watchMap.offlineUnavailable')
          });
        }
      });
    return () => {
      active = false;
    };
  }, [transport, t]);

  useEffect(() => {
    if (!status?.installed || !containerRef.current || mapRef.current) return;

    if (!watchPmtilesRegistered) {
      const protocol = new Protocol();
      maplibregl.addProtocol('pmtiles', protocol.tile);
      watchPmtilesRegistered = true;
    }

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: '/api/v1/map/style.json',
      maxBounds: status.bounds
        ? [
            [status.bounds[0], status.bounds[1]],
            [status.bounds[2], status.bounds[3]]
          ]
        : undefined,
      transformRequest: (url) => ({
        url,
        credentials: 'same-origin'
      }),
      attributionControl: false
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-left');
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [status]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const update = () => {
      if (!map.isStyleLoaded()) return;
      const posData = {
        type: 'FeatureCollection' as const,
        features: position
          ? [
              {
                type: 'Feature' as const,
                properties: {},
                geometry: { type: 'Point' as const, coordinates: [position.lon, position.lat] }
              }
            ]
          : []
      };
      const existingPos = map.getSource('spw-watch-pos') as maplibregl.GeoJSONSource | undefined;
      if (existingPos) existingPos.setData(posData);
      else {
        map.addSource('spw-watch-pos', { type: 'geojson', data: posData });
        map.addLayer({
          id: 'spw-watch-pos-dot',
          type: 'circle',
          source: 'spw-watch-pos',
          paint: {
            'circle-radius': 7,
            'circle-color': '#0f5145',
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff'
          }
        });
      }

      const routeData = {
        type: 'FeatureCollection' as const,
        features:
          routeWaypoints.length >= 2
            ? [
                {
                  type: 'Feature' as const,
                  properties: {},
                  geometry: {
                    type: 'LineString' as const,
                    coordinates: routeWaypoints.map((w) => [w.lon, w.lat])
                  }
                }
              ]
            : []
      };
      const existingRoute = map.getSource('spw-watch-route') as maplibregl.GeoJSONSource | undefined;
      if (existingRoute) existingRoute.setData(routeData);
      else {
        map.addSource('spw-watch-route', { type: 'geojson', data: routeData });
        map.addLayer({
          id: 'spw-watch-route-line',
          type: 'line',
          source: 'spw-watch-route',
          paint: { 'line-color': '#0f5145', 'line-width': 4, 'line-opacity': 0.9 }
        });
      }
    };

    if (map.isStyleLoaded()) update();
    else map.once('load', update);
    return () => {
      map.off('load', update);
    };
  }, [position, routeWaypoints, status]);

  return (
    <section
      data-testid="watch-on-demand-map"
      dir={isAr ? 'rtl' : 'ltr'}
      className="mx-auto w-full max-w-[360px] overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-md"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
        <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <MapPin className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
          <span>{t('watchMap.title')}</span>
        </span>
        <button
          type="button"
          data-testid="watch-map-close"
          onClick={onClose}
          className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700"
        >
          {t('watchFace.hideMap')}
        </button>
      </div>

      {status?.installed ? (
        <div ref={containerRef} className="h-60 w-full bg-slate-100" />
      ) : (
        <div className="flex h-44 items-center justify-center bg-slate-50 p-4 text-center text-xs text-slate-600">
          {status?.message ?? t('watchMap.loading')}
        </div>
      )}

      {/* Attribution remains strictly visible whenever map view is open (D-042) */}
      <div
        data-testid="watch-map-attribution"
        className="border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-600"
      >
        {status?.attribution || t('watchMap.defaultAttribution')}
      </div>
    </section>
  );
}
