import type { WebSocket } from '@fastify/websocket';
import {
  evaluateGridReadiness,
  getGridId,
  WsClientEventSchema,
  type WsServerEvent,
} from '@samplewave-51bit/dispatch-core';
import { verifyToken, type AccessTokenPayload } from './auth.js';
import type { DispatchStore } from './store/types.js';

interface ClientMeta {
  socket: WebSocket;
  userId?: string;
  role?: string;
  subscribedIncidents: Set<string>;
  isResponderRoom: boolean;
  isOpsRoom: boolean;
}

export class WsHub {
  private readonly clients = new Set<ClientMeta>();

  addClient(socket: WebSocket, token?: string, jwtSecret?: string): ClientMeta {
    const meta: ClientMeta = {
      socket,
      subscribedIncidents: new Set(),
      isResponderRoom: false,
      isOpsRoom: false,
    };

    if (token && jwtSecret) {
      try {
        const decoded = verifyToken(token, jwtSecret) as Partial<AccessTokenPayload>;
        if (decoded.tokenType === 'access' && decoded.sub) {
          meta.userId = decoded.sub;
          meta.role = decoded.role;
        }
      } catch {
        // Anonymous WS clients can still subscribe to incident updates
      }
    }

    this.clients.add(meta);
    return meta;
  }

  removeClient(meta: ClientMeta): void {
    this.clients.delete(meta);
  }

  async handleClientMessage(
    meta: ClientMeta,
    raw: string,
    store: DispatchStore,
  ): Promise<void> {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      return;
    }

    const parsed = WsClientEventSchema.safeParse(parsedJson);
    if (!parsed.success) return;

    const event = parsed.data;
    switch (event.type) {
      case 'subscribe.incident':
        meta.subscribedIncidents.add(event.incidentId);
        break;
      case 'subscribe.responder':
        if (meta.role === 'AMBULANCE' || meta.role === 'PROFESSIONAL') {
          meta.isResponderRoom = true;
        }
        break;
      case 'subscribe.ops':
        if (meta.role === 'ADMIN') {
          meta.isOpsRoom = true;
        }
        break;
      case 'responder.heartbeat': {
        if (!meta.userId || (meta.role !== 'AMBULANCE' && meta.role !== 'PROFESSIONAL')) {
          return;
        }
        const now = new Date();
        const gridId = getGridId(event.location);
        const updated = await store.updateResponderLocation({
          userId: meta.userId,
          location: event.location,
          gridId,
          now,
        });
        if (updated?.activeIncidentId) {
          this.broadcastToIncident(updated.activeIncidentId, {
            type: 'responder.location',
            incidentId: updated.activeIncidentId,
            responderId: meta.userId,
            operationalStatus: updated.responder.operationalStatus,
            location: event.location,
            updatedAt: now.toISOString(),
          });
        }
        break;
      }
    }
  }

  private send(socket: WebSocket, event: WsServerEvent): void {
    if (socket.readyState === 1) {
      socket.send(JSON.stringify(event));
    }
  }

  sendToUser(userId: string, event: WsServerEvent): void {
    for (const c of this.clients) {
      if (c.userId === userId) {
        this.send(c.socket, event);
      }
    }
  }

  broadcastToResponders(event: WsServerEvent, excludeUserId?: string): void {
    for (const c of this.clients) {
      if (c.isResponderRoom && c.userId !== excludeUserId) {
        this.send(c.socket, event);
      }
    }
  }

  broadcastToIncident(incidentId: string, event: WsServerEvent): void {
    for (const c of this.clients) {
      if (c.subscribedIncidents.has(incidentId)) {
        this.send(c.socket, event);
      }
    }
  }

  broadcastToOps(event: WsServerEvent): void {
    for (const c of this.clients) {
      if (c.isOpsRoom) {
        this.send(c.socket, event);
      }
    }
  }
}

export async function checkAndBroadcastUnderstaffedGrids(
  store: DispatchStore,
  wsHub: WsHub,
): Promise<void> {
  const [zones, responders] = await Promise.all([
    store.listGridZones(),
    store.listAllResponders(),
  ]);
  const reports = evaluateGridReadiness(
    zones,
    responders.map(({ responder }) => ({
      responderType: responder.responderType,
      operationalStatus: responder.operationalStatus,
      currentGridId: responder.currentGridId,
    })),
  );
  const nowIso = new Date().toISOString();
  for (const r of reports) {
    if (r.isUnderstaffed && (r.riskLevel === 'HIGH' || r.riskLevel === 'MEDIUM')) {
      wsHub.broadcastToOps({
        type: 'grid.understaffed',
        gridId: r.gridId,
        riskLevel: r.riskLevel,
        availableAmbulances: r.availableAmbulances,
        minRequired: r.minAmbulances,
        detectedAt: nowIso,
      });
    }
  }
}
