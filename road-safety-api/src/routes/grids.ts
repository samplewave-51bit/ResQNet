import type { FastifyInstance } from 'fastify';
import { evaluateGridReadiness } from '@samplewave-51bit/dispatch-core';
import { extractAuthContext } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { DispatchStore } from '../store/types.js';

export function registerGridRoutes(
  app: FastifyInstance,
  deps: { store: DispatchStore; config: AppConfig },
): void {
  const { store, config } = deps;

  app.get('/api/v1/public/stats', async (_request, reply) => {
    const [zones, responders] = await Promise.all([
      store.listGridZones(),
      store.listAllResponders(),
    ]);
    const availableUnits = responders.filter(
      ({ responder }) => responder.operationalStatus === 'AVAILABLE',
    ).length;
    return reply.send({
      monitoredGrids: zones.length,
      availableResponders: availableUnits,
      totalResponders: responders.length,
    });
  });

  app.get('/api/v1/grids/coverage', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user' || auth.role !== 'ADMIN') {
      return reply.status(auth.kind === 'user' ? 403 : 401).send({
        error: {
          code: auth.kind === 'user' ? 'FORBIDDEN' : 'UNAUTHORIZED',
          message: 'Admin access required for grid coverage',
        },
      });
    }

    const [zones, responders] = await Promise.all([
      store.listGridZones(),
      store.listAllResponders(),
    ]);

    const grids = evaluateGridReadiness(
      zones,
      responders.map(({ responder }) => ({
        responderType: responder.responderType,
        operationalStatus: responder.operationalStatus,
        currentGridId: responder.currentGridId,
      })),
    );

    return reply.send({
      generatedAt: new Date().toISOString(),
      totalUnderstaffedGrids: grids.filter((g) => g.isUnderstaffed).length,
      grids,
    });
  });

  app.get('/api/v1/ops/practitioners', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user' || auth.role !== 'ADMIN') {
      return reply.status(auth.kind === 'user' ? 403 : 401).send({
        error: {
          code: auth.kind === 'user' ? 'FORBIDDEN' : 'UNAUTHORIZED',
          message: 'Admin access required',
        },
      });
    }

    const responders = await store.listAllResponders();
    const practitioners = responders
      .filter(({ responder }) => responder.responderType === 'PROFESSIONAL')
      .map(({ user, responder }) => ({
        userId: user.id,
        name: user.name,
        phone: user.phone,
        medicalSpecialty: responder.medicalSpecialty ?? null,
        licenseOrCertId: responder.licenseOrCertId,
        licenseDocumentName: responder.licenseDocumentName ?? null,
        licenseReviewStatus: responder.licenseReviewStatus ?? 'VERIFIED',
        licenseRejectionReason: responder.licenseRejectionReason ?? null,
        verificationStatus: responder.verificationStatus,
      }));

    return reply.send({ practitioners });
  });
}
