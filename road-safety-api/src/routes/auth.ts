import type { FastifyInstance } from 'fastify';
import {
  LoginRequestSchema,
  RegisterRequestSchema,
} from '@samplewave-51bit/dispatch-core';
import {
  hashPassword,
  signUserTokens,
  verifyPassword,
  verifyToken,
  type AccessTokenPayload,
} from '../auth.js';
import type { AppConfig } from '../config.js';
import type { DispatchStore } from '../store/types.js';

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

    const existing = await store.findUserByPhone(parsed.data.phone);
    if (existing) {
      return reply.status(409).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Phone number already registered',
        },
      });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const { user } = await store.createUser({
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
        role: user.role,
        name: user.name,
        phone: user.phone,
        isVerified: user.isVerified,
      },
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

    const found = await store.findUserByPhone(parsed.data.phoneOrEmail);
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
        role: found.user.role,
        name: found.user.name,
        phone: found.user.phone,
        isVerified: found.user.isVerified,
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
