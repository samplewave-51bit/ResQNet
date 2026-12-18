import type { FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { z } from 'zod';

export interface RiderAuthContext {
  userId: string;
  role: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    rider?: RiderAuthContext;
    rawBody?: string;
  }
}

const TokenPayloadSchema = z.object({
  sub: z.string().uuid(),
  role: z.string().min(1),
});

export function signRiderJwt(
  riderId: string,
  secret: string,
  expiresIn: jwt.SignOptions['expiresIn'] = '24h',
  role = 'RIDER'
): string {
  return jwt.sign({ sub: riderId, role }, secret, { expiresIn });
}

export function createAuthenticateRider(jwtSecret: string) {
  return async function authenticateRider(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'Missing Bearer token' });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'Empty Bearer token' });
    }

    let decoded: unknown;
    try {
      decoded = jwt.verify(token, jwtSecret);
    } catch {
      return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'Invalid or expired JWT' });
    }

    const parsed = TokenPayloadSchema.safeParse(decoded);
    if (!parsed.success) {
      return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'Malformed JWT claims' });
    }

    if (parsed.data.role !== 'RIDER') {
      return reply.status(403).send({ error: 'FORBIDDEN', message: 'RIDER role required' });
    }

    request.rider = {
      userId: parsed.data.sub,
      role: parsed.data.role,
    };
  };
}
