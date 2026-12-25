import { ApiError } from './apiError.ts';
import { STATIC_DEMO_MODE } from './mode.ts';

export { ApiError };

export interface HotelCapabilities {
  cap_device_health: boolean;
  cap_live_location: boolean;
  cap_route_compliance_off_route: boolean;
  cap_sos_awareness_readonly: boolean;
  cap_sos_response: boolean;
  cap_journey_operations: boolean;
}

export type UserRole =
  | 'group_supervisor'
  | 'operations_room_operator'
  | 'system_admin'
  | 'ministry_viewer'
  | 'hotel_inventory_staff'
  | 'hotel_operations_staff';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  hotelId: string | null;
  groupIds: string[];
  locale: 'en' | 'ar';
  hotelCapabilities: HotelCapabilities | null;
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  if (STATIC_DEMO_MODE) {
    // Browser-only synthetic backend for the static GitHub Pages demo.
    const { staticDemoFetch } = await import('../static/demoBackend.ts');
    return staticDemoFetch<T>(url, init);
  }
  const headers: Record<string, string> = {
    'X-SPW-CSRF': '1',
    ...((init.headers as Record<string, string>) || {})
  };
  if (init.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers
  });
  if (!res.ok) {
    let body = {};
    try {
      body = await res.json();
    } catch {
      // non-json error
    }
    throw new ApiError(res.status, body);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}
