import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import maplibregl from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapPin } from 'lucide-react';
import { apiFetch } from '../api/client.ts';
import type { WatchItem } from './LifecycleTable.tsx';
import type { LatLon } from '@spw/watch-core';

interface MapStatus {
  installed: boolean;
  verified?: boolean;
  source?: string | null;
  license?: string | null;
  attribution?: string | null;
  bounds?: [number, number, number, number] | null;
  minZoom?: number | null;
  maxZoom?: number | null;
  message?: string;
  /** True only in the static browser demo where no real map tiles exist. */
  staticDemo?: boolean;
}

let pmtilesProtocolRegistered = false;

export function OfflineMapView({
  watches,
  route = [],
  onMapClick,
  heightClass = 'h-80'
}: {
  watches: WatchItem[];
  route?: LatLon[];
  onMapClick?: (point: LatLon) => void;
  heightClass?: string;
}) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const [status, setStatus] = useState<MapStatus | null>(null);
  const [outsideBounds, setOutsideBounds] = useState(false);

  useEffect(() => {
    void apiFetch<MapStatus>('/api/v1/map/status')
      .then(setStatus)
      .catch(() => setStatus({ installed: false, message: 'Failed to read map status' }));
  }, []);

  useEffect(() => {
    if (!status?.installed || !containerRef.current || mapRef.current) return;

    if (!pmtilesProtocolRegistered) {
      const protocol = new Protocol();
      maplibregl.addProtocol('pmtiles', protocol.tile);
      pmtilesProtocolRegistered = true;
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

    map.addControl(new maplibregl.NavigationControl(), 'top-left');
    if (onMapClickRef.current) {
      map.getCanvas().style.cursor = 'crosshair';
    }
    map.on('click', (e) => {
      onMapClickRef.current?.({
        lat: Number(e.lngLat.lat.toFixed(6)),
        lon: Number(e.lngLat.lng.toFixed(6))
      });
    });
    map.on('moveend', () => {
      if (!status.bounds) return;
      const c = map.getCenter();
      const [w, s, e, n] = status.bounds;
      setOutsideBounds(c.lng <= w || c.lng >= e || c.lat <= s || c.lat >= n);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [status]);

  // Overlay synthetic watch locations and the assigned watch's stored route. Wait for
  // the style load event so the first location is not silently lost during map startup.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;
    let animationFrame: number | null = null;
    const updateOverlays = () => {
      if (cancelled || !map.isStyleLoaded()) return;
      const features = watches
        .filter((w) => w.last_lat != null && w.last_lon != null)
        .map((w) => ({
          type: 'Feature' as const,
          properties: { id: w.id, status: w.pool_status },
          geometry: { type: 'Point' as const, coordinates: [w.last_lon!, w.last_lat!] }
        }));
      const data = { type: 'FeatureCollection' as const, features };
      const existing = map.getSource('spw-watches') as maplibregl.GeoJSONSource | undefined;
      if (existing) existing.setData(data);
      else {
        map.addSource('spw-watches', { type: 'geojson', data });
        map.addLayer({
          id: 'spw-watches-layer',
          type: 'circle',
          source: 'spw-watches',
          paint: {
            'circle-radius': 7,
            'circle-color': '#0f5145',
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff'
          }
        });
      }

      const routeFeatures = route.length >= 2
        ? [{
            type: 'Feature' as const,
            properties: {},
            geometry: { type: 'LineString' as const, coordinates: route.map((point) => [point.lon, point.lat]) }
          }]
        : [];
      const routeData = { type: 'FeatureCollection' as const, features: routeFeatures };
      const routeSource = map.getSource('spw-active-route') as maplibregl.GeoJSONSource | undefined;
      if (routeSource) routeSource.setData(routeData);
      else {
        map.addSource('spw-active-route', { type: 'geojson', data: routeData });
        map.addLayer({
          id: 'spw-active-route-line',
          type: 'line',
          source: 'spw-active-route',
          paint: { 'line-color': '#0f5145', 'line-width': 4, 'line-opacity': 0.92 }
        });
      }
      const routePointFeatures = route.map((point, idx) => ({
        type: 'Feature' as const,
        properties: { index: idx + 1 },
        geometry: { type: 'Point' as const, coordinates: [point.lon, point.lat] }
      }));
      const routePointData = { type: 'FeatureCollection' as const, features: routePointFeatures };
      const routePointSource = map.getSource('spw-active-route-points') as maplibregl.GeoJSONSource | undefined;
      if (routePointSource) routePointSource.setData(routePointData);
      else {
        map.addSource('spw-active-route-points', { type: 'geojson', data: routePointData });
        map.addLayer({
          id: 'spw-active-route-points-layer',
          type: 'circle',
          source: 'spw-active-route-points',
          paint: {
            'circle-radius': 6,
            'circle-color': '#1d4ed8',
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff'
          }
        });
      }
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && animationFrame === null) {
        const pulseLocation = (timestamp: number) => {
          if (cancelled || !map.getLayer('spw-watches-layer')) return;
          const pulse = (Math.sin(timestamp / 520) + 1) / 2;
          map.setPaintProperty('spw-watches-layer', 'circle-radius', 6 + pulse * 2);
          animationFrame = window.requestAnimationFrame(pulseLocation);
        };
        animationFrame = window.requestAnimationFrame(pulseLocation);
      }
    };
    if (map.isStyleLoaded()) updateOverlays();
    else map.once('load', updateOverlays);
    return () => {
      cancelled = true;
      map.off('load', updateOverlays);
      if (animationFrame !== null) window.cancelAnimationFrame(animationFrame);
    };
  }, [watches, route]);

  if (!status) {
    return <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">{t('common.loading')}</div>;
  }

  if (!status.installed) {
    if (status.staticDemo) {
      // Honest labeling (Review section 10 defect 6): this is a browser-only demo limitation,
      // not a broken or missing map on a running server.
      return (
        <div
          data-testid="offline-map-static-demo-banner"
          className="rounded-xl border border-sky-300 bg-sky-50 p-4 text-xs text-sky-950"
        >
          <div className="mb-1 flex items-center gap-1.5 font-bold">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            {t('map.staticDemoTitle')}
          </div>
          <p>{t('map.staticDemoBody')}</p>
          <p className="mt-2 text-sky-900">{status.message}</p>
          <p className="mt-2 font-mono text-[11px] text-sky-800">
            {t('map.syntheticPositionsLoaded', { count: watches.filter((w) => w.last_lat != null).length })}
          </p>
        </div>
      );
    }
    return (
      <div
        data-testid="offline-map-missing-banner"
        className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900"
      >
        <div className="mb-1 flex items-center gap-1.5 font-bold">
          <MapPin className="h-4 w-4" />
          {t('map.missingDataset')}
        </div>
        <p className="text-amber-800">{status.message}</p>
        <p className="mt-2 font-mono text-[11px] text-amber-700">
          Synthetic watch positions loaded: {watches.filter((w) => w.last_lat != null).length}
        </p>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div ref={containerRef} data-testid="offline-map-canvas" data-route-waypoints={route.length} className={`${heightClass} w-full`} />
      {outsideBounds && (
        <div className="absolute start-3 top-3 rounded bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white">
          {t('map.outsideCoverage')}
        </div>
      )}
      {status.attribution && (
        <div className="border-t border-slate-200 bg-slate-50 px-3 py-1 text-[11px] text-slate-600">
          {t('map.attributionPrefix')}: {status.attribution}
        </div>
      )}
    </div>
  );
}
