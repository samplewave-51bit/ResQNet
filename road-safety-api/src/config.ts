import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  port: number;
  host: string;
  corsOrigin: string;
  jwtSecret: string;
  googleClientId?: string;
  publicApiUrl: string;
  databaseUrl?: string;
  s3Endpoint?: string;
  s3Region: string;
  s3Bucket: string;
  s3AccessKeyId?: string;
  s3SecretAccessKey?: string;
  staleHeartbeatCheckIntervalMs: number;
  staleHeartbeatThresholdMs: number;
  maxProfessionalsPerIncident: number;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: Number(process.env.PORT ?? 4000),
    host: process.env.HOST ?? '0.0.0.0',
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    jwtSecret: process.env.JWT_SECRET ?? 'dev-change-this-secret-in-production',
    googleClientId: process.env.GOOGLE_CLIENT_ID || undefined,
    publicApiUrl: process.env.PUBLIC_API_URL ?? 'http://localhost:4000',
    databaseUrl: process.env.DATABASE_URL || undefined,
    s3Endpoint: process.env.S3_ENDPOINT || undefined,
    s3Region: process.env.S3_REGION ?? 'ap-south-1',
    s3Bucket: process.env.S3_BUCKET ?? 'roadsafety-media',
    s3AccessKeyId: process.env.S3_ACCESS_KEY_ID || undefined,
    s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY || undefined,
    staleHeartbeatCheckIntervalMs: Number(
      process.env.STALE_HEARTBEAT_CHECK_INTERVAL_MS ?? 15_000,
    ),
    staleHeartbeatThresholdMs: Number(
      process.env.STALE_HEARTBEAT_THRESHOLD_MS ?? 90_000,
    ),
    maxProfessionalsPerIncident: Number(
      process.env.MAX_PROS_PER_INCIDENT ?? 2,
    ),
    ...overrides,
  };
}
