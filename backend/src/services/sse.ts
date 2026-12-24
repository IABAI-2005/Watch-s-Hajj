import type { ServerResponse } from 'node:http';
import type { UserRole } from '../auth/policy.ts';

export type SseEventType =
  | 'telemetry'
  | 'alert_updated'
  | 'journey_alert_updated'
  | 'clock_tick'
  | 'command_updated'
  | 'watch_state_reset';

export interface SseClient {
  id: string;
  userId: string;
  role: UserRole;
  hotelId: string | null;
  groupIds: string[];
  capJourneyOperations?: boolean;
  canReceiveJourneyAlerts?: () => boolean;
  res: ServerResponse;
  onClose?: () => void;
}

export interface SseScope {
  hotelId?: string | null;
  groupId?: string | null;
  roles?: UserRole[];
}

export class SseBroadcaster {
  private clients = new Map<string, SseClient>();

  add(client: SseClient): void {
    this.clients.set(client.id, client);
  }

  remove(id: string): void {
    const client = this.clients.get(id);
    if (!client) return;
    this.clients.delete(id);
    try {
      client.onClose?.();
    } catch {
      // ignore cleanup callback errors on teardown
    }
  }

  closeAll(): void {
    const entries = Array.from(this.clients.values());
    this.clients.clear();
    for (const client of entries) {
      try {
        client.onClose?.();
      } catch {
        // ignore cleanup callback errors on teardown
      }
      if (!client.res.writableEnded && !client.res.destroyed) {
        try {
          client.res.end();
        } catch {
          // socket may already be closed
        }
      }
    }
  }

  broadcast(event: SseEventType, data: unknown, scope: SseScope = {}): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const [id, client] of this.clients) {
      if (!this.canReceive(client, event, scope)) continue;
      try {
        client.res.write(payload);
      } catch {
        this.clients.delete(id);
      }
    }
  }

  private canReceive(client: SseClient, event: SseEventType, scope: SseScope): boolean {
    if (event === 'clock_tick') return true;
    if (scope.roles && !scope.roles.includes(client.role)) return false;
    if (client.role === 'operations_room_operator' || client.role === 'system_admin') {
      return event === 'watch_state_reset' || client.role === 'operations_room_operator' || event === 'command_updated';
    }
    if (client.role === 'ministry_viewer') return false;
    if (client.role === 'group_supervisor') {
      if (!scope.groupId) return false;
      return client.groupIds.includes(scope.groupId);
    }
    if (client.role === 'hotel_inventory_staff') {
      return event === 'watch_state_reset' && !!scope.hotelId && scope.hotelId === client.hotelId;
    }
    if (client.role === 'hotel_operations_staff') {
      if (event === 'journey_alert_updated') {
        const hasJourneyCap = client.canReceiveJourneyAlerts
          ? client.canReceiveJourneyAlerts()
          : Boolean(client.capJourneyOperations);
        if (!hasJourneyCap) return false;
      }
      return !!scope.hotelId && scope.hotelId === client.hotelId;
    }
    return false;
  }

  size(): number {
    return this.clients.size;
  }
}
