import type { LatLon, WaypointRoute } from './types.ts';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
// Reference latitude around Makkah / Holy Sites (~21.4 deg N)
const REF_LAT_RAD = 21.4 * DEG_TO_RAD;
const METERS_PER_DEG_LAT = 111_132.92;
const METERS_PER_DEG_LON = Math.cos(REF_LAT_RAD) * 111_319.49;

export function haversineMeters(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDegrees(from: LatLon, to: LatLon): number {
  const lat1 = from.lat * DEG_TO_RAD;
  const lat2 = to.lat * DEG_TO_RAD;
  const dLon = (to.lon - from.lon) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

function toLocalXY(p: LatLon, origin: LatLon): { x: number; y: number } {
  return {
    x: (p.lon - origin.lon) * METERS_PER_DEG_LON,
    y: (p.lat - origin.lat) * METERS_PER_DEG_LAT
  };
}

export function pointToSegmentDistanceMeters(p: LatLon, a: LatLon, b: LatLon): number {
  const ap = toLocalXY(p, a);
  const ab = toLocalXY(b, a);
  const lenSq = ab.x * ab.x + ab.y * ab.y;
  if (lenSq <= 1e-9) {
    return Math.hypot(ap.x, ap.y);
  }
  const t = Math.max(0, Math.min(1, (ap.x * ab.x + ap.y * ab.y) / lenSq));
  const projX = t * ab.x;
  const projY = t * ab.y;
  return Math.hypot(ap.x - projX, ap.y - projY);
}

export function pointToRouteDistanceMeters(point: LatLon, route: WaypointRoute): number {
  const wps = route.waypoints;
  if (wps.length === 0) return 0;
  if (wps.length === 1) return haversineMeters(point, wps[0]);
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i < wps.length - 1; i++) {
    const d = pointToSegmentDistanceMeters(point, wps[i], wps[i + 1]);
    if (d < min) min = d;
  }
  return min;
}
