import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  PGLITE_DIR: z.string().default('.data/pglite'),
  MIGRATE_ON_START: z.preprocess(emptyToUndefined, z.stringbool().default(true)),
  SEED_ON_START: z.preprocess(emptyToUndefined, z.stringbool().optional()),
  SEED_FILE: z.preprocess(emptyToUndefined, z.string().optional()),
  APP_COMMIT: z.preprocess(emptyToUndefined, z.string().optional()),
  APP_RELEASE: z.preprocess(emptyToUndefined, z.string().optional()),
  ALLOW_DATABASE_RESET: z.preprocess(emptyToUndefined, z.stringbool().default(false)),
  RESET_PUBLIC: z.preprocess(emptyToUndefined, z.stringbool().default(false)),
  HOME_FILES: z.preprocess(emptyToUndefined, z.string().optional()),
  PURGE_HOMES: z.preprocess(emptyToUndefined, z.string().optional()),
  PHOTO_MAX_UPLOAD_BYTES: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int()
      .positive()
      .default(25 * 1024 * 1024),
  ),
  PHOTO_TRASH_RETENTION_DAYS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().positive().default(30),
  ),
  USERDATA_TRASH_RETENTION_DAYS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().positive().default(30),
  ),
  AGENT_USERNAMES: z.preprocess(emptyToUndefined, z.string().default('nntin-bot')),
});

export type Config = {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: z.infer<typeof EnvSchema>['LOG_LEVEL'];
  databaseUrl: string | undefined;
  pgliteDir: string;
  migrateOnStart: boolean;
  seedOnStart: boolean;
  seedFile: string | undefined;
  commit: string | null;
  release: string | null;
  allowDatabaseReset: boolean;
  resetPublic: boolean;
  homeFiles: string[] | undefined;
  purgeHomes: string[];
  photoMaxUploadBytes: number;
  photoTrashRetentionDays: number;
  userdataTrashRetentionDays: number;
  agentUsernames: string[];
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  const e = result.data;
  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    pgliteDir: e.PGLITE_DIR,
    migrateOnStart: e.MIGRATE_ON_START,
    seedOnStart: e.SEED_ON_START ?? e.NODE_ENV === 'development',
    seedFile: e.SEED_FILE,
    commit: e.APP_COMMIT ?? null,
    release: e.APP_RELEASE ?? null,
    allowDatabaseReset: e.ALLOW_DATABASE_RESET,
    resetPublic: e.RESET_PUBLIC,
    homeFiles: e.HOME_FILES?.split(',')
      .map((file) => file.trim())
      .filter((file) => file !== ''),
    purgeHomes: (e.PURGE_HOMES ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id !== ''),
    photoMaxUploadBytes: e.PHOTO_MAX_UPLOAD_BYTES,
    photoTrashRetentionDays: e.PHOTO_TRASH_RETENTION_DAYS,
    userdataTrashRetentionDays: e.USERDATA_TRASH_RETENTION_DAYS,
    agentUsernames: e.AGENT_USERNAMES.split(',')
      .map((name) => name.trim())
      .filter((name) => name !== ''),
  };
}
