
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

    PORT: z
      .string()
      .regex(/^\d+$/)
      .default('5000')
      .transform(Number)
      .pipe(z.number().int().min(1).max(65535)),

    CLIENT_URL: z.string().url(),
    SUPABASE_URL: z.string().url(),
    SUPABASE_ANON_KEY: z.string().min(1),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
    SUPABASE_SERVICE_ROLE_JWT: z.string().min(1).optional(),
    CRON_SECRET: z.string().trim().min(1).optional(),
  })
  .refine(
    (data) => !(data.NODE_ENV === 'production' && data.SUPABASE_SERVICE_ROLE_JWT),
    {
      message:
        'SUPABASE_SERVICE_ROLE_JWT is only permitted in development and test environments',
      path: ['SUPABASE_SERVICE_ROLE_JWT'],
    },
  );

export function loadEnv(source = process.env) {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const invalidNames = [
      ...new Set(result.error.issues.map((issue) => issue.path[0])),
    ];

    throw new Error(
      `Invalid server environment configuration: ${invalidNames.join(', ')}`,
    );
  }

  return {
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    clientUrl: result.data.CLIENT_URL,
    supabaseUrl: result.data.SUPABASE_URL,
    supabaseAnonKey: result.data.SUPABASE_ANON_KEY,
    supabaseServiceRoleKey: result.data.SUPABASE_SERVICE_ROLE_KEY,
    supabaseServiceRoleJwt: result.data.SUPABASE_SERVICE_ROLE_JWT,
    cronSecret: result.data.CRON_SECRET,
  };
}
