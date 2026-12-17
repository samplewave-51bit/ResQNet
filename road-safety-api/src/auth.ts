import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { FastifyRequest } from 'fastify';
import type { UserRole } from '@samplewave-51bit/dispatch-core';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  name: string;
  phone: string;
  tokenType: 'access' | 'refresh';
}

export interface BystanderTokenPayload {
  incidentId: string;
  creatorId?: string;
  tokenType: 'bystander';
}

export type AuthContext =
  | { kind: 'user'; userId: string; role: UserRole; name: string; phone: string }
  | { kind: 'bystander'; incidentId: string; creatorId?: string }
  | { kind: 'anonymous' };

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signUserTokens(
  user: { id: string; role: UserRole; name: string; phone: string },
  secret: string,
): { accessToken: string; refreshToken: string } {
  const accessToken = jwt.sign(
    {
      sub: user.id,
      role: user.role,
      name: user.name,
      phone: user.phone,
      tokenType: 'access',
    } satisfies AccessTokenPayload,
    secret,
    { expiresIn: '12h' },
  );
  const refreshToken = jwt.sign(
    {
      sub: user.id,
      role: user.role,
      name: user.name,
      phone: user.phone,
      tokenType: 'refresh',
    } satisfies AccessTokenPayload,
    secret,
    { expiresIn: '7d' },
  );
  return { accessToken, refreshToken };
}

export function signBystanderToken(
  incidentId: string,
  secret: string,
  creatorId?: string,
): string {
  return jwt.sign(
    {
      incidentId,
      creatorId,
      tokenType: 'bystander',
    } satisfies BystanderTokenPayload,
    secret,
    { expiresIn: '6h' },
  );
}

export function verifyToken(token: string, secret: string): unknown {
  return jwt.verify(token, secret);
}

export function extractAuthContext(
  request: FastifyRequest,
  secret: string,
): AuthContext {
  const authHeader = request.headers.authorization;
  const bystanderHeader = request.headers['x-bystander-token'];

  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    try {
      const decoded = verifyToken(token, secret) as
        | Partial<AccessTokenPayload>
        | Partial<BystanderTokenPayload>;
      if (decoded.tokenType === 'access' && decoded.sub && decoded.role) {
        return {
          kind: 'user',
          userId: decoded.sub,
          role: decoded.role,
          name: decoded.name ?? '',
          phone: decoded.phone ?? '',
        };
      }
      if (decoded.tokenType === 'bystander' && decoded.incidentId) {
        return {
          kind: 'bystander',
          incidentId: decoded.incidentId,
          creatorId: decoded.creatorId,
        };
      }
    } catch {
      return { kind: 'anonymous' };
    }
  }

  if (typeof bystanderHeader === 'string' && bystanderHeader.trim()) {
    try {
      const decoded = verifyToken(
        bystanderHeader.trim(),
        secret,
      ) as Partial<BystanderTokenPayload>;
      if (decoded.tokenType === 'bystander' && decoded.incidentId) {
        return {
          kind: 'bystander',
          incidentId: decoded.incidentId,
          creatorId: decoded.creatorId,
        };
      }
    } catch {
      return { kind: 'anonymous' };
    }
  }

  return { kind: 'anonymous' };
}
