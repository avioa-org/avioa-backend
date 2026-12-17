import { z } from 'zod';
import * as dotenv from 'dotenv';
import * as path from 'path';

const isBuild = process.env.SKIP_ENV_VALIDATION === 'true';

if (!isBuild) {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const envFile = `.env.${nodeEnv}`;

  dotenv.config({
    path: path.resolve(process.cwd(), envFile),
  });
}

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string(),
  OPENAI_API_KEY: z.string().min(1),
  INTERNAL_TOKEN: z.string().min(10),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_REDIRECT_URI: z.string().min(1),
  GOOGLE_REFRESH_TOKEN: z.string().min(1),
  EVOLUTION_URL: z.string().url(),
  EVOLUTION_INSTANCE: z.string().min(1),
  EVOLUTION_API_KEY: z.string().min(10),
  EVOLUTION_NUMERO_DESTINO: z.string().min(12),
  EVOLUTION_CORREO_ALERTA: z.string().email(),
  JWT_SECRET: z.string().min(1),
  JWT_EXPIRES_IN: z.string().default('30m'),
  JWT_REFRESH_SECRET: z.string(),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  RESEND_API_KEY: z.string().min(1),
  RESEND_FROM_EMAIL: z.string().min(1),
  FRONTEND_URL: z.string().min(1),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CRON_ACTIVE: z.string().optional(),
  PASSWORD_MASTER_KEY: z.string(),
  AUXILIARY_ENCRYPTION_KEY: z.string().optional(),
  AUXILIARY_OPENAI_API_KEY: z.string().optional(),
  AUXILIARY_OPENAI_MODEL: z.string().optional(),
  AUXILIARY_AI_ENABLED: z.string().optional(),
  AUXILIARY_AI_DAILY_LIMIT: z.string().optional(),
  AUXILIARY_EMAIL_PROMPT: z.string().optional(),
  TRANSFER_RESEND_API_KEY: z.string().optional(),
  TRANSFER_EMAIL_ENABLED: z.string().optional(),
  PASSWORD_PEPPER_KEY: z.string(),
  EVOLUTION_NUMERO_DESTINO_SECUNDARIO: z.string(),
  N8N_OVERTIME_URL: z.string(),
  COTIZADOR_URL: z.string(),
  QUEUES_USER: z.string().optional(),
  QUEUES_PASSWORD: z.string().optional(),
  SUPABASE_URL: z.string(),
  SUPABASE_PUBLISHABLE_KEY: z.string(),
  SUPABASE_SECRET_KEY: z.string(),
  SUPABASE_BUCKET: z.string(),
  SUPABASE_JWKS_URL: z.string().optional(),
  RESEND_RESET_PASSWORD_TEMPLATE_ALIAS: z.string(),
  LIDER_TECNOLOGIA_DOCUMENT_NUMBER: z.string().min(1),
  BIRTHDAY_SYSTEM_USER_ID: z.string().optional(),
  SUPABASE_BUCKET_CERTIFICADOS: z.string().optional(),
  SERPAPI_VUELOS_URL: z.string(),
  TRANSFER_N8N_WEBHOOK_URL: z.string().optional(),
  GMAIL_WEBHOOK_SECRET: z.string(),
  OPENAI_MODEL: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().email().optional(),
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: z.string().optional(),
  TC_API_USERNAME: z.string().optional(),
  TC_API_PASSWORD: z.string().optional(),
  TC_API_MICROSITE: z.string().optional(),
  TC_DEPARTURE_FROM: z.string().optional(),
  TC_MAX_PAGES: z.string().optional(),
  FLIGHT_BLOCKINGS_INTEGRATION_AT: z.string().optional(),
  MEDELLIN_CALENDAR_SECRET: z.string().min(1),
  GOOGLE_CALENDAR_CLIENT_ID: z.string().min(1),
  GOOGLE_CALENDAR_CLIENT_SECRET: z.string().min(1),
  GOOGLE_CALENDAR_REDIRECT_URI: z.string().min(1),
  SUPABASE_BUCKET_DIRECTORIO: z.string().default('directorio-adjuntos'),
  DIRECTORIO_CREDENTIALS_SECRET: z.string().min(1),
});

let envs: z.infer<typeof envSchema>;

if (isBuild) {
  envs = process.env as unknown as z.infer<typeof envSchema>;
} else {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    console.error(
      `❌ Variables de entorno inválidas:\n${parsed.error.message}`,
    );
    console.error(parsed.error.flatten().fieldErrors);
    process.exit(1);
  }

  envs = parsed.data;
}

export { envs };
export const isDev = envs.NODE_ENV === 'development';
export const isProd = envs.NODE_ENV === 'production';
