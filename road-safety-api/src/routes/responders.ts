import type { FastifyInstance } from 'fastify';
import {
  BENGALURU_DEFAULT_CENTER,
  getApproximateLocation,
  getGridId,
  haversineDistanceMeters,
  transitionResponderStatusManual,
  UpdateResponderLocationRequestSchema,
  UpdateResponderStatusRequestSchema,
} from '@samplewave-51bit/dispatch-core';
import { extractAuthContext } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { DispatchStore, MedicalSpecialty } from '../store/types.js';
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
      licenseOrCertId: found.responder.licenseOrCertId,
      medicalSpecialty: found.responder.medicalSpecialty ?? null,
      licenseDocumentName: found.responder.licenseDocumentName ?? null,
      licenseReviewStatus: found.responder.licenseReviewStatus ?? 'VERIFIED',
      licenseRejectionReason: found.responder.licenseRejectionReason ?? null,
      verificationStatus: found.responder.verificationStatus,
      operationalStatus: found.responder.operationalStatus,
      currentLocation: found.responder.currentLocation,
      currentGridId: found.responder.currentGridId,
      lastSeenAt: found.responder.lastSeenAt.toISOString(),
    });
  });

  app.get('/api/v1/responders/me/alerts', async (request, reply) => {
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

    const myLoc = found.responder.currentLocation ?? BENGALURU_DEFAULT_CENTER;
    const openIncidents = await store.listOpenAlertingIncidents();

    const alerts = [];
    for (const inc of openIncidents) {
      if (auth.role === 'AMBULANCE' && inc.status !== 'ALERTING') continue;
      const details = await store.getIncidentWithDetails(inc.id);
      const alreadyMine = details?.assignments.some(
        (a) => a.assignment.responderId === auth.userId,
      );
      if (alreadyMine) continue;

      const distanceMeters = Math.round(haversineDistanceMeters(myLoc, inc.location));
      const estimatedEtaSeconds = Math.max(1, Math.round(distanceMeters / 11.1));
      alerts.push({
        type: 'incident.alert' as const,
        incidentId: inc.id,
        gridId: inc.gridId,
        approximateLocation: getApproximateLocation(inc.location),
        severityEstimate: inc.severityEstimate,
        distanceMeters,
        estimatedEtaSeconds,
        wave: 0,
        reportedAt: inc.reportedAt.toISOString(),
      });
    }

    return reply.send({ alerts });
  });

  app.get('/api/v1/responders/me/history', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user' || (auth.role !== 'AMBULANCE' && auth.role !== 'PROFESSIONAL')) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Responder authentication required' },
      });
    }

    const history = await store.listResponderHistory(auth.userId);
    return reply.send({
      totalAssigned: history.length,
      totalResolved: history.filter((h) => h.incident.status === 'RESOLVED').length,
      items: history.map((h) => ({
        assignmentId: h.assignment.id,
        incidentId: h.incident.id,
        gridId: h.incident.gridId,
        location: h.incident.location,
        incidentStatus: h.incident.status,
        assignmentStatus: h.assignment.status,
        severityEstimate: h.incident.severityEstimate,
        optionalDetails: h.incident.optionalDetails,
        reportedAt: h.incident.reportedAt.toISOString(),
        dispatchedAt: h.incident.dispatchedAt?.toISOString() ?? null,
        arrivedAt: h.incident.arrivedAt?.toISOString() ?? null,
        acceptedAt: h.assignment.acceptedAt.toISOString(),
        resolvedAt: h.incident.resolvedAt?.toISOString() ?? null,
      })),
    });
  });

  app.put('/api/v1/responders/me/license', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user' || auth.role !== 'PROFESSIONAL') {
      return reply.status(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'Medical practitioner authentication required',
        },
      });
    }

    const body = request.body as {
      medicalSpecialty?: MedicalSpecialty;
      licenseOrCertId?: string;
      licenseDocumentName?: string;
    } | undefined;

    if (
      !body?.medicalSpecialty ||
      !['PRIMARY_DOCTOR', 'PHYSICIAN', 'NURSE', 'SURGEON'].includes(body.medicalSpecialty) ||
      !body.licenseOrCertId?.trim() ||
      !body.licenseDocumentName?.trim()
    ) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Specialty, license ID, and license document are required',
        },
      });
    }

    const updated = await store.updatePractitionerLicense({
      userId: auth.userId,
      medicalSpecialty: body.medicalSpecialty,
      licenseOrCertId: body.licenseOrCertId.trim(),
      licenseDocumentName: body.licenseDocumentName.trim(),
    });

    if (!updated) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Practitioner profile not found' },
      });
    }

    return reply.send({
      medicalSpecialty: updated.medicalSpecialty,
      licenseOrCertId: updated.licenseOrCertId,
      licenseDocumentName: updated.licenseDocumentName,
      licenseReviewStatus: updated.licenseReviewStatus,
      licenseRejectionReason: updated.licenseRejectionReason,
      verificationStatus: updated.verificationStatus,
    });
  });

  app.post('/api/v1/responders/:userId/review-license', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user' || auth.role !== 'ADMIN') {
      return reply.status(403).send({
        error: { code: 'FORBIDDEN', message: 'Admin access required' },
      });
    }

    const { userId } = request.params as { userId: string };
    const body = request.body as { approved?: boolean; reason?: string } | undefined;
    const updated = await store.reviewPractitionerLicense({
      userId,
      approved: Boolean(body?.approved),
      reason: body?.reason,
    });

    if (!updated) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Practitioner not found' },
      });
    }

    return reply.send({
      userId: updated.userId,
      licenseReviewStatus: updated.licenseReviewStatus,
      licenseRejectionReason: updated.licenseRejectionReason,
      verificationStatus: updated.verificationStatus,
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
