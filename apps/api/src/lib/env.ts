import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().default('postgres://erp:erp@localhost:5432/school_erp'),
  JWT_SECRET: z.string().min(16).default('dev-only-secret-change-me-please'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-only-refresh-secret-change-me'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:8081'),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  SMS_PROVIDER: z.enum(['console', 'msg91']).default('console'),
  MSG91_AUTH_KEY: z.string().optional().default(''),
  MSG91_SENDER_ID: z.string().optional().default(''),
  EXPO_PUSH_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  OTP_DEV_ECHO: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  UPLOAD_DIR: z.string().default('./uploads'),
  // Public demo with fake data only: lets OTP_DEV_ECHO stay on in production so testers can log in
  DEMO_MODE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
});

export const env = EnvSchema.parse(process.env);

if (env.NODE_ENV === 'production') {
  if (env.JWT_SECRET.startsWith('dev-') || env.JWT_REFRESH_SECRET.startsWith('dev-')) {
    throw new Error('Set real JWT_SECRET and JWT_REFRESH_SECRET in production');
  }
  if (env.OTP_DEV_ECHO && !env.DEMO_MODE) throw new Error('OTP_DEV_ECHO must be false in production (unless DEMO_MODE=true for a demo with fake data)');
}
