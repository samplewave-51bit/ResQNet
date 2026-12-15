import crypto from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { AppConfig } from './config.js';

export interface MediaSigner {
  createUploadUrl(params: {
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<{ uploadUrl: string; expiresAt: string }>;
  createReadUrl(storageKey: string): Promise<string>;
  storeLocalBlob?(storageKey: string, contentType: string, data: Buffer): void;
  readLocalBlob?(storageKey: string): { contentType: string; data: Buffer } | null;
  verifyLocalSignature?(
    storageKey: string,
    op: 'put' | 'get',
    expires: string,
    sig: string,
  ): boolean;
}

export function createMediaSigner(config: AppConfig): MediaSigner {
  if (
    config.s3Endpoint &&
    config.s3AccessKeyId &&
    config.s3SecretAccessKey
  ) {
    const client = new S3Client({
      region: config.s3Region,
      endpoint: config.s3Endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.s3AccessKeyId,
        secretAccessKey: config.s3SecretAccessKey,
      },
    });

    return {
      async createUploadUrl({ storageKey, mimeType }) {
        const command = new PutObjectCommand({
          Bucket: config.s3Bucket,
          Key: storageKey,
          ContentType: mimeType,
        });
        const uploadUrl = await getSignedUrl(client, command, {
          expiresIn: 600,
        });
        return {
          uploadUrl,
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        };
      },
      async createReadUrl(storageKey) {
        const command = new GetObjectCommand({
          Bucket: config.s3Bucket,
          Key: storageKey,
        });
        return getSignedUrl(client, command, { expiresIn: 300 });
      },
    };
  }

  // Local signed URL fallback when MinIO/S3 is not configured
  const localBlobs = new Map<string, { contentType: string; data: Buffer }>();

  const sign = (storageKey: string, op: 'put' | 'get', expires: string) =>
    crypto
      .createHmac('sha256', config.jwtSecret)
      .update(`${op}:${storageKey}:${expires}`)
      .digest('hex');

  return {
    async createUploadUrl({ storageKey }) {
      const expires = String(Date.now() + 600_000);
      const sig = sign(storageKey, 'put', expires);
      const encodedKey = encodeURIComponent(storageKey);
      return {
        uploadUrl: `${config.publicApiUrl}/api/v1/media-local/${encodedKey}?op=put&expires=${expires}&sig=${sig}`,
        expiresAt: new Date(Number(expires)).toISOString(),
      };
    },
    async createReadUrl(storageKey) {
      const expires = String(Date.now() + 300_000);
      const sig = sign(storageKey, 'get', expires);
      const encodedKey = encodeURIComponent(storageKey);
      return `${config.publicApiUrl}/api/v1/media-local/${encodedKey}?op=get&expires=${expires}&sig=${sig}`;
    },
    storeLocalBlob(storageKey, contentType, data) {
      localBlobs.set(storageKey, { contentType, data });
    },
    readLocalBlob(storageKey) {
      return localBlobs.get(storageKey) ?? null;
    },
    verifyLocalSignature(storageKey, op, expires, sig) {
      if (Number(expires) < Date.now()) return false;
      const expected = sign(storageKey, op, expires);
      return crypto.timingSafeEqual(
        Buffer.from(expected, 'utf8'),
        Buffer.from(sig, 'utf8'),
      );
    },
  };
}
