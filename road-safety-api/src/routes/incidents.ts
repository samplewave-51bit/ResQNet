import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  canViewSensitiveIncidentDetails,
  ConfirmMediaRequestSchema,
  CreateIncidentRequestSchema,
  getApproximateLocation,
  getGridId,
  PatchIncidentRequestSchema,
  PresignMediaRequestSchema,
  selectRespondersForIncident,
  UpdateIncidentStatusRequestSchema,
  type UserRole,
} from '@samplewave-51bit/dispatch-core';
import { extractAuthContext, signBystanderToken } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { MediaSigner } from '../media.js';
import type { DispatchStore } from '../store/types.js';
import { checkAndBroadcastUnderstaffedGrids, type WsHub } from '../ws.js';

export function registerIncidentRoutes(
  app: FastifyInstance,
  deps: {
    store: DispatchStore;
    config: AppConfig;
    wsHub: WsHub;
    mediaSigner: MediaSigner;
  },
): void {
  const { store, config, wsHub, mediaSigner } = deps;

  app.get('/api/v1/incidents/my-history', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user') {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
    }

    const incidents = await store.listCitizenIncidents(auth.userId);
    const items = await Promise.all(
      incidents.map(async (inc) => {
        const details = await store.getIncidentWithDetails(inc.id);
        return {
          id: inc.id,
          status: inc.status,
          gridId: inc.gridId,
          location: inc.location,
          severityEstimate: inc.severityEstimate,
          optionalDetails: inc.optionalDetails,
          assignedResponders: (details?.assignments ?? []).map((a) => ({
            name: a.user.name,
            assignmentRole: a.assignment.assignmentRole,
            vehicleNumber: a.responder.vehicleNumber ?? undefined,
          })),
          reportedAt: inc.reportedAt.toISOString(),
          dispatchedAt: inc.dispatchedAt?.toISOString() ?? null,
          arrivedAt: inc.arrivedAt?.toISOString() ?? null,
          resolvedAt: inc.resolvedAt?.toISOString() ?? null,
        };
      }),
    );

    return reply.send({ items });
  });

  app.post('/api/v1/incidents', async (request, reply) => {
    const parsed = CreateIncidentRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid SOS payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const auth = extractAuthContext(request, config.jwtSecret);
    const now = new Date();
    const gridId = getGridId(parsed.data.location);

    const incident = await store.createIncident({
      bystanderUserId: auth.kind === 'user' ? auth.userId : null,
      bystanderPhoneTemp: parsed.data.consentContactShare
        ? (parsed.data.bystanderPhoneTemp ?? null)
        : null,
      location: parsed.data.location,
      gridId,
      severityEstimate: parsed.data.severityEstimate,
      optionalDetails: parsed.data.optionalDetails ?? null,
      now,
    });

    const bystanderToken = signBystanderToken(
      incident.id,
      config.jwtSecret,
      auth.kind === 'user' ? auth.userId : undefined,
    );

    const responders = await store.listAllocatableResponders();
    const plan = selectRespondersForIncident(
      parsed.data.location,
      responders,
      { now, heartbeatThresholdMs: config.staleHeartbeatThresholdMs },
    );

    const approximateLocation = getApproximateLocation(parsed.data.location);
    const initiallyAlerted = new Set<string>();
    for (const candidate of [
      ...plan.ambulanceCandidates,
      ...plan.professionalCandidates,
    ]) {
      initiallyAlerted.add(candidate.userId);
      wsHub.sendToUser(candidate.userId, {
        type: 'incident.alert',
        incidentId: incident.id,
        gridId: incident.gridId,
        approximateLocation,
        severityEstimate: incident.severityEstimate,
        distanceMeters: candidate.distanceMeters,
        estimatedEtaSeconds: candidate.estimatedEtaSeconds,
        wave: candidate.wave,
        reportedAt: incident.reportedAt.toISOString(),
      });
    }

    // Auto-escalate to Wave 1/2 responders if unaccepted after 15 seconds
    setTimeout(() => {
      void (async () => {
        try {
          const current = await store.getIncidentWithDetails(incident.id);
          if (!current || current.incident.status !== 'ALERTING') return;
          const latestResponders = await store.listAllocatableResponders();
          const escalatedPlan = selectRespondersForIncident(
            parsed.data.location,
            latestResponders,
            {
              now: new Date(),
              maxAmbulancesToAlert: 10,
              maxProfessionalsToAlert: 10,
              heartbeatThresholdMs: config.staleHeartbeatThresholdMs,
            },
          );
          for (const candidate of [
            ...escalatedPlan.ambulanceCandidates,
            ...escalatedPlan.professionalCandidates,
          ]) {
            if (initiallyAlerted.has(candidate.userId)) continue;
            wsHub.sendToUser(candidate.userId, {
              type: 'incident.alert',
              incidentId: incident.id,
              gridId: incident.gridId,
              approximateLocation,
              severityEstimate: current.incident.severityEstimate,
              distanceMeters: candidate.distanceMeters,
              estimatedEtaSeconds: candidate.estimatedEtaSeconds,
              wave: Math.max(1, candidate.wave),
              reportedAt: current.incident.reportedAt.toISOString(),
            });
          }
        } catch {
          // Non-fatal escalation sweep
        }
      })();
    }, 15_000).unref();

    await store.appendAuditLog({
      actorId: auth.kind === 'user' ? auth.userId : null,
      actorRole: auth.kind === 'user' ? auth.role : 'GUEST',
      action: 'INCIDENT_CREATED',
      targetType: 'INCIDENT',
      targetId: incident.id,
      metadata: {
        gridId,
        alertedAmbulances: plan.ambulanceCandidates.length,
        alertedProfessionals: plan.professionalCandidates.length,
      },
      ipAddress: request.ip,
    });

    return reply.status(201).send({
      incidentId: incident.id,
      status: incident.status,
      gridId: incident.gridId,
      bystanderToken,
      reportedAt: incident.reportedAt.toISOString(),
      alertedAmbulanceCount: plan.ambulanceCandidates.length,
      alertedProfessionalCount: plan.professionalCandidates.length,
    });
  });

  app.patch('/api/v1/incidents/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = PatchIncidentRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid incident patch payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const details = await store.getIncidentWithDetails(id);
    if (!details) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Incident not found' },
      });
    }

    const auth = extractAuthContext(request, config.jwtSecret);
    const isCreator =
      (auth.kind === 'bystander' && auth.incidentId === id) ||
      (auth.kind === 'user' && details.incident.bystanderUserId === auth.userId);

    if (!isCreator && !(auth.kind === 'user' && auth.role === 'ADMIN')) {
      return reply.status(403).send({
        error: { code: 'FORBIDDEN', message: 'Only the incident creator may update details' },
      });
    }

    const updated = await store.patchIncident({
      incidentId: id,
      severityEstimate: parsed.data.severityEstimate,
      optionalDetails: parsed.data.optionalDetails,
      bystanderPhoneTemp: parsed.data.bystanderPhoneTemp,
    });

    if (!updated) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Incident not found' },
      });
    }

    wsHub.broadcastToIncident(id, {
      type: 'incident.updated',
      incidentId: id,
      status: updated.status,
      version: updated.version,
      updatedAt: new Date().toISOString(),
    });

    return reply.send({
      incidentId: updated.id,
      version: updated.version,
      severityEstimate: updated.severityEstimate,
      optionalDetails: updated.optionalDetails,
    });
  });

  app.get('/api/v1/incidents/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const details = await store.getIncidentWithDetails(id);
    if (!details) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Incident not found' },
      });
    }

    const auth = extractAuthContext(request, config.jwtSecret);
    const viewerRole: UserRole =
      auth.kind === 'user' ? auth.role : 'BYSTANDER';
    const isCreator =
      (auth.kind === 'bystander' && auth.incidentId === id) ||
      (auth.kind === 'user' && details.incident.bystanderUserId === auth.userId);
    const isAssignedResponder =
      auth.kind === 'user' &&
      details.assignments.some((a) => a.assignment.responderId === auth.userId);

    const canViewSensitive = canViewSensitiveIncidentDetails({
      viewerRole,
      isCreator,
      isAssignedResponder,
      incidentStatus: details.incident.status,
    });

    const media = await Promise.all(
      details.media.map(async (m) => ({
        id: m.id,
        mediaType: m.mediaType,
        mimeType: m.mimeType,
        sizeBytes: m.sizeBytes,
        uploadStatus: m.uploadStatus,
        signedReadUrl:
          canViewSensitive && m.uploadStatus === 'UPLOADED'
            ? await mediaSigner.createReadUrl(m.storageKey)
            : undefined,
        createdAt: m.createdAt.toISOString(),
      })),
    );

    const location = canViewSensitive
      ? details.incident.location
      : getApproximateLocation(details.incident.location);

    return reply.send({
      id: details.incident.id,
      status: details.incident.status,
      gridId: details.incident.gridId,
      location,
      severityEstimate: details.incident.severityEstimate,
      optionalDetails: details.incident.optionalDetails,
      bystanderContact:
        canViewSensitive && details.incident.bystanderPhoneTemp
          ? { phone: details.incident.bystanderPhoneTemp }
          : null,
      assignedResponders: canViewSensitive
        ? details.assignments.map((a) => ({
            responderId: a.user.id,
            assignmentRole: a.assignment.assignmentRole,
            name: a.user.name,
            phone: a.user.phone,
            vehicleNumber: a.responder.vehicleNumber ?? undefined,
            operationalStatus: a.responder.operationalStatus,
            currentLocation: a.responder.currentLocation ?? undefined,
            acceptedAt: a.assignment.acceptedAt.toISOString(),
          }))
        : [],
      media,
      version: details.incident.version,
      reportedAt: details.incident.reportedAt.toISOString(),
      dispatchedAt: details.incident.dispatchedAt?.toISOString() ?? null,
      arrivedAt: details.incident.arrivedAt?.toISOString() ?? null,
      resolvedAt: details.incident.resolvedAt?.toISOString() ?? null,
    });
  });

  app.post('/api/v1/incidents/:id/accept', async (request, reply) => {
    const { id } = request.params as { id: string };
    const auth = extractAuthContext(request, config.jwtSecret);
    if (
      auth.kind !== 'user' ||
      (auth.role !== 'AMBULANCE' && auth.role !== 'PROFESSIONAL')
    ) {
      return reply.status(auth.kind === 'user' ? 403 : 401).send({
        error: {
          code: auth.kind === 'user' ? 'FORBIDDEN' : 'UNAUTHORIZED',
          message: 'Verified responder authentication required',
        },
      });
    }

    const now = new Date();
    const res = await store.acceptIncidentAtomic({
      incidentId: id,
      responderId: auth.userId,
      maxProfessionalsPerIncident: config.maxProfessionalsPerIncident,
      now,
    });

    if (!res.ok) {
      const status =
        res.code === 'NOT_FOUND'
          ? 404
          : res.code === 'FORBIDDEN'
            ? 403
            : res.code === 'CONFLICT'
              ? 409
              : 400;
      const errorCode =
        res.code === 'CONFLICT'
          ? 'CONFLICT_ALREADY_CLAIMED'
          : res.code === 'INVALID_STATE'
            ? 'INVALID_STATE_TRANSITION'
            : res.code;
      return reply.status(status).send({
        error: { code: errorCode, message: res.message },
      });
    }

    await store.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'INCIDENT_ACCEPTED',
      targetType: 'INCIDENT',
      targetId: id,
      metadata: { assignmentRole: res.assignment.assignmentRole },
      ipAddress: request.ip,
    });

    wsHub.broadcastToResponders(
      {
        type: 'incident.claimed',
        incidentId: id,
        claimedByRole: res.assignment.assignmentRole,
      },
      auth.userId,
    );

    wsHub.broadcastToIncident(id, {
      type: 'incident.updated',
      incidentId: id,
      status: res.incident.status,
      version: res.incident.version,
      updatedAt: now.toISOString(),
    });

    await checkAndBroadcastUnderstaffedGrids(store, wsHub);

    return reply.send({
      incidentId: res.incident.id,
      assignmentRole: res.assignment.assignmentRole,
      incidentStatus: res.incident.status,
      responderStatus: res.responder.operationalStatus,
      incidentLocation: res.incident.location,
      bystanderPhone: res.incident.bystanderPhoneTemp,
      optionalDetails: res.incident.optionalDetails,
    });
  });

  app.post('/api/v1/incidents/:id/status', async (request, reply) => {
    const { id } = request.params as { id: string };
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user') {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
    }

    const parsed = UpdateIncidentStatusRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid status update payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const existing = await store.getIncidentWithDetails(id);
    if (!existing) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Incident not found' },
      });
    }

    const isAssigned = existing.assignments.some(
      (a) => a.assignment.responderId === auth.userId,
    );
    if (!isAssigned && auth.role !== 'ADMIN') {
      return reply.status(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'Only assigned responders or admins can update incident status',
        },
      });
    }

    const now = new Date();
    const res = await store.transitionIncidentStatus({
      incidentId: id,
      nextStatus: parsed.data.status,
      expectedVersion: parsed.data.expectedVersion,
      now,
    });

    if (!res.ok) {
      const status =
        res.code === 'NOT_FOUND'
          ? 404
          : res.code === 'STALE_VERSION'
            ? 409
            : 400;
      return reply.status(status).send({
        error: { code: res.code, message: res.message },
      });
    }

    await store.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'INCIDENT_STATUS_UPDATED',
      targetType: 'INCIDENT',
      targetId: id,
      metadata: {
        status: res.incident.status,
        reason: parsed.data.reason,
      },
      ipAddress: request.ip,
    });

    wsHub.broadcastToIncident(id, {
      type: 'incident.updated',
      incidentId: id,
      status: res.incident.status,
      version: res.incident.version,
      updatedAt: now.toISOString(),
    });

    await checkAndBroadcastUnderstaffedGrids(store, wsHub);

    return reply.send({
      incidentId: res.incident.id,
      status: res.incident.status,
      version: res.incident.version,
    });
  });

  app.post('/api/v1/incidents/:id/media/presign', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = PresignMediaRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid media presign payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const details = await store.getIncidentWithDetails(id);
    if (!details) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Incident not found' },
      });
    }

    const auth = extractAuthContext(request, config.jwtSecret);
    const isCreator =
      (auth.kind === 'bystander' && auth.incidentId === id) ||
      (auth.kind === 'user' && details.incident.bystanderUserId === auth.userId);
    if (!isCreator && !(auth.kind === 'user' && auth.role === 'ADMIN')) {
      return reply.status(403).send({
        error: { code: 'FORBIDDEN', message: 'Only the incident creator can upload media' },
      });
    }

    if (details.media.length >= 5) {
      return reply.status(400).send({
        error: { code: 'MEDIA_LIMIT_EXCEEDED', message: 'Maximum 5 media files per incident' },
      });
    }

    const ext = parsed.data.mimeType.split('/')[1] ?? 'bin';
    const storageKey = `incidents/${id}/${crypto.randomUUID()}.${ext}`;
    const record = await store.createMediaRecord({
      incidentId: id,
      storageKey,
      mediaType: parsed.data.mediaType,
      mimeType: parsed.data.mimeType,
      sizeBytes: parsed.data.sizeBytes,
    });

    const signed = await mediaSigner.createUploadUrl({
      storageKey,
      mimeType: parsed.data.mimeType,
      sizeBytes: parsed.data.sizeBytes,
    });

    return reply.status(201).send({
      mediaId: record.id,
      uploadUrl: signed.uploadUrl,
      storageKey,
      expiresAt: signed.expiresAt,
    });
  });

  app.post('/api/v1/incidents/:id/media/confirm', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = ConfirmMediaRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid media confirmation payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const details = await store.getIncidentWithDetails(id);
    if (!details) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Incident not found' },
      });
    }

    const auth = extractAuthContext(request, config.jwtSecret);
    const isCreator =
      (auth.kind === 'bystander' && auth.incidentId === id) ||
      (auth.kind === 'user' && details.incident.bystanderUserId === auth.userId);
    if (!isCreator && !(auth.kind === 'user' && auth.role === 'ADMIN')) {
      return reply.status(403).send({
        error: { code: 'FORBIDDEN', message: 'Only the incident creator can confirm media' },
      });
    }

    const updated = await store.confirmMediaUpload({
      incidentId: id,
      mediaId: parsed.data.mediaId,
      uploadStatus: parsed.data.uploadStatus,
    });

    if (!updated) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Media record not found' },
      });
    }

    wsHub.broadcastToIncident(id, {
      type: 'incident.updated',
      incidentId: id,
      status: details.incident.status,
      version: details.incident.version,
      updatedAt: new Date().toISOString(),
    });

    return reply.send({
      mediaId: updated.id,
      uploadStatus: updated.uploadStatus,
    });
  });

  // Local signed upload/download fallback when S3/MinIO is not configured
  app.addContentTypeParser(
    ['video/mp4', 'video/webm', 'video/quicktime', 'image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'],
    { parseAs: 'buffer' },
    (_req, body, done) => done(null, body),
  );

  app.put('/api/v1/media-local/:storageKey', async (request, reply) => {
    if (!mediaSigner.verifyLocalSignature || !mediaSigner.storeLocalBlob) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not enabled' } });
    }
    const { storageKey } = request.params as { storageKey: string };
    const { op, expires, sig } = request.query as {
      op?: string;
      expires?: string;
      sig?: string;
    };
    const decodedKey = decodeURIComponent(storageKey);
    if (
      op !== 'put' ||
      !expires ||
      !sig ||
      !mediaSigner.verifyLocalSignature(decodedKey, 'put', expires, sig)
    ) {
      return reply.status(403).send({ error: { code: 'FORBIDDEN', message: 'Invalid signature' } });
    }
    const body = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(String(request.body ?? ''));
    mediaSigner.storeLocalBlob(
      decodedKey,
      String(request.headers['content-type'] ?? 'application/octet-stream'),
      body,
    );
    return reply.status(200).send({ ok: true });
  });

  app.get('/api/v1/media-local/:storageKey', async (request, reply) => {
    if (!mediaSigner.verifyLocalSignature || !mediaSigner.readLocalBlob) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not enabled' } });
    }
    const { storageKey } = request.params as { storageKey: string };
    const { op, expires, sig } = request.query as {
      op?: string;
      expires?: string;
      sig?: string;
    };
    const decodedKey = decodeURIComponent(storageKey);
    if (
      op !== 'get' ||
      !expires ||
      !sig ||
      !mediaSigner.verifyLocalSignature(decodedKey, 'get', expires, sig)
    ) {
      return reply.status(403).send({ error: { code: 'FORBIDDEN', message: 'Invalid signature' } });
    }
    const blob = mediaSigner.readLocalBlob(decodedKey);
    if (!blob) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Blob not found' } });
    }
    return reply.header('Content-Type', blob.contentType).send(blob.data);
  });
}
