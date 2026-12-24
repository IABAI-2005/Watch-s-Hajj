import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import maplibregl from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapPin } from 'lucide-react';
import { apiFetch } from '../api/client.ts';
import type { WatchItem } from './LifecycleTable.tsx';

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
}

let pmtilesProtocolRegistered = false;

export function OfflineMapView({ watches }: { watches: WatchItem[] }) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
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

  // Overlay synthetic watch locations as dynamic GeoJSON source (separate from base archive)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const features = watches
      .filter((w) => w.last_lat != null && w.last_lon != null)
      .map((w) => ({
        type: 'Feature' as const,
        properties: { id: w.id, status: w.pool_status },
        geometry: { type: 'Point' as const, coordinates: [w.last_lon!, w.last_lat!] }
      }));
    const data = { type: 'FeatureCollection' as const, features };
    const existing = map.getSource('spw-watches') as maplibregl.GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data);
    } else {
      map.addSource('spw-watches', { type: 'geojson', data });
      map.addLayer({
        id: 'spw-watches-layer',
        type: 'circle',
        source: 'spw-watches',
        paint: {
          'circle-radius': 6,
          'circle-color': '#047857',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff'
        }
      });
    }
  }, [watches]);

  if (!status) {
    return <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">{t('common.loading')}</div>;
  }

  if (!status.installed) {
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
      <div ref={containerRef} data-testid="offline-map-canvas" className="h-80 w-full" />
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
