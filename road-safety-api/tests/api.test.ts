import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OAuth2Client } from 'google-auth-library';
import {
  AcceptIncidentResponseSchema,
  CreateIncidentResponseSchema,
  GridCoverageResponseSchema,
  IncidentDetailResponseSchema,
} from '@samplewave-51bit/dispatch-core';
import { buildApp, type AppContext } from '../src/app.js';

let ctx: AppContext;

async function login(phone: string, password: string) {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { phoneOrEmail: phone, password },
  });
  expect(res.statusCode).toBe(200);
  return res.json() as { accessToken: string; user: { id: string; role: string } };
}

async function registerAmbulance(idx: number) {
  const phone = `+919800000${String(idx).padStart(3, '0')}`;
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: {
      username: `race_amb_${idx}`,
      role: 'AMBULANCE',
      name: `Race Ambulance ${idx}`,
      phone,
      password: 'RaceUnit@2026!',
      consentLocationShare: true,
      responderProfile: {
        responderType: 'AMBULANCE',
        vehicleNumber: `KA-01-RC-${idx}`,
        licenseOrCertId: `LIC-${idx}`,
      },
    },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { accessToken: string; user: { id: string } };
}

beforeAll(async () => {
  ctx = await buildApp({
    enableBackgroundWorker: false,
    configOverrides: {
      jwtSecret: 'test-secret-key',
      googleClientId: 'test-google-client-id.apps.googleusercontent.com',
    },
  });
});

afterAll(async () => {
  await ctx.app.close();
});

