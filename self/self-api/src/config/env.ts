import { z } from 'zod';

const DEFAULT_RIDER_JWT_SECRET = 'dev-self-rider-jwt-secret-min-32-chars-long';
const DEFAULT_WEBHOOK_SECRET = 'dev-self-webhook-hmac-secret-min-32-chars';

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    DATABASE_URL: z
      .string()
      .min(1)
      .default('postgresql://roadsafety:roadsafety_dev_password@localhost:5432/roadsafety'),
    REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
    ROAD_SAFETY_API_URL: z.string().url().default('http://127.0.0.1:3000'),
    PUBLIC_BASE_URL: z.string().url().default('http://127.0.0.1:3001'),
    CORS_ORIGIN: z.string().default('http://localhost:5174,http://localhost:5173'),
    RIDER_JWT_SECRET: z.string().min(32).default(DEFAULT_RIDER_JWT_SECRET),
    WEBHOOK_SIGNING_SECRET: z.string().min(32).default(DEFAULT_WEBHOOK_SECRET),
    TELEPHONY_PROVIDER: z.enum(['mock', 'twilio', 'exotel']).default('mock'),
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_FROM_NUMBER: z.string().optional(),
    IVR_DELAY_MS: z.coerce.number().int().positive().default(15_000),
    DISPATCH_DELAY_MS: z.coerce.number().int().positive().default(45_000),
    DEADMAN_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
    DEAD_MAN_SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(5_000),
    DISPATCH_RETRY_DELAY_MS: z.coerce.number().int().positive().default(2_000),
    DEAD_MAN_STALE_SECONDS: z.coerce.number().int().positive().optional(),
    DEAD_MAN_MIN_SPEED_KMH: z.coerce.number().positive().default(40),
    DEAD_MAN_MIN_BATTERY_PCT: z.coerce.number().int().min(1).max(100).default(10),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.RIDER_JWT_SECRET === DEFAULT_RIDER_JWT_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'RIDER_JWT_SECRET must be overridden in production.',
          path: ['RIDER_JWT_SECRET'],
        });
      }
      if (env.WEBHOOK_SIGNING_SECRET === DEFAULT_WEBHOOK_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'WEBHOOK_SIGNING_SECRET must be overridden in production.',
          path: ['WEBHOOK_SIGNING_SECRET'],
        });
      }
    }
  });

export type SelfEnv = z.infer<typeof EnvSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): SelfEnv {
  return EnvSchema.parse(raw);
}
