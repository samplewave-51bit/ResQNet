import type { FastifyInstance } from 'fastify';
import { extractAuthContext } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { DispatchStore } from '../store/types.js';

interface KnowledgeRule {
  keywords: string[];
  answer: (ctx: {
    roleLabel: string;
    monitoredGrids: number;
    availableUnits: number;
  }) => string;
}

const RULES: KnowledgeRule[] = [
  {
    keywords: ['wave', 'ring', 'h3', 'hex', 'allocation', 'radius', 'distance'],
    answer: () =>
      'ResQNet uses H3 resolution-8 hexagonal grids (~0.74 km²). Wave 0 alerts responders in the crash hexagon plus its 6 direct neighbors (k <= 1). If unaccepted after 15 seconds, the backend automatically escalates to Wave 1 (k = 2) and Wave 2 regional units.',
  },
  {
    keywords: ['sos', 'report', 'accident', 'bystander', 'citizen', 'upload', 'camera', 'photo', 'video'],
    answer: () =>
      'On the Citizen SOS page (/citizen), your GPS pin and contact phone are all you need to tap "SEND EMERGENCY SOS NOW" in under 2 seconds. Photos, videos (via live camera, device storage, or Google Drive link), and hazard chips upload asynchronously without delaying dispatch.',
  },
  {
    keywords: ['first aid', 'waiting', 'bleeding', 'unconscious', 'burn', 'fire', 'cpr', 'help victim'],
    answer: () =>
      'While waiting for the ambulance: (1) Ensure scene safety and switch on hazard lights. (2) Do NOT move a victim with suspected neck/spine injury unless there is fire/fuel leak. (3) Apply firm direct pressure with clean cloth to stop heavy bleeding. (4) If unconscious and breathing, place them gently in the recovery position.',
  },
  {
    keywords: ['ambulance', 'claim', 'accept', '409', 'conflict', 'history', 'status'],
    answer: () =>
      'Ambulances receive real-time alerts with distance and ETA. Clicking "Accept & Claim Dispatch" atomically locks the incident (only 1 ambulance can claim; others receive 409 Conflict). Your status auto-transitions through DISPATCHED -> EN_ROUTE -> ARRIVED_ON_SCENE -> TRANSPORTING -> RETURNING, and every case is logged in Assignment History.',
  },
  {
    keywords: ['doctor', 'nurse', 'surgeon', 'physician', 'practitioner', 'license', 'verify', 'reject'],
    answer: () =>
      'Medical Practitioners choose their clinical role (Primary Doctor, Physician, Nurse, or Surgeon) and upload their license. If verification fails or mismatches the role, you receive an alert to update your role/license. Verified practitioners can Accept or Ignore nearby cases and view full bystander media upon acceptance.',
  },
  {
    keywords: ['grid', 'min 2', 'understaffed', 'ops', 'admin', 'readiness', 'coverage'],
    answer: ({ monitoredGrids, availableUnits }) =>
      `Operations Control (/ops) monitors ${monitoredGrids} Bengaluru H3 hotspot corridors (currently ${availableUnits} units AVAILABLE). Each grid requires at least 2 AVAILABLE ambulances; if a grid drops below 2, Ops receives a live grid.understaffed alert.`,
  },
  {
    keywords: ['google', 'login', 'register', 'password', 'rbac', 'role', 'account'],
    answer: () =>
      'ResQNet supports Google Identity Services (OAuth 2.0 / OIDC) with automatic username derivation from your email prefix, plus manual registration with strong passwords (8+ chars, letters, numbers, special character). Strict RBAC prevents direct URL navigation to unauthorized portals.',
  },
  {
    keywords: ['live', 'ready', 'units', 'stats', 'how many', 'status now'],
    answer: ({ roleLabel, monitoredGrids, availableUnits }) =>
      `Live ResQNet Telemetry (${roleLabel}): ${monitoredGrids} H3 hotspot grids monitored, ${availableUnits} responder unit(s) currently AVAILABLE for immediate dispatch.`,
  },
];

export function registerAssistantRoutes(
  app: FastifyInstance,
  deps: { store: DispatchStore; config: AppConfig },
): void {
  const { store, config } = deps;

  app.post('/api/v1/assistant/chat', async (request, reply) => {
    const body = request.body as { message?: string } | undefined;
    const rawMessage = body?.message?.trim() ?? '';
    if (!rawMessage) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Message is required' },
      });
    }

    const auth = extractAuthContext(request, config.jwtSecret);
    const roleLabel =
      auth.kind === 'user' ? auth.role : 'Visitor';

    const [zones, responders] = await Promise.all([
      store.listGridZones(),
      store.listAllResponders(),
    ]);
    const availableUnits = responders.filter(
      ({ responder }) => responder.operationalStatus === 'AVAILABLE',
    ).length;

    const lower = rawMessage.toLowerCase();

    if (/^(hi|hello|hey|help)\b/.test(lower)) {
      return reply.send({
        reply: `Hello! I'm ResQBot, your dedicated ResQNet assistant (${roleLabel} mode). Ask me about sending an SOS, Wave 0/1/2 dispatch, ambulance claims, practitioner licensing, grid readiness, or crash-scene first aid.`,
        inScope: true,
      });
    }

    for (const rule of RULES) {
      if (rule.keywords.some((kw) => lower.includes(kw))) {
        return reply.send({
          reply: rule.answer({
            roleLabel,
            monitoredGrids: zones.length,
            availableUnits,
          }),
          inScope: true,
        });
      }
    }

    return reply.send({
      reply:
        "I'm ResQBot, strictly scoped to the ResQNet emergency response platform. I cannot answer general or off-topic questions. Please ask about ResQNet SOS reporting, Wave dispatch, ambulance/practitioner workflows, H3 grid readiness, or crash-scene first aid.",
      inScope: false,
    });
  });
}