describe('road-safety-api End-to-End & Concurrency', () => {
  it('allows guest SOS creation, enforces RBAC/privacy masking, and validates Zod contracts', async () => {
    const sosRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: {
        location: { latitude: 12.9176, longitude: 77.6238, accuracyMeters: 10 },
        severityEstimate: 'HIGH',
        bystanderPhoneTemp: '+919876543210',
        consentContactShare: true,
      },
    });
    expect(sosRes.statusCode).toBe(201);
    const created = CreateIncidentResponseSchema.parse(sosRes.json());
    expect(created.status).toBe('ALERTING');
    expect(created.alertedAmbulanceCount).toBeGreaterThanOrEqual(1);

    // Unassigned ambulance must NOT see bystander phone or exact location
    const amb3 = await login('+919900000103', 'Amb3@Rescue26');
    const unassignedView = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/incidents/${created.incidentId}`,
      headers: { authorization: `Bearer ${amb3.accessToken}` },
    });
    expect(unassignedView.statusCode).toBe(200);
    const parsedUnassigned = IncidentDetailResponseSchema.parse(unassignedView.json());
    expect(parsedUnassigned.bystanderContact).toBeNull();
    expect(parsedUnassigned.assignedResponders).toEqual([]);

    // Creator (via x-bystander-token) CAN see bystanderContact and patch details
    const patchRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/incidents/${created.incidentId}`,
      headers: { 'x-bystander-token': created.bystanderToken },
      payload: {
        optionalDetails: { vehicleCount: 2, victimsTrapped: true },
      },
    });
    expect(patchRes.statusCode).toBe(200);

    const creatorView = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/incidents/${created.incidentId}`,
      headers: { 'x-bystander-token': created.bystanderToken },
    });
    expect(creatorView.statusCode).toBe(200);
    const parsedCreator = IncidentDetailResponseSchema.parse(creatorView.json());
    expect(parsedCreator.bystanderContact?.phone).toBe('+919876543210');
    expect(parsedCreator.optionalDetails?.victimsTrapped).toBe(true);
  });

  it('guarantees atomic acceptance: 8 parallel ambulance accepts -> 1x 200 OK and 7x 409 Conflict', async () => {
    const sosRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: {
        location: { latitude: 12.9716, longitude: 77.5946 },
        severityEstimate: 'CRITICAL',
        bystanderPhoneTemp: '+919111122222',
      },
    });
    expect(sosRes.statusCode).toBe(201);
    const { incidentId } = sosRes.json() as { incidentId: string };

    const ambulances = await Promise.all(
      Array.from({ length: 8 }, (_, i) => registerAmbulance(i + 1)),
    );

    const responses = await Promise.all(
      ambulances.map((a) =>
        ctx.app.inject({
          method: 'POST',
          url: `/api/v1/incidents/${incidentId}/accept`,
          headers: { authorization: `Bearer ${a.accessToken}` },
        }),
      ),
    );

    const okResponses = responses.filter((r) => r.statusCode === 200);
    const conflictResponses = responses.filter((r) => r.statusCode === 409);

    expect(okResponses).toHaveLength(1);
    expect(conflictResponses).toHaveLength(7);

    const accepted = AcceptIncidentResponseSchema.parse(okResponses[0]!.json());
    expect(accepted.incidentStatus).toBe('DISPATCHED');
    expect(accepted.responderStatus).toBe('DISPATCHED');
    expect(accepted.bystanderPhone).toBe('+919111122222');

    for (const c of conflictResponses) {
      expect(c.json().error.code).toBe('CONFLICT_ALREADY_CLAIMED');
    }
  });

  it('syncs responder operational status through incident progression and flags understaffed grids', async () => {
    const admin = await login('+919900000001', 'OpsAdmin#2026!');
    const amb1 = await login('+919900000101', 'Amb1@Rescue26');

    // Before dispatch, Silk Board has 2 AVAILABLE ambulances
    const beforeCov = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/grids/coverage',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(beforeCov.statusCode).toBe(200);
    const beforeData = GridCoverageResponseSchema.parse(beforeCov.json());
    expect(beforeData.grids[0]!.availableAmbulances).toBe(2);
    expect(beforeData.grids[0]!.isUnderstaffed).toBe(false);

    // Create & accept incident
    const sosRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: { location: { latitude: 12.9176, longitude: 77.6238 } },
    });
    const { incidentId } = sosRes.json() as { incidentId: string };

    const acceptRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/accept`,
      headers: { authorization: `Bearer ${amb1.accessToken}` },
    });
    expect(acceptRes.statusCode).toBe(200);

    // After dispatch, Silk Board drops to 1 AVAILABLE -> understaffed!
    const afterCov = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/grids/coverage',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    const afterData = GridCoverageResponseSchema.parse(afterCov.json());
    expect(afterData.grids[0]!.availableAmbulances).toBe(1);
    expect(afterData.grids[0]!.isUnderstaffed).toBe(true);

    // Progress incident: DISPATCHED -> EN_ROUTE -> ARRIVED_ON_SCENE -> TRANSPORTING -> RESOLVED
    for (const status of ['EN_ROUTE', 'ARRIVED_ON_SCENE', 'TRANSPORTING', 'RESOLVED']) {
      const stRes = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/incidents/${incidentId}/status`,
        headers: { authorization: `Bearer ${amb1.accessToken}` },
        payload: { status },
      });
      expect(stRes.statusCode).toBe(200);
    }

    // After RESOLVED, responder should auto-sync to RETURNING
    const meRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/responders/me',
      headers: { authorization: `Bearer ${amb1.accessToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().operationalStatus).toBe('RETURNING');
  });

  it('handles presigned media upload & confirm and rejects non-admin grid coverage access', async () => {
    const amb1 = await login('+919900000101', 'Amb1@Rescue26');
    const nonAdminCov = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/grids/coverage',
      headers: { authorization: `Bearer ${amb1.accessToken}` },
    });
    expect(nonAdminCov.statusCode).toBe(403);

    const sosRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: { location: { latitude: 12.9716, longitude: 77.5946 } },
    });
    const { incidentId, bystanderToken } = sosRes.json() as {
      incidentId: string;
      bystanderToken: string;
    };

    const presignRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/media/presign`,
      headers: { 'x-bystander-token': bystanderToken },
      payload: {
        mediaType: 'IMAGE',
        mimeType: 'image/jpeg',
        sizeBytes: 1024,
      },
    });
    expect(presignRes.statusCode).toBe(201);
    const { mediaId, uploadUrl } = presignRes.json() as {
      mediaId: string;
      uploadUrl: string;
    };

    const uploadPath = new URL(uploadUrl).pathname + new URL(uploadUrl).search;
    const putRes = await ctx.app.inject({
      method: 'PUT',
      url: uploadPath,
      headers: { 'content-type': 'image/jpeg' },
      payload: Buffer.from('fake-jpeg-bytes'),
    });
    expect(putRes.statusCode).toBe(200);

    const confirmRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/media/confirm`,
      headers: { 'x-bystander-token': bystanderToken },
      payload: { mediaId, uploadStatus: 'UPLOADED' },
    });
    expect(confirmRes.statusCode).toBe(200);

    const viewRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/incidents/${incidentId}`,
      headers: { 'x-bystander-token': bystanderToken },
    });
    expect(viewRes.statusCode).toBe(200);
    expect(viewRes.json().media[0].signedReadUrl).toContain('/api/v1/media-local/');
  });

  it('supports Google OAuth + role onboarding, practitioner license rejection, and responder history', async () => {
    const verifySpy = vi
      .spyOn(OAuth2Client.prototype, 'verifyIdToken')
      .mockImplementation(async () => ({
        getPayload: () => ({
          sub: 'google-sub-vikram-1',
          email: 'dr.vikram@gmail.com',
          email_verified: true,
          name: 'Dr. Vikram Mehta',
        }),
      }) as never);

    const googleRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/google',
      payload: { idToken: 'mock-verified-google-jwt' },
    });
    verifySpy.mockRestore();
    expect(googleRes.statusCode).toBe(200);
    const googleBody = googleRes.json() as {
      accessToken: string;
      user: { username: string; needsRoleSelection: boolean };
    };
    expect(googleBody.user.username).toBe('dr.vikram');
    expect(googleBody.user.needsRoleSelection).toBe(true);

    const onboardRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/onboarding',
      headers: { authorization: `Bearer ${googleBody.accessToken}` },
      payload: {
        role: 'PROFESSIONAL',
        medicalSpecialty: 'SURGEON',
        licenseOrCertId: 'INVALID-DOC-001',
        licenseDocumentName: 'invalid-cert.pdf',
      },
    });
    expect(onboardRes.statusCode).toBe(200);
    const onboardBody = onboardRes.json() as {
      accessToken: string;
      responder: { licenseReviewStatus: string; licenseRejectionReason: string };
    };
    expect(onboardBody.responder.licenseReviewStatus).toBe('REJECTED');
    expect(onboardBody.responder.licenseRejectionReason).toContain('does not match');

    // Re-upload valid license and change role to PHYSICIAN
    const fixRes = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/responders/me/license',
      headers: { authorization: `Bearer ${onboardBody.accessToken}` },
      payload: {
        medicalSpecialty: 'PHYSICIAN',
        licenseOrCertId: 'KMC-55443',
        licenseDocumentName: 'kmc-55443.pdf',
      },
    });
    expect(fixRes.statusCode).toBe(200);
    expect(fixRes.json().licenseReviewStatus).toBe('VERIFIED');

    // Ambulance history endpoint
    const amb1 = await login('+919900000101', 'Amb1@Rescue26');
    const histRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/responders/me/history',
      headers: { authorization: `Bearer ${amb1.accessToken}` },
    });
    expect(histRes.statusCode).toBe(200);
    expect(histRes.json().totalAssigned).toBeGreaterThanOrEqual(1);
  });

  it('enforces strong password rules and blocks duplicate phone/email registration', async () => {
    const weakRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        username: 'testuser_weak',
        role: 'BYSTANDER',
        name: 'Test User',
        phone: '+919777766666',
        password: 'password123', // missing special char
        consentLocationShare: true,
      },
    });
    expect(weakRes.statusCode).toBe(400);
    expect(weakRes.json().error.message).toContain('special character');

    const dupUsernameRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        username: 'citizen',
        role: 'BYSTANDER',
        name: 'Duplicate Username',
        phone: '+919777744444',
        password: 'ValidUser@2026!',
        consentLocationShare: true,
      },
    });
    expect(dupUsernameRes.statusCode).toBe(409);

    const dupPhoneRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        username: 'unique_user_phone_dup',
        role: 'BYSTANDER',
        name: 'Duplicate Phone',
        phone: '+919900000301',
        password: 'ValidUser@2026!',
        consentLocationShare: true,
      },
    });
    expect(dupPhoneRes.statusCode).toBe(409);

    const dupEmailRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        username: 'unique_user_email_dup',
        role: 'BYSTANDER',
        name: 'Duplicate Email',
        phone: '+919777755555',
        email: 'citizen@roadsafety.local',
        password: 'ValidUser@2026!',
        consentLocationShare: true,
      },
    });
    expect(dupEmailRes.statusCode).toBe(409);

    // Login by username works
    const usernameLogin = await login('doctor', 'Doctor@Care26!');
    expect(usernameLogin.user.role).toBe('PROFESSIONAL');
  });

  it('scopes ResQBot assistant strictly to ResQNet and supports Ops practitioner list', async () => {
    const inScope = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/assistant/chat',
      payload: { message: 'What does Wave 0 mean?' },
    });
    expect(inScope.statusCode).toBe(200);
    expect(inScope.json().inScope).toBe(true);
    expect(inScope.json().reply).toContain('H3');

    const offTopic = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/assistant/chat',
      payload: { message: 'Tell me a joke about pizza and movies' },
    });
    expect(offTopic.statusCode).toBe(200);
    expect(offTopic.json().inScope).toBe(false);
    expect(offTopic.json().reply).toContain('strictly scoped to the ResQNet');

    const admin = await login('+919900000001', 'OpsAdmin#2026!');
    const opsList = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/ops/practitioners',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(opsList.statusCode).toBe(200);
    expect(opsList.json().practitioners.length).toBeGreaterThanOrEqual(1);
  });
});
