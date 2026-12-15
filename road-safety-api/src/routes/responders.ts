import type { FastifyInstance } from 'fastify';
import {
  getGridId,
  transitionResponderStatusManual,
  UpdateResponderLocationRequestSchema,
  UpdateResponderStatusRequestSchema,
} from '@samplewave-51bit/dispatch-core';
import { extractAuthContext } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { DispatchStore } from '../store/types.js';
import { checkAndBroadcastUnderstaffedGrids, type WsHub } from '../ws.js';

export function registerResponderRoutes(
  app: FastifyInstance,
  deps: { store: DispatchStore; config: AppConfig; wsHub: WsHub },
): void {
  const { store, config, wsHub } = deps;

  app.get('/api/v1/responders/me', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user' || (auth.role !== 'AMBULANCE' && auth.role !== 'PROFESSIONAL')) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Responder authentication required' },
      });
    }

    const found = await store.findUserById(auth.userId);
    if (!found?.responder) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Responder profile not found' },
      });
    }

    return reply.send({
      userId: found.user.id,
      name: found.user.name,
      responderType: found.responder.responderType,
      vehicleNumber: found.responder.vehicleNumber,
      verificationStatus: found.responder.verificationStatus,
      operationalStatus: found.responder.operationalStatus,
      currentLocation: found.responder.currentLocation,
      currentGridId: found.responder.currentGridId,
      lastSeenAt: found.responder.lastSeenAt.toISOString(),
    });
  });

  app.put('/api/v1/responders/me/location', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user' || (auth.role !== 'AMBULANCE' && auth.role !== 'PROFESSIONAL')) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Responder authentication required' },
      });
    }

    const parsed = UpdateResponderLocationRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid location payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const now = new Date();
    const gridId = getGridId(parsed.data.location);
    const updated = await store.updateResponderLocation({
      userId: auth.userId,
      location: parsed.data.location,
      gridId,
      now,
    });

    if (!updated) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Responder profile not found' },
      });
    }

    if (updated.activeIncidentId) {
      wsHub.broadcastToIncident(updated.activeIncidentId, {
        type: 'responder.location',
        incidentId: updated.activeIncidentId,
        responderId: auth.userId,
        operationalStatus: updated.responder.operationalStatus,
        location: parsed.data.location,
        updatedAt: now.toISOString(),
      });
    }

    return reply.send({
      currentGridId: updated.responder.currentGridId,
      lastSeenAt: updated.responder.lastSeenAt.toISOString(),
    });
  });

  app.put('/api/v1/responders/me/status', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user' || (auth.role !== 'AMBULANCE' && auth.role !== 'PROFESSIONAL')) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Responder authentication required' },
      });
    }

    const parsed = UpdateResponderStatusRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid operational status payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const found = await store.findUserById(auth.userId);
    if (!found?.responder) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Responder profile not found' },
      });
    }

    const hasActive = await store.hasActiveAssignment(auth.userId);
    const transition = transitionResponderStatusManual(
      found.responder.operationalStatus,
      parsed.data.operationalStatus,
      hasActive,
    );

    if (!transition.ok || !transition.nextStatus) {
      return reply.status(400).send({
        error: {
          code: 'INVALID_STATE_TRANSITION',
          message: transition.error ?? 'Invalid status transition',
        },
      });
    }

    const updated = await store.updateResponderStatus({
      userId: auth.userId,
      operationalStatus: transition.nextStatus,
    });

    await store.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'RESPONDER_STATUS_CHANGE',
      targetType: 'RESPONDER',
      targetId: auth.userId,
      metadata: {
        from: found.responder.operationalStatus,
        to: transition.nextStatus,
      },
      ipAddress: request.ip,
    });

    await checkAndBroadcastUnderstaffedGrids(store, wsHub);

    return reply.send({
      operationalStatus: updated?.operationalStatus ?? transition.nextStatus,
    });
  });
}
