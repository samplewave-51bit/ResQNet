import type { FastifyInstance } from 'fastify';
import {
  LoginRequestSchema,
  RegisterRequestSchema,
} from '@samplewave-51bit/dispatch-core';
import {
  extractAuthContext,
  hashPassword,
  signUserTokens,
  verifyPassword,
  verifyToken,
  type AccessTokenPayload,
} from '../auth.js';
import type { AppConfig } from '../config.js';
import type { DispatchStore, MedicalSpecialty } from '../store/types.js';

function getMissingPasswordRequirements(password: string): string[] {
  const missing: string[] = [];
  if (password.length < 8) missing.push('at least 8 characters');
  if (!/[A-Za-z]/.test(password)) missing.push('at least one letter');
  if (!/[0-9]/.test(password)) missing.push('at least one number');
  if (!/[^A-Za-z0-9]/.test(password)) missing.push('at least one special character');
  return missing;
}

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: { store: DispatchStore; config: AppConfig },
): void {
  const { store, config } = deps;

  app.post('/api/v1/auth/register', async (request, reply) => {
    const parsed = RegisterRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid registration payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const missingPw = getMissingPasswordRequirements(parsed.data.password);
    if (missingPw.length > 0) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: `Password must include ${missingPw.join(', ')}`,
        },
      });
    }

    const body = request.body as { username?: string } | undefined;
    const username = body?.username?.trim().toLowerCase();
    if (!username || !/^[a-z0-9_.-]{3,32}$/.test(username)) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message:
            'Username must be 3-32 characters (letters, numbers, ., _, or -)',
        },
      });
    }

    const existingUsername = await store.findUserByUsername(username);
    if (existingUsername) {
      return reply.status(409).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'This username is already taken. Please choose another one.',
        },
      });
    }

    const existingPhone = await store.findUserByPhone(parsed.data.phone);
    if (existingPhone) {
      return reply.status(409).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'This phone number is already registered. Please sign in instead.',
        },
      });
    }

    if (parsed.data.email) {
      const existingEmail = await store.findUserByEmail(parsed.data.email);
      if (existingEmail) {
        return reply.status(409).send({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'This email address is already registered. Please sign in instead.',
          },
        });
      }
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const { user } = await store.createUser({
      username,
      role: parsed.data.role,
      name: parsed.data.name,
      phone: parsed.data.phone,
      email: parsed.data.email,
      passwordHash,
      responderType: parsed.data.responderProfile?.responderType ??
        (parsed.data.role === 'AMBULANCE' || parsed.data.role === 'PROFESSIONAL'
          ? parsed.data.role
          : undefined),
      vehicleNumber: parsed.data.responderProfile?.vehicleNumber,
      licenseOrCertId: parsed.data.responderProfile?.licenseOrCertId,
      verificationStatus: 'VERIFIED',
    });

    await store.appendAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: 'AUTH_REGISTER',
      targetType: 'USER',
      targetId: user.id,
      ipAddress: request.ip,
    });

    const tokens = signUserTokens(user, config.jwtSecret);
    return reply.status(201).send({
      ...tokens,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        name: user.name,
        phone: user.phone,
        isVerified: user.isVerified,
        needsRoleSelection: user.needsRoleSelection ?? false,
      },
    });
  });

  app.post('/api/v1/auth/google', async (request, reply) => {
    const body = request.body as {
      email?: string;
      name?: string;
      username?: string;
      password?: string;
      googleSub?: string;
    } | undefined;

    if (!body?.email || !body?.name) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Google email and name are required',
        },
      });
    }

    const emailNormalized = body.email.trim().toLowerCase();
    const googleSub = body.googleSub ?? `google-${emailNormalized}`;
    let found =
      (await store.findUserByGoogleSub(googleSub)) ??
      (await store.findUserByEmail(emailNormalized));

    if (!found) {
      const derivedUsername = (
        body.username?.trim() || emailNormalized.split('@')[0] || 'google_user'
      )
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, '_');

      const passwordHash = await hashPassword(
        body.password?.trim() || `Google@${googleSub}`,
      );
      const syntheticPhone = `+9190${String(Math.floor(10000000 + Math.random() * 89999999))}`;
      found = await store.createUser({
        username: derivedUsername,
        role: 'BYSTANDER',
        name: body.name.trim(),
        phone: syntheticPhone,
        email: emailNormalized,
        googleSub,
        needsRoleSelection: true,
        passwordHash,
        verificationStatus: 'VERIFIED',
      });
    }

    await store.appendAuditLog({
      actorId: found.user.id,
      actorRole: found.user.role,
      action: 'AUTH_GOOGLE_LOGIN',
      targetType: 'USER',
      targetId: found.user.id,
      ipAddress: request.ip,
    });

    const tokens = signUserTokens(found.user, config.jwtSecret);
    return reply.send({
      ...tokens,
      user: {
        id: found.user.id,
        username: found.user.username,
        role: found.user.role,
        name: found.user.name,
        phone: found.user.phone,
        email: found.user.email,
        isVerified: found.user.isVerified,
        needsRoleSelection: found.user.needsRoleSelection ?? false,
      },
    });
  });

  app.post('/api/v1/auth/onboarding', async (request, reply) => {
    const auth = extractAuthContext(request, config.jwtSecret);
    if (auth.kind !== 'user') {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
    }

    const body = request.body as {
      role?: 'BYSTANDER' | 'AMBULANCE' | 'PROFESSIONAL';
      phone?: string;
      vehicleNumber?: string;
      licenseOrCertId?: string;
      medicalSpecialty?: MedicalSpecialty;
      licenseDocumentName?: string;
    } | undefined;

    if (!body?.role || !['BYSTANDER', 'AMBULANCE', 'PROFESSIONAL'].includes(body.role)) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Valid role (BYSTANDER, AMBULANCE, or PROFESSIONAL) is required',
        },
      });
    }

    const updated = await store.completeOnboarding({
      userId: auth.userId,
      role: body.role,
      phone: body.phone,
      vehicleNumber: body.vehicleNumber,
      licenseOrCertId: body.licenseOrCertId,
      medicalSpecialty: body.medicalSpecialty,
      licenseDocumentName: body.licenseDocumentName,
    });

    if (!updated) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'User not found' },
      });
    }

    const tokens = signUserTokens(updated.user, config.jwtSecret);
    return reply.send({
      ...tokens,
      user: {
        id: updated.user.id,
        role: updated.user.role,
        name: updated.user.name,
        phone: updated.user.phone,
        email: updated.user.email,
        isVerified: updated.user.isVerified,
        needsRoleSelection: false,
      },
      responder: updated.responder,
    });
  });

  app.post('/api/v1/auth/login', async (request, reply) => {
    const parsed = LoginRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid login payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const found =
      (await store.findUserByUsername(parsed.data.phoneOrEmail)) ??
      (await store.findUserByPhone(parsed.data.phoneOrEmail)) ??
      (await store.findUserByEmail(parsed.data.phoneOrEmail));
    if (!found) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' },
      });
    }

    const valid = await verifyPassword(
      parsed.data.password,
      found.user.passwordHash,
    );
    if (!valid) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' },
      });
    }

    await store.appendAuditLog({
      actorId: found.user.id,
      actorRole: found.user.role,
      action: 'AUTH_LOGIN',
      targetType: 'USER',
      targetId: found.user.id,
      ipAddress: request.ip,
    });

    const tokens = signUserTokens(found.user, config.jwtSecret);
    return reply.send({
      ...tokens,
      user: {
        id: found.user.id,
        username: found.user.username,
        role: found.user.role,
        name: found.user.name,
        phone: found.user.phone,
        isVerified: found.user.isVerified,
        needsRoleSelection: found.user.needsRoleSelection ?? false,
      },
    });
  });

  app.post('/api/v1/auth/refresh', async (request, reply) => {
    const body = request.body as { refreshToken?: string } | undefined;
    if (!body?.refreshToken) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'refreshToken is required' },
      });
    }

    try {
      const decoded = verifyToken(
        body.refreshToken,
        config.jwtSecret,
      ) as Partial<AccessTokenPayload>;
      if (decoded.tokenType !== 'refresh' || !decoded.sub) {
        return reply.status(401).send({
          error: { code: 'UNAUTHORIZED', message: 'Invalid refresh token' },
        });
      }
      const found = await store.findUserById(decoded.sub);
      if (!found) {
        return reply.status(401).send({
          error: { code: 'UNAUTHORIZED', message: 'User not found' },
        });
      }
      const tokens = signUserTokens(found.user, config.jwtSecret);
      return reply.send({
        ...tokens,
        user: {
          id: found.user.id,
          role: found.user.role,
          name: found.user.name,
          phone: found.user.phone,
          isVerified: found.user.isVerified,
        },
      });
    } catch {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Invalid refresh token' },
      });
    }
  });
}
