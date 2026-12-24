import { Battery, MapPin, Route, Wifi } from 'lucide-react';
import type { HotelCapabilities } from '../api/client.ts';
import type { WatchItem } from './LifecycleTable.tsx';

export function TelemetryPanel({
  watches,
  caps
}: {
  watches: WatchItem[];
  caps: HotelCapabilities | null;
}) {
  const showHealth = !caps || caps.cap_device_health;
  const showLocation = !caps || caps.cap_live_location;
  const showRoute = !caps || caps.cap_route_compliance_off_route;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="mb-3 text-sm font-bold text-slate-900">Live Telemetry ({watches.length})</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-start text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-2 py-2 text-start">Watch</th>
              {showHealth && <th className="px-2 py-2 text-start"><Battery className="inline h-3.5 w-3.5" /> Battery</th>}
              {showHealth && <th className="px-2 py-2 text-start"><Wifi className="inline h-3.5 w-3.5" /> Conn</th>}
              {showLocation && <th className="px-2 py-2 text-start"><MapPin className="inline h-3.5 w-3.5" /> Last Location</th>}
              {showRoute && <th className="px-2 py-2 text-start"><Route className="inline h-3.5 w-3.5" /> Route</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {watches.map((w) => (
              <tr key={w.id}>
                <td className="px-2 py-1.5 font-mono font-semibold">{w.id}</td>
                {showHealth && <td className="px-2 py-1.5">{w.battery_pct ?? '—'}%</td>}
                {showHealth && <td className="px-2 py-1.5">{w.connection_status ?? '—'}</td>}
                {showLocation && (
                  <td className="px-2 py-1.5 font-mono">
                    {w.last_lat != null && w.last_lon != null ? `${w.last_lat.toFixed(5)}, ${w.last_lon.toFixed(5)}` : '—'}
                  </td>
                )}
                {showRoute && <td className="px-2 py-1.5 font-mono">{w.active_route_id ?? '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
