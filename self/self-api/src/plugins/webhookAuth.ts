import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

const MAX_AGE_SECONDS = 300; // 5 minutes
const MAX_FUTURE_SKEW_SECONDS = 60;

export function computeWebhookSignature(
  secret: string,
  timestampSec: string,
  rawBody: string
): string {
  const mac = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');
  return `sha256=${mac}`;
}

export function createVerifyWebhookSignature(secret: string) {
  return async function verifyWebhookSignature(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const rawTs = request.headers['x-webhook-timestamp'];
    const rawSig = request.headers['x-webhook-signature'];

    if (typeof rawTs !== 'string' || typeof rawSig !== 'string') {
      return reply
        .status(401)
        .send({ error: 'UNAUTHORIZED', message: 'Missing webhook signature headers' });
    }

    const tsNum = Number(rawTs);
    if (!Number.isFinite(tsNum) || tsNum <= 0) {
      return reply
        .status(401)
        .send({ error: 'UNAUTHORIZED', message: 'Invalid X-Webhook-Timestamp' });
    }

    // Normalize ms timestamps if needed, else seconds
    const tsSec = tsNum > 1e12 ? Math.floor(tsNum / 1000) : tsNum;
    const nowSec = Math.floor(Date.now() / 1000);

    if (nowSec - tsSec > MAX_AGE_SECONDS || tsSec - nowSec > MAX_FUTURE_SKEW_SECONDS) {
      return reply
        .status(401)
        .send({ error: 'UNAUTHORIZED', message: 'Webhook timestamp expired or out of window' });
    }

    const rawBody =
      typeof request.rawBody === 'string' ? request.rawBody : JSON.stringify(request.body ?? {});

    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(`${rawTs}.${rawBody}`)
      .digest('hex');

    const providedHex = rawSig.startsWith('sha256=') ? rawSig.slice(7).trim() : rawSig.trim();
    if (!/^[a-fA-F0-9]{64}$/.test(providedHex)) {
      return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'Malformed HMAC signature' });
    }

    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(providedHex, 'hex');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      return reply.status(401).send({ error: 'UNAUTHORIZED', message: 'Invalid HMAC signature' });
    }
  };
}
